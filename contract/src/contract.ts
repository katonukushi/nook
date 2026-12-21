/**
 * The API contract between nook's front end and back end.
 *
 * The front end only ever:
 *   - reads with queries   (getWorkspace, listSessions, getSession)
 *   - asks with commands   (send(command))  -> the back end does the work
 *   - listens to events    (subscribe)      -> the back end reports what changed
 *
 * It never decides anything itself. The real back end (the local nook server,
 * issues #4–#6) implements this same contract over HTTP; see docs/api.md.
 */

// ---------- Identifiers ----------

declare const sessionIdBrand: unique symbol;
declare const messageIdBrand: unique symbol;

/** A Claude Code session id (a UUID). Create one with `parseSessionId`. */
export type SessionId = string & { readonly [sessionIdBrand]: true };
/** A message or queued-message id within a session. Create one with `parseMessageId`. */
export type MessageId = string & { readonly [messageIdBrand]: true };

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MESSAGE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isSessionId(value: string): value is SessionId {
  return SESSION_ID.test(value);
}
export function isMessageId(value: string): value is MessageId {
  return MESSAGE_ID.test(value);
}
export function parseSessionId(value: string): SessionId {
  if (isSessionId(value)) return value;
  throw new TypeError(`Not a session id: ${value}`);
}
export function parseMessageId(value: string): MessageId {
  if (isMessageId(value)) return value;
  throw new TypeError(`Not a message id: ${value}`);
}

// ---------- Workspace ----------

export interface Workspace {
  /** Display name, e.g. "traveling". */
  readonly name: string;
  /** Folder on disk, e.g. "~/workspaces/traveling". */
  readonly path: string;
  /** Workspace colour as #rrggbb, shown in the chip and the footer mark. */
  readonly color: string;
  /** Model settings used for the next message. */
  readonly model: ModelChoice;
}

export const MODELS = ["opus-5.5", "sonnet-5.5", "haiku-5.5"] as const;
export type ModelId = (typeof MODELS)[number];
export const EFFORTS = ["low", "medium", "high"] as const;
export type Effort = (typeof EFFORTS)[number];
export const APPROVAL_MODES = ["ask", "auto"] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

export interface ModelChoice {
  readonly model: ModelId;
  readonly effort: Effort;
  readonly approval: ApprovalMode;
}

// ---------- Sessions ----------

/** Figma: Status marker. */
export const SESSION_STATES = ["active", "inactive", "archived", "error"] as const;
export type SessionState = (typeof SESSION_STATES)[number];

export interface SessionSummary {
  readonly id: SessionId;
  readonly title: string;
  readonly state: SessionState;
  /** ISO 8601 time of the last activity. */
  readonly updatedAt: string;
}

/** What Claude Code is doing in a session right now. Owned by the back end. */
export type RunState =
  | { readonly kind: "idle" }
  | { readonly kind: "running" }
  | { readonly kind: "queued"; readonly queued: QueuedMessage };

export interface QueuedMessage {
  readonly id: MessageId;
  readonly text: string;
}

export interface SessionDetail {
  readonly summary: SessionSummary;
  readonly messages: readonly Message[];
  readonly run: RunState;
  /** Shell command that continues this session in a terminal. */
  readonly resumeCommand: string;
}

// ---------- Messages ----------

/**
 * Figma: Message (User, Assistant, Streaming, Error) and Background activity.
 * `approval` is a tool Claude Code waits to use until the user allows or denies it (#9, design in #35);
 * it is always the last message while it waits.
 */
export type Message =
  | { readonly kind: "user"; readonly id: MessageId; readonly text: string }
  | { readonly kind: "assistant"; readonly id: MessageId; readonly text: string; readonly streaming: boolean }
  | { readonly kind: "error"; readonly id: MessageId; readonly title: string; readonly detail: string }
  | { readonly kind: "activity"; readonly id: MessageId; readonly steps: readonly ActivityStep[] }
  | { readonly kind: "approval"; readonly id: MessageId; readonly title: string; readonly detail: string };

export type AssistantMessage = Extract<Message, { readonly kind: "assistant" }>;

export type ActivityStep =
  | { readonly kind: "read"; readonly path: string }
  | { readonly kind: "edit"; readonly path: string; readonly diff: readonly DiffLine[] }
  | { readonly kind: "command"; readonly command: string };

export interface DiffLine {
  readonly kind: "context" | "add" | "remove";
  readonly text: string;
}

// ---------- Commands: everything the front end can ask for ----------

/**
 * Every user action that changes data or starts work. The front end sends these
 * through `dispatch()` and nowhere else. Visual-only actions (typing, opening the
 * activity panel, the dictation waveform) stay in the front end and are not here.
 */
export type Command =
  /** The front end picks the new session's id (a random UUID), so it can open the chat once it appears. */
  | { readonly type: "session.create"; readonly sessionId: SessionId; readonly text: string }
  | { readonly type: "message.send"; readonly sessionId: SessionId; readonly text: string }
  | { readonly type: "run.stop"; readonly sessionId: SessionId }
  | { readonly type: "message.queue"; readonly sessionId: SessionId; readonly text: string }
  | { readonly type: "queue.sendNow"; readonly sessionId: SessionId; readonly queuedId: MessageId }
  | { readonly type: "queue.drop"; readonly sessionId: SessionId; readonly queuedId: MessageId }
  | { readonly type: "session.restore"; readonly sessionId: SessionId }
  | { readonly type: "approval.answer"; readonly sessionId: SessionId; readonly approvalId: MessageId; readonly allow: boolean }
  | { readonly type: "model.change"; readonly choice: ModelChoice }
  | { readonly type: "dictation.start" }
  | { readonly type: "dictation.stop"; readonly send: boolean }
  | { readonly type: "actions.open" }
  | { readonly type: "settings.open" };

export type CommandType = Command["type"];

export type CommandResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

// ---------- Events: what the back end reports ----------

export type ServerEvent =
  | { readonly type: "sessions.changed"; readonly sessions: readonly SessionSummary[] }
  | { readonly type: "session.changed"; readonly session: SessionDetail }
  /** The reply Claude is writing right now, sent as it grows: replaces the message with the same id, or is appended. */
  | { readonly type: "session.reply"; readonly sessionId: SessionId; readonly message: AssistantMessage }
  | { readonly type: "workspace.changed"; readonly workspace: Workspace };

// ---------- The API ----------

export interface NookApi {
  getWorkspace(): Promise<Workspace>;
  listSessions(): Promise<readonly SessionSummary[]>;
  getSession(id: SessionId): Promise<SessionDetail>;
  send(command: Command): Promise<CommandResult>;
  /** Returns a function that stops listening. */
  subscribe(listener: (event: ServerEvent) => void): () => void;
}
