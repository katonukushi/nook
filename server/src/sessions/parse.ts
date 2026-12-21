/**
 * Reads one Claude Code session file (JSONL) into the contract's messages.
 * The format is internal to Claude Code and changes between versions
 * (docs/session-format.md), so every line is checked and anything unknown is
 * skipped instead of failing the whole session.
 */
import { relative, isAbsolute } from "node:path";
import { isMessageId, type ActivityStep, type DiffLine, type Message, type MessageId } from "@nook/contract";

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(obj: Json, key: string): string | undefined {
  const value = obj[key];
  return typeof value === "string" ? value : undefined;
}
function records(value: unknown): readonly Json[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/**
 * User lines Claude Code writes for itself: slash commands, their output, reminders, and the
 * marker it adds when a reply is stopped ("[Request interrupted by user]", "… for tool use]").
 */
const INTERNAL_USER_TEXT = /^(<(command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat|bash-input|bash-stdout|bash-stderr|task-notification|system-reminder)>|\[Request interrupted by user)/;

/** One conversation entry: the lines that form the visible chat. */
interface Entry {
  readonly uuid: string;
  readonly parent: string | null;
  readonly line: Json;
}

export interface ParsedSession {
  readonly title: string | null;
  /** The first thing the user typed: the title until Claude Code names the session. */
  readonly firstPrompt: string | null;
  /** ISO time of the newest entry, or null when no line carries one. */
  readonly updatedAt: string | null;
  readonly messages: readonly Message[];
}

function userText(message: Json): string | null {
  const content = message["content"];
  const parts = typeof content === "string"
    ? [content]
    : records(content).filter((b) => b["type"] === "text").map((b) => text(b, "text") ?? "");
  const shown = parts.filter((p) => p.trim() !== "" && !INTERNAL_USER_TEXT.test(p.trimStart()));
  return shown.length > 0 ? shown.join("\n\n") : null;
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
  return lines;
}

/** Shows paths inside the workspace relative to it, like the design does. */
function shortPath(path: string, folder: string): string {
  if (!isAbsolute(path)) return path;
  const inside = relative(folder, path);
  return inside !== "" && !inside.startsWith("..") ? inside : path;
}

function toolStep(block: Json, results: ReadonlyMap<string, unknown>, folder: string): ActivityStep | null {
  const input = block["input"];
  if (!isRecord(input)) return null;
  const id = text(block, "id") ?? "";
  switch (text(block, "name")) {
    case "Read": {
      const path = text(input, "file_path");
      return path === undefined ? null : { kind: "read", path: shortPath(path, folder) };
    }
    case "Edit":
    case "MultiEdit":
    case "Write": {
      const path = text(input, "file_path");
      return path === undefined ? null : { kind: "edit", path: shortPath(path, folder), diff: diffFrom(results.get(id)) };
    }
    case "Bash": {
      const command = text(input, "command");
      return command === undefined ? null : { kind: "command", command };
    }
    case undefined:
    default:
      // Other tools (search, agents, MCP) get their own steps with #15.
      return null;
  }
}

function messageId(uuid: string, suffix = ""): MessageId | null {
  const id = `${uuid}${suffix}`;
  return isMessageId(id) ? id : null;
}

/** The visible branch: from the newest entry back to the start, across compactions. */
function visibleBranch(entries: ReadonlyMap<string, Entry>, leaf: string | null): readonly Entry[] {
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
}

export function parseSession(jsonl: string, folder: string): ParsedSession {
  const entries = new Map<string, Entry>();
  const results = new Map<string, unknown>();
  let leaf: string | null = null;
  let aiTitle: string | null = null;
  let customTitle: string | null = null;
  let updatedAt: string | null = null;

  for (const raw of jsonl.split("\n")) {
    if (raw.trim() === "") continue;
    let line: unknown;
    try { line = JSON.parse(raw); } catch { continue; }
    if (!isRecord(line)) continue;

    const time = text(line, "timestamp");
    if (time !== undefined && !Number.isNaN(Date.parse(time)) && (updatedAt === null || time > updatedAt)) updatedAt = time;

    const type = text(line, "type");
    if (type === "ai-title") aiTitle = text(line, "aiTitle") ?? aiTitle;
    if (type === "custom-title") customTitle = text(line, "customTitle") ?? customTitle;
    // Every line with a uuid is a link in the chain (user, assistant, system, attachment, and
    // whatever comes next), even when it shows nothing itself.
    if (line["isSidechain"] === true) continue;

    const uuid = text(line, "uuid");
    if (uuid === undefined) continue;
    const parent = text(line, "parentUuid") ?? text(line, "logicalParentUuid") ?? null;
    entries.set(uuid, { uuid, parent, line });
    leaf = uuid;

    const message = line["message"];
    if (type === "user" && isRecord(message)) {
      const toolResult = line["toolUseResult"];
      for (const block of records(message["content"])) {
        const id = text(block, "tool_use_id");
        if (block["type"] === "tool_result" && id !== undefined) results.set(id, toolResult);
      }
    }
  }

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
  let replyId: string | null = null;

  for (const { uuid, line } of visibleBranch(entries, leaf)) {
    const message = line["message"];
    if (!isRecord(message)) continue;

    if (line["type"] === "user") {
      if (line["isMeta"] === true || line["isCompactSummary"] === true) continue;
      const shown = userText(message);
      const id = messageId(uuid);
      if (shown === null || id === null) continue;
      flushSteps();
      firstPrompt ??= shown;
      messages.push({ kind: "user", id, text: shown });
      replyId = null;
      continue;
    }

    if (line["type"] !== "assistant") continue;
    if (line["isApiErrorMessage"] === true) {
      const id = messageId(uuid);
      const detail = records(message["content"]).map((b) => text(b, "text") ?? "").join("\n").trim();
      if (id !== null) { flushSteps(); messages.push({ kind: "error", id, title: "Claude Code reported an error", detail }); }
      replyId = null;
      continue;
    }
    const apiId = text(message, "id") ?? uuid;
    for (const [index, block] of records(message["content"]).entries()) {
      if (block["type"] === "tool_use") {
        const step = toolStep(block, results, folder);
        if (step !== null) { stepsId ??= messageId(uuid, "-steps"); steps.push(step); }
        continue;
      }
      if (block["type"] !== "text") continue;
      const said = text(block, "text") ?? "";
      if (said.trim() === "") continue;
      const previous = messages.at(-1);
      if (steps.length === 0 && replyId === apiId && previous?.kind === "assistant") {
        messages[messages.length - 1] = { ...previous, text: `${previous.text}\n\n${said}` };
        continue;
      }
      const id = messageId(uuid, index === 0 ? "" : `-${String(index)}`);
      if (id === null) continue;
      flushSteps();
      messages.push({ kind: "assistant", id, text: said, streaming: false });
      replyId = apiId;
    }
  }
  flushSteps();

  return { title: customTitle ?? aiTitle, firstPrompt, updatedAt, messages };
}
