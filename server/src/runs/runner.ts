/**
 * Runs Claude Code for the chats of one workspace (#6) and asks the user before
 * tools that need approval (#9).
 *
 * The session file stays the source of truth: after every step the runner tells
 * the server to read it again. Only what is not on disk yet lives here: the reply
 * being written, the tool waiting for approval, and why the last run failed.
 */
import { relative, isAbsolute } from "node:path";
import {
  parseMessageId,
  type AssistantMessage, type CommandResult, type Message, type MessageId, type ModelChoice,
  type SessionDetail, type SessionId, type SessionSummary,
} from "@nook/contract";
import { UNTITLED } from "../sessions/store.ts";
import { startTurn, type ClaudeCommand, type ToolRequest, type Turn, type TurnEnd } from "./turn.ts";

interface Approval { readonly id: MessageId; readonly request: ToolRequest; readonly message: Message }

interface Live {
  readonly turn: Turn;
  readonly prompt: string;
  readonly startedAt: string;
  reply: AssistantMessage | null;
  replies: number;
  approval: Approval | null;
}

export interface RunnerHooks {
  /** The session's file or live state changed: send it to the browser again. */
  changed(id: SessionId): void;
  /** A run started or ended, so the list's status markers change. */
  listChanged(): void;
  reply(id: SessionId, message: AssistantMessage): void;
}

export interface Runner {
  start(id: SessionId, text: string, resume: boolean, choice: ModelChoice): CommandResult;
  stop(id: SessionId): CommandResult;
  answer(id: SessionId, approvalId: MessageId, allow: boolean): CommandResult;
  running(id: SessionId): boolean;
  /** Adds what is not on disk yet to a session read from its file (or to nothing, for a chat that just started). */
  overlay(id: SessionId, stored: SessionDetail | null, resumeCommand: string): SessionDetail | null;
  /** Marks running and failed sessions, and adds chats whose file does not exist yet. */
  overlayList(stored: readonly SessionSummary[]): readonly SessionSummary[];
  /** Stops every run, for shutdown. */
  stopAll(): void;
}

const TITLE_LENGTH = 80;
const DETAIL_LENGTH = 2000;

function clip(text: string, length: number): string {
  const line = text.trim();
  return line.length > length ? `${line.slice(0, length - 1)}…` : line;
}

const titleOf = (prompt: string): string => clip(prompt.replace(/\s+/g, " "), TITLE_LENGTH);

function str(input: Readonly<Record<string, unknown>>, key: string): string | null {
  const value = input[key];
  return typeof value === "string" ? value : null;
}

/** What the approval card says: the kind of action and its target, paths relative to the workspace. */
export function describeTool(request: ToolRequest, folder: string): { readonly title: string; readonly detail: string } {
  const shown = (path: string | null): string => {
    if (path === null) return "";
    const inside = relative(folder, path);
    return inside !== "" && !inside.startsWith("..") && !isAbsolute(inside) ? inside : path;
  };
  const input = request.input;
  switch (request.tool) {
    case "Bash": return { title: "Run a command", detail: str(input, "command") ?? "" };
    case "Edit": case "MultiEdit": return { title: "Edit a file", detail: shown(str(input, "file_path")) };
    case "Write": return { title: "Write a file", detail: shown(str(input, "file_path")) };
    case "NotebookEdit": return { title: "Edit a notebook", detail: shown(str(input, "notebook_path")) };
    case "WebFetch": return { title: "Open a web page", detail: str(input, "url") ?? "" };
    case "WebSearch": return { title: "Search the web", detail: str(input, "query") ?? "" };
    default: return { title: `Use ${request.tool}`, detail: clip(JSON.stringify(input), DETAIL_LENGTH) };
  }
}

function failureOf(end: TurnEnd): Message | null {
  if (end.interrupted) return null;
  if (end.finished && (end.subtype === "success" || end.subtype === "error_during_execution")) return null;
  const detail = end.finished
    ? `Claude Code ended the turn with "${end.subtype ?? "unknown"}". Send your message again to retry.`
    : clip(end.stderr !== "" ? end.stderr : `claude exited with code ${String(end.exitCode)}.`, DETAIL_LENGTH);
  return { kind: "error", id: parseMessageId("nook-failure"), title: "Claude Code stopped before finishing", detail };
}

/** True when the session file already holds the reply that was streamed. */
function onDisk(messages: readonly Message[], reply: AssistantMessage): boolean {
  const text = reply.text.trim();
  return messages.slice(-6).some((m) => m.kind === "assistant" && m.text.trim().endsWith(text));
}

