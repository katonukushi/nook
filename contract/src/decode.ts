/**
 * Runtime checks for data that crosses the network. Everything the HTTP adapter
 * receives is `unknown` until one of these decoders has proven its shape, so the
 * rest of the app can trust the contract types without casts.
 */
import {
  APPROVAL_MODES, EFFORTS, MODELS, SESSION_STATES, isMessageId, isSessionId,
  type ActivityStep, type AssistantMessage, type Command, type CommandResult, type DiffLine, type Message, type MessageId,
  type ModelChoice, type RunState, type ServerEvent, type SessionDetail, type SessionId,
  type SessionSummary, type Workspace,
} from "./contract.ts";

export class DecodeError extends Error {
  override readonly name = "DecodeError";
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown, at: string): Json {
  if (isRecord(value)) return value;
  throw new DecodeError(`${at}: expected an object`);
}

function str(obj: Json, key: string, at: string): string {
  const value = obj[key];
  if (typeof value === "string") return value;
  throw new DecodeError(`${at}.${key}: expected a string`);
}

function bool(obj: Json, key: string, at: string): boolean {
  const value = obj[key];
  if (typeof value === "boolean") return value;
  throw new DecodeError(`${at}.${key}: expected a boolean`);
}

function list<T>(obj: Json, key: string, at: string, item: (value: unknown, at: string) => T): readonly T[] {
  const value = obj[key];
  if (!Array.isArray(value)) throw new DecodeError(`${at}.${key}: expected an array`);
  return value.map((entry: unknown, i) => item(entry, `${at}.${key}[${String(i)}]`));
}

function oneOf<T extends string>(values: readonly T[], value: unknown, at: string): T {
  for (const candidate of values) if (candidate === value) return candidate;
  throw new DecodeError(`${at}: expected one of ${values.join(", ")}`);
}

function sessionId(obj: Json, key: string, at: string): SessionId {
  const value = str(obj, key, at);
  if (isSessionId(value)) return value;
  throw new DecodeError(`${at}.${key}: not a session id`);
}

function messageId(obj: Json, key: string, at: string): MessageId {
  const value = str(obj, key, at);
  if (isMessageId(value)) return value;
  throw new DecodeError(`${at}.${key}: not a message id`);
}

export function decodeModelChoice(value: unknown, at = "model"): ModelChoice {
  const obj = record(value, at);
  return {
    model: oneOf(MODELS, obj["model"], `${at}.model`),
    effort: oneOf(EFFORTS, obj["effort"], `${at}.effort`),
    approval: oneOf(APPROVAL_MODES, obj["approval"], `${at}.approval`),
  };
}

export function decodeWorkspace(value: unknown, at = "workspace"): Workspace {
  const obj = record(value, at);
  const color = str(obj, "color", at);
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new DecodeError(`${at}.color: expected #rrggbb`);
  return { name: str(obj, "name", at), path: str(obj, "path", at), color, model: decodeModelChoice(obj["model"], `${at}.model`) };
}

export function decodeSessionSummary(value: unknown, at = "session"): SessionSummary {
  const obj = record(value, at);
  const updatedAt = str(obj, "updatedAt", at);
  if (Number.isNaN(Date.parse(updatedAt))) throw new DecodeError(`${at}.updatedAt: not a date`);
  return {
    id: sessionId(obj, "id", at),
    title: str(obj, "title", at),
    state: oneOf(SESSION_STATES, obj["state"], `${at}.state`),
    updatedAt,
  };
}

export function decodeSessionList(value: unknown, at = "sessions"): readonly SessionSummary[] {
  return list({ sessions: value }, "sessions", at, decodeSessionSummary);
}

function decodeDiffLine(value: unknown, at: string): DiffLine {
  const obj = record(value, at);
  return { kind: oneOf(["context", "add", "remove"] as const, obj["kind"], `${at}.kind`), text: str(obj, "text", at) };
}

function decodeStep(value: unknown, at: string): ActivityStep {
  const obj = record(value, at);
  const kind = oneOf(["read", "edit", "command"] as const, obj["kind"], `${at}.kind`);
  switch (kind) {
    case "read": return { kind, path: str(obj, "path", at) };
    case "edit": return { kind, path: str(obj, "path", at), diff: list(obj, "diff", at, decodeDiffLine) };
    case "command": return { kind, command: str(obj, "command", at) };
  }
}

