/**
 * Reads one Claude Code session file (JSONL) into the contract's messages and the session's facts.
 * The format is internal to Claude Code and changes between versions
 * (docs/session-format.md), so every line is checked and anything unknown is
 * skipped instead of failing the whole session.
 *
 * Transcripts only grow, so a reader keeps what it has understood and is fed the new lines.
 */
import { relative, isAbsolute } from "node:path";
import { isMessageId, type ActivityStep, type DiffLine, type Message, type MessageId } from "@nook/contract";
import { isRecord, parseJson, records, text, type Json } from "../json.ts";
import { collectFacts, type Facts } from "./facts.ts";
import { describeCall, frictionOf, resultText, stopped, type ToolCall } from "./outcome.ts";

/**
 * User lines Claude Code writes for itself: slash commands, their output, reminders, and the
 * marker it adds when a reply is stopped ("[Request interrupted by user]", "… for tool use]").
 */
const INTERNAL_USER_TEXT = /^(<(command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat|bash-input|bash-stdout|bash-stderr|task-notification|system-reminder)>|\[Request interrupted by user)/;

/** Large bookkeeping lines without anything nook shows: skipped before parsing them. */
const BOOKKEEPING = /^\{"type": ?"(api-request|api-request-blob|api-request-route|data-flow-records|file-history-snapshot|file-history-delta|queue-operation|session-owner|atis-latch|last-prompt|call-started)"/;

/** How much of a command's output goes to the browser. */
const OUTPUT_LENGTH = 4000;

/** What a line contributes to the conversation, without the raw line. */
type Piece =
  | { readonly kind: "prompt"; readonly text: string }
  | { readonly kind: "error"; readonly text: string }
  | { readonly kind: "said"; readonly text: string; readonly index: number; readonly reply: string }
  | { readonly kind: "call"; readonly id: string; readonly call: ToolCall };

interface Entry {
  readonly uuid: string;
  readonly parent: string | null;
  readonly at: string | null;
  readonly pieces: readonly Piece[];
}

interface Result {
  readonly diff: readonly DiffLine[];
  readonly exitCode: number;
  readonly output: string;
  readonly hiddenLines: number;
  readonly blocked: string | null;
}

export interface ParsedSession {
  readonly title: string | null;
  /** The first thing the user typed: the title until Claude Code names the session. */
  readonly firstPrompt: string | null;
  /** ISO time of the newest entry, or null when no line carries one. */
  readonly updatedAt: string | null;
  readonly messages: readonly Message[];
  /** The newest message is an API error. */
  readonly endedWithError: boolean;
  readonly facts: Facts;
}

function promptText(line: Json, message: Json): string | null {
  if (line["isMeta"] === true || line["isCompactSummary"] === true) return null;
  const content = message["content"];
  const parts = typeof content === "string"
    ? [content]
    : records(content).map((b) => (b["type"] === "text" ? text(b, "text") ?? "" : b["type"] === "image" ? "[Image]" : ""));
  const shown = parts.filter((p) => p.trim() !== "" && !INTERNAL_USER_TEXT.test(p.trimStart()));
  return shown.length > 0 ? shown.join("\n\n") : null;
}

function piecesOf(line: Json, uuid: string): readonly Piece[] {
  const message = line["message"];
  if (!isRecord(message)) return [];
  if (line["type"] === "user") {
    const typed = promptText(line, message);
    return typed === null ? [] : [{ kind: "prompt", text: typed }];
  }
  if (line["type"] !== "assistant") return [];
  if (line["isApiErrorMessage"] === true) {
    return [{ kind: "error", text: records(message["content"]).map((b) => text(b, "text") ?? "").join("\n").trim() }];
  }
  const reply = text(message, "id") ?? uuid;
  const pieces: Piece[] = [];
  for (const [index, block] of records(message["content"]).entries()) {
    const name = text(block, "name");
    if (block["type"] === "tool_use" && name !== undefined) {
      pieces.push({ kind: "call", id: text(block, "id") ?? "", call: { name, input: isRecord(block["input"]) ? block["input"] : {} } });
    } else if (block["type"] === "text" && (text(block, "text") ?? "").trim() !== "") {
      pieces.push({ kind: "said", text: text(block, "text") ?? "", index, reply });
    }
  }
  return pieces;
}

function diffFrom(result: unknown): readonly DiffLine[] {
  if (!isRecord(result)) return [];
  const lines: DiffLine[] = [];
  for (const hunk of records(result["structuredPatch"])) {
    const hunkLines = hunk["lines"];
    if (!Array.isArray(hunkLines)) continue;
    for (const line of hunkLines) {
      if (typeof line !== "string") continue;
      const kind = line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : "context";
      lines.push({ kind, text: line.slice(1) });
    }
  }
  // A new file has no patch: everything in it was added.
  const content = text(result, "content");
  if (lines.length === 0 && result["type"] === "create" && content !== undefined) {
    return content.replace(/\n$/, "").split("\n").map((added) => ({ kind: "add", text: added }));
  }
  return lines;
}

function resultOf(line: Json, block: Json, call: ToolCall): Result {
  const failed = block["is_error"] === true;
  const raw = call.name === "Bash" ? resultText(block).replace(/\s+$/, "") : "";
  const code = failed ? /^(?:Error: )?Exit code (\d+)\n?/.exec(raw) : null;
  const output = code === null ? raw : raw.slice(code[0].length);
  const shown = output.length > OUTPUT_LENGTH ? output.slice(0, OUTPUT_LENGTH) : output;
  return {
    diff: diffFrom(line["toolUseResult"]),
    exitCode: code?.[1] === undefined ? (failed ? 1 : 0) : Number(code[1]),
    output: shown,
    hiddenLines: output.slice(shown.length).split("\n").length - 1 + (output.length > shown.length ? 1 : 0),
    blocked: frictionOf(line, block, call).find(stopped)?.reason ?? null,
  };
}

/** Shows paths inside the workspace relative to it, like the design does. */
function shortPath(path: string, folder: string): string {
  if (!isAbsolute(path)) return path;
  const inside = relative(folder, path);
  return inside !== "" && !inside.startsWith("..") ? inside : path;
}

function stepOf(call: ToolCall, result: Result | undefined, folder: string): ActivityStep {
  const blocked = result?.blocked ?? null;
  const path = text(call.input, "file_path");
  const command = text(call.input, "command");
  if (call.name === "Read" && path !== undefined) return { kind: "read", path: shortPath(path, folder), blocked };
  if (["Edit", "MultiEdit", "Write"].includes(call.name) && path !== undefined) {
    return { kind: "edit", path: shortPath(path, folder), diff: result?.diff ?? [], blocked };
  }
  if (call.name === "Bash" && command !== undefined) {
    return {
      kind: "command", command, blocked,
      exitCode: result?.exitCode ?? null, output: result?.output ?? "", hiddenLines: result?.hiddenLines ?? 0,
    };
  }
  // mcp__claude_ai_Figma__get_metadata reads better as "claude_ai_Figma · get_metadata".
  const name = call.name.replace(/^mcp__(.+?)__/, "$1 · ");
  return { kind: "tool", name, detail: shortPath(describeCall(call), folder).slice(0, 500), blocked };
}

function messageId(uuid: string, suffix = ""): MessageId | null {
  const id = `${uuid}${suffix}`;
  return isMessageId(id) ? id : null;
}

export interface SessionReader {
  /** Takes the next complete lines of the transcript. */
  feed(jsonl: string): void;
  read(): ParsedSession;
}

export function createSessionReader(folder: string): SessionReader {
  const entries = new Map<string, Entry>();
  const results = new Map<string, Result>();
  const collector = collectFacts();
  let leaf: string | null = null;
  let aiTitle: string | null = null;
  let customTitle: string | null = null;
  let updatedAt: string | null = null;

  const add = (line: Json): void => {
    const stamp = text(line, "timestamp");
    const time = stamp === undefined || Number.isNaN(Date.parse(stamp)) ? null : stamp;
    if (time !== null && (updatedAt === null || time > updatedAt)) updatedAt = time;
    const type = text(line, "type");
    if (type === "ai-title") aiTitle = text(line, "aiTitle") ?? aiTitle;
    if (type === "custom-title") customTitle = text(line, "customTitle") ?? customTitle;
    collector.add(line);

    // Every line with a uuid is a link in the chain (user, assistant, system, attachment, and
    // whatever comes next), even when it shows nothing itself.
    const uuid = text(line, "uuid");
    if (line["isSidechain"] === true || uuid === undefined) return;
    entries.set(uuid, { uuid, parent: text(line, "parentUuid") ?? text(line, "logicalParentUuid") ?? null, at: time, pieces: piecesOf(line, uuid) });
    leaf = uuid;

    const message = line["message"];
    if (type !== "user" || !isRecord(message)) return;
    for (const block of records(message["content"])) {
      const id = text(block, "tool_use_id");
      const call = id === undefined ? undefined : collector.calls.get(id);
      if (block["type"] === "tool_result" && id !== undefined && call !== undefined) results.set(id, resultOf(line, block, call));
    }
  };

  /** The visible branch: from the newest entry back to the start, across compactions. */
  const visibleBranch = (): readonly Entry[] => {
    const branch: Entry[] = [];
    const seen = new Set<string>();
    let at = leaf;
    while (at !== null && !seen.has(at)) {
      seen.add(at);
      const entry = entries.get(at);
      if (entry === undefined) break;
      branch.push(entry);
      at = entry.parent;
    }
    return branch.reverse();
  };

  return {
    feed(jsonl) {
      for (const raw of jsonl.split("\n")) {
        if (raw.trim() === "" || BOOKKEEPING.test(raw)) continue;
        const line = parseJson(raw);
        if (isRecord(line)) add(line); else collector.broken();
      }
    },
    read() {
      const messages: Message[] = [];
      let firstPrompt: string | null = null;
      let steps: ActivityStep[] = [];
      let stepsId: MessageId | null = null;
      const flushSteps = (): void => {
        if (steps.length > 0 && stepsId !== null) messages.push({ kind: "activity", id: stepsId, steps });
        steps = [];
        stepsId = null;
      };
      /** Claude Code writes one line per content block; lines of one reply share message.id. */
      let reply: string | null = null;

      for (const { uuid, at, pieces } of visibleBranch()) {
        for (const piece of pieces) {
          if (piece.kind === "call") {
            stepsId ??= messageId(uuid, "-steps");
            steps.push(stepOf(piece.call, results.get(piece.id), folder));
            continue;
          }
          const previous = messages.at(-1);
          if (piece.kind === "said" && steps.length === 0 && reply === piece.reply && previous?.kind === "assistant") {
            messages[messages.length - 1] = { ...previous, text: `${previous.text}\n\n${piece.text}` };
            continue;
          }
          const id = messageId(uuid, piece.kind === "said" && piece.index > 0 ? `-${String(piece.index)}` : "");
          if (id === null) continue;
          flushSteps();
          reply = piece.kind === "said" ? piece.reply : null;
          switch (piece.kind) {
            case "prompt":
              firstPrompt ??= piece.text;
              messages.push({ kind: "user", id, text: piece.text, at });
              break;
            case "error": messages.push({ kind: "error", id, title: "Claude Code reported an error", detail: piece.text }); break;
            case "said": messages.push({ kind: "assistant", id, text: piece.text }); break;
          }
        }
      }
      flushSteps();
      return {
        title: customTitle ?? aiTitle, firstPrompt, updatedAt, messages,
        endedWithError: messages.at(-1)?.kind === "error",
        facts: collector.facts,
      };
    },
  };
}

export function parseSession(jsonl: string, folder: string): ParsedSession {
  const reader = createSessionReader(folder);
  reader.feed(jsonl);
  return reader.read();
}
