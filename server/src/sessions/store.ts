/**
 * The sessions of one workspace (#5): Claude Code's session files for exactly
 * this folder, and nothing from other folders.
 *
 * Claude Code keeps them in `<config>/projects/<encoded folder>/<session id>.jsonl`;
 * see docs/session-format.md. Files are parsed once and cached by size and mtime.
 *
 * With a data folder, every transcript nook reads is also copied into nook's backup (#11,
 * docs/backup.md), and a session whose transcript Claude Code deleted is listed as archived.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isSessionId, type Message, type SessionDetail, type SessionId, type SessionSummary } from "@nook/contract";
import { openBackup, type Backup, type Described } from "../backup/backup.ts";
import { parseSession, type ParsedSession } from "./parse.ts";

/** Claude Code's folder name for a project: every character but letters and digits becomes "-". */
export function encodeProjectFolder(folder: string): string {
  return folder.replace(/[^A-Za-z0-9]/g, "-");
}

/** Claude Code's config folder: `CLAUDE_CONFIG_DIR`, else `~/.claude`. */
export function claudeConfigFolder(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env["CLAUDE_CONFIG_DIR"];
  return configured !== undefined && configured !== "" ? configured : join(homedir(), ".claude");
}

const TITLE_LENGTH = 80;
/** The title of a session whose file has no title and no prompt (yet). */
export const UNTITLED = "Untitled session";

function titleOf(parsed: ParsedSession): string {
  const raw = parsed.title ?? parsed.firstPrompt ?? UNTITLED;
  const line = raw.replace(/\s+/g, " ").trim();
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH - 1)}…` : line;
}

/** The searchable text of one message: what was said, and the files and commands Claude touched. */
function searchText(message: Message): readonly string[] {
  switch (message.kind) {
    case "user": case "assistant": return [message.text];
    case "error": case "approval": return [];
    case "activity": return message.steps.map((step) => (step.kind === "command" ? step.command : step.path));
  }
}

/** What nook's index keeps about a transcript. */
export function describeTranscript(parsed: ParsedSession, fallbackTime: string): Described {
  return { title: titleOf(parsed), updatedAt: parsed.updatedAt ?? fallbackTime, texts: parsed.messages.flatMap(searchText) };
}

/** Single-quotes a path for the shell when it needs it, keeping a leading ~ expandable. */
function shellPath(path: string): string {
  if (/^[A-Za-z0-9_./~-]+$/.test(path)) return path;
  const [head, rest] = path.startsWith("~/") ? ["~/", path.slice(2)] : ["", path];
  return `${head}'${rest.replace(/'/g, "'\\''")}'`;
}

export interface SessionStore {
  list(): Promise<readonly SessionSummary[]>;
  /** Null when this workspace has no session with that id. */
  read(id: SessionId): Promise<SessionDetail | null>;
  /** The shell command that continues a session in a terminal. */
  resumeCommand(id: SessionId): string;
  /** The backup, when the store has a data folder. */
  readonly backup: Backup | null;
  close(): void;
}

interface Cached { readonly size: number; readonly mtimeMs: number; readonly parsed: ParsedSession }

export interface SessionStoreOptions {
  readonly folder: string;
  readonly displayPath: string;
  readonly configFolder: string;
  /** nook's data folder for the backup and its index, or null for no backup. */
  readonly dataFolder: string | null;
}

export function createSessionStore(options: SessionStoreOptions): SessionStore {
  const dir = join(options.configFolder, "projects", encodeProjectFolder(options.folder));
  const cache = new Map<SessionId, Cached>();
  const backup = options.dataFolder === null ? null : openBackup({
    dataFolder: options.dataFolder,
    folder: options.folder,
    describe: (bytes) => describeTranscript(parseSession(bytes.toString("utf8"), options.folder), new Date(0).toISOString()),
  });

  /** A failing backup must never hide a session: report it and go on. */
  const backUp = (id: SessionId, bytes: Buffer, parsed: ParsedSession): void => {
    if (backup === null || parsed.messages.length === 0) return;
    try { backup.save(id, bytes); } catch (error) { console.error(`nook: could not back up ${id}:`, error); }
  };

  const load = async (id: SessionId): Promise<{ parsed: ParsedSession; mtime: Date } | null> => {
    const file = join(dir, `${id}.jsonl`);
    let info;
    try { info = await stat(file); } catch { return null; }
    if (!info.isFile()) return null;
    const hit = cache.get(id);
    if (hit?.size === info.size && hit.mtimeMs === info.mtimeMs) return { parsed: hit.parsed, mtime: info.mtime };
    const bytes = await readFile(file);
    const parsed = parseSession(bytes.toString("utf8"), options.folder);
    cache.set(id, { size: info.size, mtimeMs: info.mtimeMs, parsed });
    // Only when the file changed: the cache above is what keeps this cheap.
    backUp(id, bytes, parsed);
    return { parsed, mtime: info.mtime };
  };

  /** A session Claude Code deleted, as nook's backup has it. */
  const archived = (id: SessionId): { summary: SessionSummary; parsed: ParsedSession } | null => {
    const bytes = backup?.read(id) ?? null;
    if (bytes === null) return null;
    const parsed = parseSession(bytes.toString("utf8"), options.folder);
    const described = describeTranscript(parsed, new Date(0).toISOString());
    return { summary: { id, title: described.title, state: "archived", updatedAt: described.updatedAt }, parsed };
  };

  const summary = (id: SessionId, parsed: ParsedSession, mtime: Date): SessionSummary => ({
    id,
    title: titleOf(parsed),
    // The runner marks running and failed sessions; archived ones come from the backup (#11).
    state: "inactive",
    updatedAt: parsed.updatedAt ?? mtime.toISOString(),
  });

  const resumeCommand = (id: SessionId): string => `cd ${shellPath(options.displayPath)} && claude --resume ${id}`;

  return {
    resumeCommand,
    backup,
    close() { backup?.close(); },
    async list() {
      let names: string[];
      try { names = await readdir(dir); } catch { names = []; }
      const sessions: SessionSummary[] = [];
      for (const name of names) {
        const id = name.endsWith(".jsonl") ? name.slice(0, -".jsonl".length) : "";
        if (!isSessionId(id)) continue;
        const loaded = await load(id);
        // Files with no visible message (only settings or a cancelled start) are not chats.
        if (loaded === null || loaded.parsed.messages.length === 0) continue;
        sessions.push(summary(id, loaded.parsed, loaded.mtime));
      }
      // Archived: in the backup, but Claude Code's transcript is gone.
      const listed = new Set<SessionId>(sessions.map((s) => s.id));
      for (const kept of backup?.list() ?? []) {
        if (listed.has(kept.id) || await load(kept.id) !== null) continue;
        sessions.push({ id: kept.id, title: kept.title, state: "archived", updatedAt: kept.updatedAt });
      }
      return sessions.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    },
    async read(id) {
      const loaded = await load(id);
      if (loaded === null) {
        const kept = archived(id);
        return kept === null ? null : { summary: kept.summary, messages: kept.parsed.messages, run: { kind: "idle" }, resumeCommand: resumeCommand(id) };
      }
      return {
        summary: summary(id, loaded.parsed, loaded.mtime),
        messages: loaded.parsed.messages,
        run: { kind: "idle" },
        resumeCommand: resumeCommand(id),
      };
    },
  };
}