export function decodeMessage(value: unknown, at = "message"): Message {
  const obj = record(value, at);
  const kind = oneOf(["user", "assistant", "error", "activity", "approval"] as const, obj["kind"], `${at}.kind`);
  const id = messageId(obj, "id", at);
  switch (kind) {
    case "user": return { kind, id, text: str(obj, "text", at) };
    case "assistant": return { kind, id, text: str(obj, "text", at), streaming: bool(obj, "streaming", at) };
    case "error": return { kind, id, title: str(obj, "title", at), detail: str(obj, "detail", at) };
    case "activity": return { kind, id, steps: list(obj, "steps", at, decodeStep) };
    case "approval": return { kind, id, title: str(obj, "title", at), detail: str(obj, "detail", at) };
  }
}

function decodeAssistantMessage(value: unknown, at: string): AssistantMessage {
  const message = decodeMessage(value, at);
  if (message.kind === "assistant") return message;
  throw new DecodeError(`${at}.kind: expected assistant`);
}

function decodeRun(value: unknown, at: string): RunState {
  const obj = record(value, at);
  const kind = oneOf(["idle", "running", "queued"] as const, obj["kind"], `${at}.kind`);
  switch (kind) {
    case "idle": return { kind };
    case "running": return { kind };
    case "queued": {
      const q = record(obj["queued"], `${at}.queued`);
      return { kind, queued: { id: messageId(q, "id", `${at}.queued`), text: str(q, "text", `${at}.queued`) } };
    }
  }
}

export function decodeSessionDetail(value: unknown, at = "session"): SessionDetail {
  const obj = record(value, at);
  return {
    summary: decodeSessionSummary(obj["summary"], `${at}.summary`),
    messages: list(obj, "messages", at, decodeMessage),
    run: decodeRun(obj["run"], `${at}.run`),
    resumeCommand: str(obj, "resumeCommand", at),
  };
}

export function decodeCommandResult(value: unknown, at = "result"): CommandResult {
  const obj = record(value, at);
  return bool(obj, "ok", at) ? { ok: true } : { ok: false, error: str(obj, "error", at) };
}

export function decodeServerEvent(value: unknown, at = "event"): ServerEvent {
  const obj = record(value, at);
  const type = oneOf(["sessions.changed", "session.changed", "session.reply", "workspace.changed"] as const, obj["type"], `${at}.type`);
  switch (type) {
    case "sessions.changed": return { type, sessions: list(obj, "sessions", at, decodeSessionSummary) };
    case "session.changed": return { type, session: decodeSessionDetail(obj["session"], `${at}.session`) };
    case "session.reply": return { type, sessionId: sessionId(obj, "sessionId", at), message: decodeAssistantMessage(obj["message"], `${at}.message`) };
    case "workspace.changed": return { type, workspace: decodeWorkspace(obj["workspace"], `${at}.workspace`) };
  }
}

/** Commands arrive at the server from the browser: the server trusts none until decoded. */
export function decodeCommand(value: unknown, at = "command"): Command {
  const obj = record(value, at);
  const type = oneOf(
    ["session.create", "message.send", "run.stop", "message.queue", "queue.sendNow", "queue.drop",
      "session.restore", "approval.answer", "model.change", "dictation.start", "dictation.stop", "actions.open", "settings.open"] as const,
    obj["type"], `${at}.type`,
  );
  switch (type) {
    case "session.create": return { type, sessionId: sessionId(obj, "sessionId", at), text: str(obj, "text", at) };
    case "approval.answer": return { type, sessionId: sessionId(obj, "sessionId", at), approvalId: messageId(obj, "approvalId", at), allow: bool(obj, "allow", at) };
    case "message.send":
    case "message.queue": return { type, sessionId: sessionId(obj, "sessionId", at), text: str(obj, "text", at) };
    case "run.stop":
    case "session.restore": return { type, sessionId: sessionId(obj, "sessionId", at) };
    case "queue.sendNow":
    case "queue.drop": return { type, sessionId: sessionId(obj, "sessionId", at), queuedId: messageId(obj, "queuedId", at) };
    case "model.change": return { type, choice: decodeModelChoice(obj["choice"], `${at}.choice`) };
    case "dictation.stop": return { type, send: bool(obj, "send", at) };
    case "dictation.start":
    case "actions.open":
    case "settings.open": return { type };
  }
}