export function createRunner(options: { readonly folder: string; readonly claude: ClaudeCommand; readonly hooks: RunnerHooks }): Runner {
  const live = new Map<SessionId, Live>();
  const failures = new Map<SessionId, Message>();
  const timers = new Map<SessionId, ReturnType<typeof setTimeout>[]>();
  const { hooks } = options;

  /** The file is written around the stream events, so read it now and once more a moment later. */
  const refresh = (id: SessionId): void => {
    for (const timer of timers.get(id) ?? []) clearTimeout(timer);
    timers.set(id, [setTimeout(() => { hooks.changed(id); }, 30), setTimeout(() => { hooks.changed(id); }, 300)]);
  };

  return {
    start(id, text, resume, choice) {
      if (live.has(id)) return { ok: false, error: "Claude is still answering in this chat. Stop it or wait for the reply." };
      failures.delete(id);
      let state: Live | null = null;
      const turn = startTurn({ claude: options.claude, folder: options.folder, sessionId: id, resume, choice, text }, {
        onReplyStart() {
          if (state === null) return;
          state.replies += 1;
          state.reply = { kind: "assistant", id: parseMessageId(`live-${String(state.replies)}`), text: "", streaming: true };
        },
        onReplyDelta(delta) {
          if (state?.reply == null) return;
          state.reply = { ...state.reply, text: state.reply.text + delta };
          hooks.reply(id, state.reply);
        },
        onProgress() { refresh(id); },
        onToolRequest(request) {
          if (state === null) return;
          const approvalId = parseMessageId(`approval-${request.requestId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48)}`);
          const { title, detail } = describeTool(request, options.folder);
          state.approval = { id: approvalId, request, message: { kind: "approval", id: approvalId, title, detail } };
          hooks.changed(id);
        },
        onEnd(end) {
          live.delete(id);
          const failure = failureOf(end);
          if (failure !== null) failures.set(id, failure);
          hooks.listChanged();
          refresh(id);
        },
      });
      state = { turn, prompt: text, startedAt: new Date().toISOString(), reply: null, replies: 0, approval: null };
      live.set(id, state);
      hooks.listChanged();
      hooks.changed(id);
      return { ok: true };
    },

    stop(id) {
      const run = live.get(id);
      if (run === undefined) return { ok: false, error: "Claude is not running in this chat." };
      run.approval = null;
      run.turn.interrupt();
      hooks.changed(id);
      return { ok: true };
    },

    answer(id, approvalId, allow) {
      const run = live.get(id);
      const approval = run?.approval;
      if (run === undefined || approval?.id !== approvalId) {
        return { ok: false, error: "This approval is no longer waiting." };
      }
      run.approval = null;
      run.turn.answer(approval.request.requestId, allow, approval.request.input);
      hooks.changed(id);
      return { ok: true };
    },

    running: (id) => live.has(id),

    overlay(id, stored, resumeCommand) {
      const run = live.get(id);
      const failure = failures.get(id);
      if (stored === null && run === undefined) return null;
      const base: SessionDetail = stored ?? {
        summary: { id, title: "", state: "active", updatedAt: new Date().toISOString() },
        messages: [],
        run: { kind: "idle" },
        resumeCommand,
      };
      const messages: Message[] = [...base.messages];
      // Claude Code creates the file a moment before it writes the prompt into it.
      const promptMissing = run !== undefined && !base.messages.some((m) => m.kind === "user");
      if (run !== undefined) {
        if (promptMissing) messages.push({ kind: "user", id: parseMessageId("live-prompt"), text: run.prompt });
        if (run.reply !== null && !onDisk(base.messages, run.reply)) messages.push(run.reply);
        if (run.approval !== null) messages.push(run.approval.message);
      } else if (failure !== undefined) {
        messages.push(failure);
      }
      const title = run !== undefined && (promptMissing || base.summary.title === UNTITLED) ? titleOf(run.prompt) : base.summary.title;
      const state = run !== undefined ? "active" : failure !== undefined ? "error" : base.summary.state;
      return {
        ...base,
        summary: { ...base.summary, title, state },
        messages,
        run: run !== undefined ? { kind: "running" } : { kind: "idle" },
      };
    },

    overlayList(stored) {
      const listed = new Set(stored.map((s) => s.id));
      const fresh: SessionSummary[] = [];
      for (const [id, run] of live) {
        if (!listed.has(id)) fresh.push({ id, title: titleOf(run.prompt), state: "active", updatedAt: run.startedAt });
      }
      const marked = stored.map((s): SessionSummary => {
        const run = live.get(s.id);
        if (run !== undefined) return { ...s, state: "active", title: s.title === UNTITLED ? titleOf(run.prompt) : s.title };
        return failures.has(s.id) ? { ...s, state: "error" } : s;
      });
      return [...fresh, ...marked];
    },

    stopAll() {
      for (const run of live.values()) run.turn.interrupt();
    },
  };
}
