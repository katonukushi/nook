#!/usr/bin/env node
/**
 * A stand-in for `claude` in tests and end-to-end runs (`NOOK_CLAUDE=…/fake-claude.ts`).
 * It speaks the same stream-json protocol as Claude Code (docs/headless.md) and writes
 * the same session lines, so nook cannot tell the difference. The real `claude` never
 * runs in CI. What it does depends on the prompt:
 *
 *   contains "approve"  asks to write approved.txt and waits for the answer
 *   contains "slow"     streams a long reply slowly, so it can be stopped
 *   contains "crash"    writes to stderr and exits with 1
 *   anything else       answers "You said: <prompt>" in a few pieces
 */
import { appendFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";

type Json = Record<string, unknown>;

function flag(name: string): string | null {
  const at = process.argv.indexOf(name);
  return at === -1 ? null : process.argv[at + 1] ?? null;
}

const sessionId = flag("--session-id") ?? flag("--resume") ?? randomUUID();
const cwd = realpathSync(process.cwd());
const config = process.env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude");
const dir = join(config, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
const file = join(dir, `${sessionId}.jsonl`);
mkdirSync(dir, { recursive: true });

let parent: string | null = null;
try {
  for (const line of readFileSync(file, "utf8").split("\n")) {
    try {
      const value: unknown = JSON.parse(line);
      if (typeof value === "object" && value !== null && "uuid" in value && typeof value.uuid === "string") parent = value.uuid;
    } catch { /* not a line */ }
  }
} catch { writeFileSync(file, ""); }

const out = (event: Json): void => { process.stdout.write(`${JSON.stringify({ ...event, session_id: sessionId })}\n`); };
const record = (type: "user" | "assistant", message: Json, extra: Json = {}): void => {
  const uuid = randomUUID();
  appendFileSync(file, `${JSON.stringify({ type, uuid, parentUuid: parent, sessionId, cwd, timestamp: new Date().toISOString(), message, ...extra })}\n`);
  parent = uuid;
};
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

let interrupted = false;
const answers = new Map<string, (response: Json) => void>();

async function reply(text: string, pieces: readonly string[], delayMs: number): Promise<void> {
  const id = `msg_${randomUUID().slice(0, 8)}`;
  out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
  let sent = "";
  for (const piece of pieces) {
    if (interrupted) break;
    sent += piece;
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: piece } } });
    await sleep(delayMs);
  }
  const final = interrupted ? sent : text;
  const message = { id, role: "assistant", content: [{ type: "text", text: final }] };
  record("assistant", message);
  out({ type: "assistant", parent_tool_use_id: null, message });
  out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_stop", index: 0 } });
}

async function turn(prompt: string): Promise<void> {
  record("user", { role: "user", content: prompt });
  out({ type: "system", subtype: "init", cwd, model: flag("--model"), permissionMode: flag("--permission-mode") });

  if (prompt.includes("crash")) {
    process.stderr.write("fake-claude: boom\n");
    process.exit(1);
  }

  if (prompt.includes("approve")) {
    const target = join(cwd, "approved.txt");
    const input = { file_path: target, content: "yes" };
    const toolUseId = `toolu_${randomUUID().slice(0, 8)}`;
    const toolUse = { id: `msg_${randomUUID().slice(0, 8)}`, role: "assistant", content: [{ type: "tool_use", id: toolUseId, name: "Write", input }] };
    record("assistant", toolUse);
    out({ type: "assistant", parent_tool_use_id: null, message: toolUse });
    const requestId = randomUUID();
    const answer = await new Promise<Json>((resolve) => {
      answers.set(requestId, resolve);
      out({ type: "control_request", request_id: requestId, request: { subtype: "can_use_tool", tool_name: "Write", input, tool_use_id: toolUseId } });
    });
    const allowed = answer["behavior"] === "allow";
    if (allowed) writeFileSync(target, "yes");
    const content = allowed ? `File created successfully at: ${target}` : "The user doesn't want to proceed with this tool use.";
    record("user", { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, content, is_error: !allowed }] },
      allowed ? { toolUseResult: { type: "create", filePath: target, content: "yes", structuredPatch: [] } } : {});
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId }] } });
    if (!interrupted) await reply(allowed ? "Wrote approved.txt." : "Not allowed, so I left it.", [allowed ? "Wrote approved.txt." : "Not allowed, so I left it."], 0);
  } else if (prompt.includes("slow")) {
    const pieces = Array.from({ length: 200 }, (_, i) => `${String(i + 1)} `);
    await reply(pieces.join(""), pieces, 50);
  } else {
    const text = `You said: ${prompt}`;
    await reply(text, ["You said", ": ", prompt], 20);
  }

  if (interrupted) {
    record("user", { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] });
    out({ type: "result", subtype: "error_during_execution", is_error: true, terminal_reason: "aborted_streaming" });
  } else {
    out({ type: "result", subtype: "success", is_error: false, result: "" });
  }
}

let running: Promise<void> = Promise.resolve();
createInterface({ input: process.stdin }).on("line", (line) => {
  let event: unknown;
  try { event = JSON.parse(line); } catch { return; }
  if (typeof event !== "object" || event === null) return;
  if ("type" in event && event.type === "user" && "message" in event && typeof event.message === "object" && event.message !== null
    && "content" in event.message && typeof event.message.content === "string") {
    const prompt = event.message.content;
    running = running.then(() => turn(prompt));
  }
  if ("type" in event && event.type === "control_request" && "request_id" in event && typeof event.request_id === "string") {
    interrupted = true;
    for (const resolve of answers.values()) resolve({ behavior: "deny" });
    answers.clear();
    out({ type: "control_response", response: { subtype: "success", request_id: event.request_id, response: {} } });
  }
  if ("type" in event && event.type === "control_response" && "response" in event && typeof event.response === "object" && event.response !== null
    && "request_id" in event.response && typeof event.response.request_id === "string" && "response" in event.response
    && typeof event.response.response === "object" && event.response.response !== null) {
    const resolve = answers.get(event.response.request_id);
    answers.delete(event.response.request_id);
    const body: Json = { ...event.response.response };
    resolve?.(body);
  }
}).on("close", () => { void running.then(() => { process.exit(0); }); });
