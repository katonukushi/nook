/**
 * One turn of Claude Code: the unmodified `claude` in headless mode, talking
 * stream-json on stdin and stdout (docs/headless.md). The process gets one message,
 * answers it, and exits once nook closes its input after the `result` event.
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { ApprovalMode, Effort, ModelChoice, ModelId, SessionId } from "@nook/contract";

/** How to start Claude Code: `claude` itself, or a stand-in for tests. */
export interface ClaudeCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly env?: NodeJS.ProcessEnv;
}

export interface TurnOptions {
  readonly claude: ClaudeCommand;
  readonly folder: string;
  readonly sessionId: SessionId;
  /** True for an existing session (`--resume`), false for a new one (`--session-id`). */
  readonly resume: boolean;
  readonly choice: ModelChoice;
  readonly text: string;
}

export interface ToolRequest {
  readonly requestId: string;
  readonly tool: string;
  readonly input: Readonly<Record<string, unknown>>;
}

export interface TurnEnd {
  /** Claude Code finished the turn and reported a result. */
  readonly finished: boolean;
  /** The result's subtype (`success`, `error_during_execution`, …), or null without a result. */
  readonly subtype: string | null;
  readonly interrupted: boolean;
  /** The last lines Claude Code wrote to stderr, for the error message. */
  readonly stderr: string;
  readonly exitCode: number | null;
}

export interface TurnEvents {
  /** A new text block starts. */
  onReplyStart(): void;
  onReplyDelta(text: string): void;
  /** Something landed in the session file: a finished block or a tool result. */
  onProgress(): void;
  onToolRequest(request: ToolRequest): void;
  onEnd(end: TurnEnd): void;
}

export interface Turn {
  answer(requestId: string, allow: boolean, input: Readonly<Record<string, unknown>>): void;
  interrupt(): void;
}

const MODEL_FLAG: Readonly<Record<ModelId, string>> = {
  "opus-5.5": "claude-opus-5-5",
  "sonnet-5.5": "claude-sonnet-5-5",
  "haiku-5.5": "claude-haiku-5-5",
};

/** nook's Ask is Claude Code's default mode; acceptEdits would also let `rm` through (docs/headless.md). */
const PERMISSION_MODE: Readonly<Record<ApprovalMode, string>> = { ask: "default", auto: "auto" };

const EFFORT_FLAG: Readonly<Record<Effort, string>> = { low: "low", medium: "medium", high: "high" };

export function claudeArgs(options: Pick<TurnOptions, "sessionId" | "resume" | "choice">): readonly string[] {
  return [
    "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
    "--include-partial-messages", "--permission-prompt-tool", "stdio",
    "--model", MODEL_FLAG[options.choice.model],
    "--effort", EFFORT_FLAG[options.choice.effort],
    "--permission-mode", PERMISSION_MODE[options.choice.approval],
    options.resume ? "--resume" : "--session-id", options.sessionId,
  ];
}

type Json = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseLine(line: string): Json | null {
  try {
    const value: unknown = JSON.parse(line);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

const STDERR_KEEP = 2000;
/** How long a stopped turn may take to wind down before it is killed. */
const STOP_GRACE_MS = 5000;

export function startTurn(options: TurnOptions, events: TurnEvents): Turn {
  const child = spawn(options.claude.command, [...options.claude.args, ...claudeArgs(options)], {
    cwd: options.folder,
    env: options.claude.env ?? process.env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  let result: string | null = null;
  let interrupted = false;
  let ended = false;
  let controlSeq = 0;

  const write = (value: unknown): void => {
    if (child.stdin.writable) child.stdin.write(`${JSON.stringify(value)}\n`);
  };
  const end = (exitCode: number | null): void => {
    if (ended) return;
    ended = true;
    events.onEnd({ finished: result !== null, subtype: result, interrupted, stderr: stderr.trim(), exitCode });
  };

  child.stdin.on("error", () => { /* the process is gone; "close" reports it */ });
  child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString("utf8")).slice(-STDERR_KEEP); });
  child.on("error", (error) => { stderr = `${stderr}\n${error.message}`; end(null); });
  child.on("close", (code) => { end(code); });

  createInterface({ input: child.stdout }).on("line", (line) => {
    const event = parseLine(line);
    if (event === null) return;
    switch (event["type"]) {
      case "stream_event": {
        const inner = event["event"];
        if (!isRecord(inner) || event["parent_tool_use_id"] !== null && event["parent_tool_use_id"] !== undefined) return;
        const block = inner["content_block"];
        const delta = inner["delta"];
        if (inner["type"] === "content_block_start" && isRecord(block) && block["type"] === "text") events.onReplyStart();
        if (inner["type"] === "content_block_delta" && isRecord(delta) && delta["type"] === "text_delta" && typeof delta["text"] === "string") {
          events.onReplyDelta(delta["text"]);
        }
        return;
      }
      case "assistant":
      case "user":
      case "system":
        events.onProgress();
        return;
      case "control_request": {
        const requestId = event["request_id"];
        const request = event["request"];
        if (typeof requestId !== "string" || !isRecord(request)) return;
        const tool = request["tool_name"];
        const input = request["input"];
        if (request["subtype"] === "can_use_tool" && typeof tool === "string" && isRecord(input)) {
          events.onToolRequest({ requestId, tool, input });
        } else {
          write({ type: "control_response", response: { subtype: "error", request_id: requestId, error: "nook does not handle this request" } });
        }
        return;
      }
      case "result":
        result = typeof event["subtype"] === "string" ? event["subtype"] : "unknown";
        events.onProgress();
        child.stdin.end();
        return;
      default:
        return;
    }
  });

  write({ type: "user", message: { role: "user", content: options.text } });

  return {
    answer(requestId, allow, input) {
      const response = allow ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: "The user declined this in nook." };
      write({ type: "control_response", response: { subtype: "success", request_id: requestId, response } });
    },
    interrupt() {
      if (ended || interrupted) return;
      interrupted = true;
      controlSeq += 1;
      write({ type: "control_request", request_id: `nook-stop-${String(controlSeq)}`, request: { subtype: "interrupt" } });
      setTimeout(() => { if (!ended) child.kill("SIGTERM"); }, STOP_GRACE_MS).unref();
    },
  };
}
