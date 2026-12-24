/**
 * The API contract between nook's front end and back end. nook is read-only:
 *   - queries (getWorkspace, listSessions, getSession, getContext) read,
 *   - events  (subscribe) say what changed on disk.
 * There are no commands: everything that changes something happens in the terminal.
 * The nook server implements this over HTTP; see docs/api.md.
 */

// ---------- Identifiers ----------

declare const sessionIdBrand: unique symbol;
declare const messageIdBrand: unique symbol;

/** A Claude Code session id (a UUID). Create one with `parseSessionId`. */
export type SessionId = string & { readonly [sessionIdBrand]: true };
/** A message id within a session. Create one with `parseMessageId`. */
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
}

// ---------- Sessions ----------

/** The three states of docs/glossary.md. */
export const SESSION_STATES = ["running", "ended", "archived"] as const;
export type SessionState = (typeof SESSION_STATES)[number];

export interface SessionSummary {
  readonly id: SessionId;
  readonly title: string;
  readonly state: SessionState;
  /** Marker: the last reply in the transcript is an API error. Never set while the session runs. */
  readonly endedWithError: boolean;
  /** ISO 8601 time of the last activity. */
  readonly updatedAt: string;
  /** The subfolder it was started in, relative to the workspace, or null for the workspace itself. */
  readonly folder: string | null;
  /** Only ever run by `claude -p` or the Agent SDK. */
  readonly headless: boolean;
  /** What its process does while it runs, or null. */
  readonly status: ProcessStatus | null;
  /** The step Claude is at in a few words ("Editing plans/lisbon.md"), or null: not busy, or nothing since your last prompt. The last step stays until Claude writes something. */
  readonly doing: string | null;
}

/** `busy`: Claude is working. `waiting`: Claude asks for a permission or an answer. `idle`: Claude is done and waits for you. `unknown`: a status nook does not know. */
export const PROCESS_STATUSES = ["busy", "waiting", "idle", "unknown"] as const;
export type ProcessStatus = (typeof PROCESS_STATUSES)[number];

/** The `claude` process that has a session open, from Claude Code's live-session registry. */
export interface SessionProcess {
  readonly pid: number;
  readonly status: ProcessStatus;
  readonly startedAt: string;
  /** Folder the process works in, for display. */
  readonly folder: string;
}

