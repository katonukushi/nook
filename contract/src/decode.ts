/**
 * Runtime checks for data that crosses the network. Everything the HTTP adapter
 * receives is `unknown` until one of these decoders has proven its shape, so the
 * rest of the app can trust the contract types without casts.
 */
import {
  CAPABILITY_KINDS, COPY_STATES, FILE_SCOPES, FILE_STATUSES, FRICTION_CAUSES, HINT_TOPICS, PROCESS_STATUSES, SESSION_STATES, isMessageId, isSessionId,
  type ActivityStep, type AllWorkspaces, type Capability, type ContextPart, type DiffLine, type FrictionGroup, type Hint, type InstructionFile,
  type InstructionsCheck, type Kept, type Message, type MessageId, type NookSettings, type SearchHit, type ServerEvent, type SessionDetail, type SessionFacts,
  type SessionId, type SessionProcess, type SessionRef, type SessionSummary, type SharedCapability, type Workspace, type WorkspaceContext,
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

function num(obj: Json, key: string, at: string): number {
  const value = obj[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new DecodeError(`${at}.${key}: expected a number`);
}

function bool(obj: Json, key: string, at: string): boolean {
  const value = obj[key];
  if (typeof value === "boolean") return value;
  throw new DecodeError(`${at}.${key}: expected a boolean`);
}

function date(obj: Json, key: string, at: string): string {
  const value = str(obj, key, at);
  if (Number.isNaN(Date.parse(value))) throw new DecodeError(`${at}.${key}: not a date`);
  return value;
}

/** Null stays null; everything else must decode. A missing key is an error, not null. */
function nullable<T>(obj: Json, key: string, at: string, decode: (obj: Json, key: string, at: string) => T): T | null {
  return obj[key] === null ? null : decode(obj, key, at);
}

function list<T>(obj: Json, key: string, at: string, item: (value: unknown, at: string) => T): readonly T[] {
  const value = obj[key];
  if (!Array.isArray(value)) throw new DecodeError(`${at}.${key}: expected an array`);
  return value.map((entry: unknown, i) => item(entry, `${at}.${key}[${String(i)}]`));
}

function strings(obj: Json, key: string, at: string): readonly string[] {
  return list(obj, key, at, (value, where) => {
    if (typeof value === "string") return value;
    throw new DecodeError(`${where}: expected a string`);
  });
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

export function decodeWorkspace(value: unknown, at = "workspace"): Workspace {
  const obj = record(value, at);
  return { name: str(obj, "name", at), path: str(obj, "path", at) };
}

export function decodeSessionSummary(value: unknown, at = "session"): SessionSummary {
  const obj = record(value, at);
  return {
    id: sessionId(obj, "id", at),
    title: str(obj, "title", at),
    state: oneOf(SESSION_STATES, obj["state"], `${at}.state`),
    endedWithError: bool(obj, "endedWithError", at),
    updatedAt: date(obj, "updatedAt", at),
    folder: nullable(obj, "folder", at, str),
    headless: bool(obj, "headless", at),
    status: nullable(obj, "status", at, (o, key, where) => oneOf(PROCESS_STATUSES, o[key], `${where}.${key}`)),
    doing: nullable(obj, "doing", at, str),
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
  const kind = oneOf(["read", "edit", "command", "tool"] as const, obj["kind"], `${at}.kind`);
  const blocked = nullable(obj, "blocked", at, str);
  switch (kind) {
    case "read": return { kind, path: str(obj, "path", at), blocked };
    case "edit": return { kind, path: str(obj, "path", at), diff: list(obj, "diff", at, decodeDiffLine), blocked };
    case "command": return {
      kind, command: str(obj, "command", at), blocked,
      exitCode: nullable(obj, "exitCode", at, num), output: str(obj, "output", at), hiddenLines: num(obj, "hiddenLines", at),
    };
    case "tool": return { kind, name: str(obj, "name", at), detail: str(obj, "detail", at), blocked };
  }
}

export function decodeMessage(value: unknown, at = "message"): Message {
  const obj = record(value, at);
  const kind = oneOf(["user", "assistant", "error", "activity"] as const, obj["kind"], `${at}.kind`);
  const id = messageId(obj, "id", at);
  switch (kind) {
    case "user": return { kind, id, text: str(obj, "text", at), at: nullable(obj, "at", at, date) };
    case "assistant": return { kind, id, text: str(obj, "text", at) };
    case "error": return { kind, id, title: str(obj, "title", at), detail: str(obj, "detail", at) };
    case "activity": return { kind, id, steps: list(obj, "steps", at, decodeStep) };
  }
}

function decodeProcess(parent: Json, key: string, at: string): SessionProcess {
  const where = `${at}.${key}`;
  const obj = record(parent[key], where);
  return {
    pid: num(obj, "pid", where),
    status: oneOf(PROCESS_STATUSES, obj["status"], `${where}.status`),
    startedAt: date(obj, "startedAt", where),
    folder: str(obj, "folder", where),
  };
}

function decodeFacts(value: unknown, at: string): SessionFacts {
  const obj = record(value, at);
  const tokens = record(obj["tokens"], `${at}.tokens`);
  return {
    startedAt: nullable(obj, "startedAt", at, date),
    bytes: num(obj, "bytes", at),
    models: strings(obj, "models", at),
    tokens: {
      input: num(tokens, "input", `${at}.tokens`), output: num(tokens, "output", `${at}.tokens`),
      cacheRead: num(tokens, "cacheRead", `${at}.tokens`), cacheWrite: num(tokens, "cacheWrite", `${at}.tokens`),
    },
    contextTokens: num(obj, "contextTokens", at),
    compactions: num(obj, "compactions", at),
    toolCalls: num(obj, "toolCalls", at),
    blockedCalls: num(obj, "blockedCalls", at),
    claudeVersion: nullable(obj, "claudeVersion", at, str),
  };
}

function decodeKept(value: unknown, at: string): Kept {
  const obj = record(value, at);
  return { transcriptUntil: nullable(obj, "transcriptUntil", at, date), copy: oneOf(COPY_STATES, obj["copy"], `${at}.copy`) };
}

export function decodeSessionDetail(value: unknown, at = "session"): SessionDetail {
  const obj = record(value, at);
  return {
    summary: decodeSessionSummary(obj["summary"], `${at}.summary`),
    messages: list(obj, "messages", at, decodeMessage),
    process: nullable(obj, "process", at, decodeProcess),
    facts: decodeFacts(obj["facts"], `${at}.facts`),
    kept: decodeKept(obj["kept"], `${at}.kept`),
    resumeCommand: str(obj, "resumeCommand", at),
    restoreCommand: nullable(obj, "restoreCommand", at, str),
  };
}

function decodeRef(value: unknown, at: string): SessionRef {
  const obj = record(value, at);
  return { id: sessionId(obj, "id", at), title: str(obj, "title", at) };
}

function decodeFile(value: unknown, at: string): InstructionFile {
  const obj = record(value, at);
  return {
    path: str(obj, "path", at),
    scope: oneOf(FILE_SCOPES, obj["scope"], `${at}.scope`),
    status: oneOf(FILE_STATUSES, obj["status"], `${at}.status`),
    note: str(obj, "note", at),
    content: str(obj, "content", at),
    lines: num(obj, "lines", at),
    chars: num(obj, "chars", at),
    memoryType: nullable(obj, "memoryType", at, str),
    changedAt: nullable(obj, "changedAt", at, date),
    changedBy: nullable(obj, "changedBy", at, (o, key, where) => decodeRef(o[key], `${where}.${key}`)),
    loadedIn: num(obj, "loadedIn", at),
  };
}

function decodeCheck(parent: Json, key: string, at: string): InstructionsCheck {
  const where = `${at}.${key}`;
  const obj = record(parent[key], where);
  return {
    session: decodeRef(obj["session"], `${where}.session`),
    at: date(obj, "at", where),
    notLoaded: strings(obj, "notLoaded", where),
    unexpected: strings(obj, "unexpected", where),
    changedSince: strings(obj, "changedSince", where),
  };
}

function decodePart(value: unknown, at: string): ContextPart {
  const obj = record(value, at);
  return { label: str(obj, "label", at), count: num(obj, "count", at), chars: num(obj, "chars", at) };
}

function decodeCapability(value: unknown, at: string): Capability {
  const obj = record(value, at);
  return {
    kind: oneOf(CAPABILITY_KINDS, obj["kind"], `${at}.kind`),
    name: str(obj, "name", at),
    source: str(obj, "source", at),
    tools: nullable(obj, "tools", at, num),
    offeredIn: num(obj, "offeredIn", at),
    chars: num(obj, "chars", at),
    uses: num(obj, "uses", at),
    usedIn: num(obj, "usedIn", at),
    lastUsedAt: nullable(obj, "lastUsedAt", at, date),
  };
}

function decodeFriction(value: unknown, at: string): FrictionGroup {
  const obj = record(value, at);
  return {
    cause: oneOf(FRICTION_CAUSES, obj["cause"], `${at}.cause`),
    subject: str(obj, "subject", at),
    count: num(obj, "count", at),
    sessions: list(obj, "sessions", at, decodeRef),
    lastAt: date(obj, "lastAt", at),
    example: str(obj, "example", at),
    fix: nullable(obj, "fix", at, str),
  };
}

function decodeHint(value: unknown, at: string): Hint {
  const obj = record(value, at);
  return { about: oneOf(HINT_TOPICS, obj["about"], `${at}.about`), title: str(obj, "title", at), text: str(obj, "text", at) };
}

export function decodeWorkspaceContext(value: unknown, at = "context"): WorkspaceContext {
  const obj = record(value, at);
  return {
    sessions: num(obj, "sessions", at),
    since: nullable(obj, "since", at, date),
    projectInstructions: str(obj, "projectInstructions", at),
    files: list(obj, "files", at, decodeFile),
    check: nullable(obj, "check", at, decodeCheck),
    atStart: list(obj, "atStart", at, decodePart),
    capabilities: list(obj, "capabilities", at, decodeCapability),
    friction: list(obj, "friction", at, decodeFriction),
    hints: list(obj, "hints", at, decodeHint),
  };
}

function decodeShared(value: unknown, at: string): SharedCapability {
  const obj = record(value, at);
  return {
    kind: oneOf(["skill", "server"] as const, obj["kind"], `${at}.kind`),
    name: str(obj, "name", at),
    tools: nullable(obj, "tools", at, num),
    chars: num(obj, "chars", at),
    inContext: num(obj, "inContext", at),
    uses: num(obj, "uses", at),
    usedIn: strings(obj, "usedIn", at),
    lastUsedAt: nullable(obj, "lastUsedAt", at, date),
  };
}

export function decodeAllWorkspaces(value: unknown, at = "workspaces"): AllWorkspaces {
  const obj = record(value, at);
  return {
    workspaces: num(obj, "workspaces", at),
    sessions: num(obj, "sessions", at),
    capabilities: list(obj, "capabilities", at, decodeShared),
    hints: list(obj, "hints", at, decodeHint),
  };
}

export function decodeServerEvent(value: unknown, at = "event"): ServerEvent {
  const obj = record(value, at);
  const type = oneOf(["sessions.changed", "session.changed"] as const, obj["type"], `${at}.type`);
  switch (type) {
    case "sessions.changed": return { type, sessions: list(obj, "sessions", at, decodeSessionSummary) };
    case "session.changed": return { type, id: sessionId(obj, "id", at) };
  }
}

export function decodeNookSettings(value: unknown, at = "settings"): NookSettings {
  const obj = record(value, at);
  const cleanup = record(obj["cleanup"], `${at}.cleanup`);
  const health = record(obj["health"], `${at}.health`);
  return {
    version: str(obj, "version", at),
    configFolder: str(obj, "configFolder", at),
    configured: bool(obj, "configured", at),
    projectFolder: str(obj, "projectFolder", at),
    transcripts: num(obj, "transcripts", at),
    registryFolder: str(obj, "registryFolder", at),
    backup: nullable(obj, "backup", at, (from, key) => {
      const where = `${at}.${key}`;
      const backup = record(from[key], where);
      return {
        folder: str(backup, "folder", where), bytes: num(backup, "bytes", where),
        workspaces: num(backup, "workspaces", where), sessions: num(backup, "sessions", where),
        waiting: num(backup, "waiting", where), failed: num(backup, "failed", where),
      };
    }),
    cleanup: { days: num(cleanup, "days", `${at}.cleanup`), source: nullable(cleanup, "source", `${at}.cleanup`, str) },
    leaving: list(obj, "leaving", at, (entry, where) => {
      const leaving = record(entry, where);
      return { id: sessionId(leaving, "id", where), title: str(leaving, "title", where), until: date(leaving, "until", where), copied: bool(leaving, "copied", where) };
    }),
    health: {
      claudeVersion: nullable(health, "claudeVersion", `${at}.health`, str),
      lines: num(health, "lines", `${at}.health`),
      sessions: num(health, "sessions", `${at}.health`),
      kinds: list(health, "kinds", `${at}.health`, (entry, where) => {
        const kind = record(entry, where);
        return { kind: str(kind, "kind", where), count: num(kind, "count", where) };
      }),
    },
  };
}

export function decodeSearchHits(value: unknown, at = "hits"): readonly SearchHit[] {
  return list({ hits: value }, "hits", at, (entry, where) => {
    const obj = record(entry, where);
    return {
      id: sessionId(obj, "id", where),
      snippet: list(obj, "snippet", where, (part, partAt) => {
        const p = record(part, partAt);
        return { text: str(p, "text", partAt), hit: bool(p, "hit", partAt) };
      }),
    };
  });
}