export interface TokenCount {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

/** Everything about a session that is not its conversation (Figma: session details). */
export interface SessionFacts {
  readonly startedAt: string | null;
  readonly bytes: number;
  readonly models: readonly string[];
  readonly tokens: TokenCount;
  /** Tokens in Claude's context at the newest reply. */
  readonly contextTokens: number;
  readonly compactions: number;
  readonly toolCalls: number;
  /** Tool calls that were stopped (by you, a rule, a hook, the sandbox, …). */
  readonly blockedCalls: number;
  readonly claudeVersion: string | null;
}

/** `behind`: the copy is older than the transcript. `failed`: the last copy did not work. `off`: nook keeps no backup. `only`: the transcript is gone. */
export const COPY_STATES = ["current", "behind", "failed", "off", "only"] as const;
export type CopyState = (typeof COPY_STATES)[number];

/** How long this session stays (#10). */
export interface Kept {
  /** When Claude Code's cleanup may delete the transcript, if nothing is written to it before. Null: it is gone already, or nook does not know. */
  readonly transcriptUntil: string | null;
  readonly copy: CopyState;
}

export interface SessionDetail {
  readonly summary: SessionSummary;
  readonly messages: readonly Message[];
  /** Set while the session runs. */
  readonly process: SessionProcess | null;
  readonly facts: SessionFacts;
  readonly kept: Kept;
  /** Shell command that continues this session in a terminal. */
  readonly resumeCommand: string;
  /** Archived sessions only: the command that puts the transcript back first. */
  readonly restoreCommand: string | null;
}

// ---------- Messages ----------

/** Figma: Prompt, Reply, Notice and Activity. `at`: when the prompt was sent (ISO 8601), if the transcript says so. */
export type Message =
  | { readonly kind: "user"; readonly id: MessageId; readonly text: string; readonly at: string | null }
  | { readonly kind: "assistant"; readonly id: MessageId; readonly text: string }
  | { readonly kind: "error"; readonly id: MessageId; readonly title: string; readonly detail: string }
  | { readonly kind: "activity"; readonly id: MessageId; readonly steps: readonly ActivityStep[] };

/** `blocked` says in one line why a step did not run (or was cut short); null when nothing stopped it. */
export type ActivityStep =
  | { readonly kind: "read"; readonly path: string; readonly blocked: string | null }
  | { readonly kind: "edit"; readonly path: string; readonly diff: readonly DiffLine[]; readonly blocked: string | null }
  | {
    readonly kind: "command"; readonly command: string; readonly blocked: string | null;
    /** Null while the command has no result (yet). */
    readonly exitCode: number | null;
    /** The start of the output; `hiddenLines` more were cut. */
    readonly output: string;
    readonly hiddenLines: number;
  }
  /** Any other tool: search, web, skills, subagents, MCP. */
  | { readonly kind: "tool"; readonly name: string; readonly detail: string; readonly blocked: string | null };

export interface DiffLine {
  readonly kind: "context" | "add" | "remove";
  readonly text: string;
}

// ---------- Context: what Claude reads and can use in this workspace ----------

export const FILE_SCOPES = ["managed", "user", "parent", "project", "local", "rule", "import", "agents", "memory-index", "memory"] as const;
export type FileScope = (typeof FILE_SCOPES)[number];
/** `start`: read at every session start. `later`: read when Claude works in a subfolder or needs it. */
export const FILE_STATUSES = ["start", "later", "skipped", "missing"] as const;
export type FileStatus = (typeof FILE_STATUSES)[number];

export interface SessionRef { readonly id: SessionId; readonly title: string }

/** One Markdown file Claude Code reads, could read, or skips. */
export interface InstructionFile {
  /** For display: relative inside the workspace, else with ~. */
  readonly path: string;
  readonly scope: FileScope;
  readonly status: FileStatus;
  /** Why it is (not) read, in one line. */
  readonly note: string;
  /** Empty for missing files; cut at 64 KB. */
  readonly content: string;
  readonly lines: number;
  /** Characters Claude gets, without HTML comments. */
  readonly chars: number;
  /** The `type` of a memory. */
  readonly memoryType: string | null;
  readonly changedAt: string | null;
  /** The session whose Edit or Write changed it last, as far as nook can see. */
  readonly changedBy: SessionRef | null;
  /** In how many sessions of this workspace Claude Code recorded loading it. */
  readonly loadedIn: number;
}

/** nook's expectation compared with what Claude Code recorded in the newest session. */
export interface InstructionsCheck {
  readonly session: SessionRef;
  readonly at: string;
  /** Files nook expects at the start that Claude Code did not load. */
  readonly notLoaded: readonly string[];
  /** Files Claude Code loaded that nook does not expect. */
  readonly unexpected: readonly string[];
  /** Files created or deleted after that session started: they explain a difference and prove nothing. */
  readonly changedSince: readonly string[];
}

/** One part of what the newest session put into the context before the first prompt. */
export interface ContextPart {
  readonly label: string;
  readonly count: number;
  readonly chars: number;
}

export const CAPABILITY_KINDS = ["skill", "server", "tool", "agent", "hook"] as const;
export type CapabilityKind = (typeof CAPABILITY_KINDS)[number];

/** A skill, MCP server, built-in tool, subagent or hook: how often it is in context, how often it is used. */
export interface Capability {
  readonly kind: CapabilityKind;
  readonly name: string;
  readonly source: string;
  /** MCP servers: how many tools it brings. */
  readonly tools: number | null;
  /** Sessions here that had it in context. */
  readonly offeredIn: number;
  /** Characters it adds to the context at start, in the newest session that had it. */
  readonly chars: number;
  readonly uses: number;
  readonly usedIn: number;
  readonly lastUsedAt: string | null;
}

/** What slowed Claude down: who or what stopped a tool call, or made it wait for you. */
export const FRICTION_CAUSES = ["sandbox", "rule", "classifier", "safety", "hook", "you", "asked", "missing"] as const;
export type FrictionCause = (typeof FRICTION_CAUSES)[number];

export interface FrictionGroup {
  readonly cause: FrictionCause;
  /** What was stopped: a host, a path, a command, a tool. */
  readonly subject: string;
  readonly count: number;
  readonly sessions: readonly SessionRef[];
  readonly lastAt: string;
  /** The newest call, shortened. */
  readonly example: string;
  /** A setting you could add to settings.json, or null when nook has no safe suggestion. */
  readonly fix: string | null;
}

/** Something worth changing. `about`: the part of Context it belongs to. */
export const HINT_TOPICS = ["instructions", "tools", "permissions"] as const;
export interface Hint {
  readonly about: (typeof HINT_TOPICS)[number];
  readonly title: string;
  /** What it costs and what to do about it. */
  readonly text: string;
}

export interface WorkspaceContext {
  /** How many transcripts the numbers come from, and since when. */
  readonly sessions: number;
  readonly since: string | null;
  /** Claude Code's setting "Project instructions". */
  readonly projectInstructions: string;
  readonly files: readonly InstructionFile[];
  /** Null when no session recorded what it loaded. */
  readonly check: InstructionsCheck | null;
  readonly atStart: readonly ContextPart[];
  readonly capabilities: readonly Capability[];
  readonly friction: readonly FrictionGroup[];
  readonly hints: readonly Hint[];
}

// ---------- All workspaces ----------

/** A skill or MCP server, across every folder with sessions on this computer. */
export interface SharedCapability {
  readonly kind: Extract<CapabilityKind, "skill" | "server">;
  readonly name: string;
  /** MCP servers: how many tools it brings. */
  readonly tools: number | null;
  /** Characters it adds to the context at start, in the newest session that had it. */
  readonly chars: number;
  /** Workspaces whose newest session had it in context. */
  readonly inContext: number;
  readonly uses: number;
  /** The folders that used it, most first; also those that are gone. */
  readonly usedIn: readonly string[];
  readonly lastUsedAt: string | null;
}

/** Names and numbers only: nothing of a conversation in another folder. */
export interface AllWorkspaces {
  /** Folders with sessions that still exist, and their sessions. */
  readonly workspaces: number;
  readonly sessions: number;
  readonly capabilities: readonly SharedCapability[];
  readonly hints: readonly Hint[];
}

// ---------- Search ----------

/** A session with every word of the query in one message (or file path, or command). */
export interface SearchHit {
  readonly id: SessionId;
  /** The words around the first match; `hit` marks what matched. */
  readonly snippet: readonly { readonly text: string; readonly hit: boolean }[];
}

// ---------- Settings: what nook reads and keeps ----------

/** How long Claude Code keeps transcripts; `source` is the settings file that says so, null for its default. */
export interface CleanupSetting {
  readonly days: number;
  readonly source: string | null;
}

/** Lines nook did not understand, in this workspace: kinds and counts, never content. */
export interface ReadingHealth {
  /** Claude Code's version in the newest transcript. */
  readonly claudeVersion: string | null;
  readonly lines: number;
  readonly sessions: number;
  readonly kinds: readonly { readonly kind: string; readonly count: number }[];
}

/** A session whose transcript Claude Code's cleanup deletes soon. */
export interface LeavingSession extends SessionRef {
  /** The next start of `claude` after this time deletes it. */
  readonly until: string;
  /** nook has a copy of all of it, with its subagents, so the session stays as archived. */
  readonly copied: boolean;
}

export interface NookSettings {
  /** Of nook itself. */
  readonly version: string;
  /** Claude Code's config folder. */
  readonly configFolder: string;
  /** `CLAUDE_CONFIG_DIR` names it; otherwise it is the default. */
  readonly configured: boolean;
  readonly projectFolder: string;
  /** Sessions with a transcript in the project folder. */
  readonly transcripts: number;
  readonly registryFolder: string;
  readonly backup: {
    readonly folder: string;
    /** Of the whole data folder, for every workspace. */
    readonly bytes: number;
    readonly workspaces: number;
    /** Sessions of this workspace that have a copy. */
    readonly sessions: number;
    /** Running sessions that wrote something since their last copy. */
    readonly waiting: number;
    /** Sessions whose newest copy failed. */
    readonly failed: number;
  } | null;
  readonly cleanup: CleanupSetting;
  /** Within the next seven days: first those without a full copy, then the first to go (#10). */
  readonly leaving: readonly LeavingSession[];
  readonly health: ReadingHealth;
}

// ---------- Events: what changed on disk ----------

export type ServerEvent =
  | { readonly type: "sessions.changed"; readonly sessions: readonly SessionSummary[] }
  /** Something in this session changed: read it again if it is open. */
  | { readonly type: "session.changed"; readonly id: SessionId };

// ---------- The API ----------

export interface NookApi {
  getWorkspace(): Promise<Workspace>;
  listSessions(): Promise<readonly SessionSummary[]>;
  getSession(id: SessionId): Promise<SessionDetail>;
  getContext(): Promise<WorkspaceContext>;
  /** The first look reads every transcript on this computer and can take some seconds. */
  getAllWorkspaces(): Promise<AllWorkspaces>;
  getSettings(): Promise<NookSettings>;
  /** Searches the text of every conversation in the backup; the last word may be unfinished. */
  search(query: string): Promise<readonly SearchHit[]>;
  /** Returns a function that stops listening. `onReconnect` runs when a lost connection is back. */
  subscribe(listener: (event: ServerEvent) => void, onReconnect?: () => void): () => void;
}
