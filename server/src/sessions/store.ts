/**
 * The sessions started in one folder (#5; subfolders: workspaceStore.ts): Claude Code's session files for exactly
 * this folder, and nothing from other folders.
 *
 * Claude Code keeps them in `<config>/projects/<encoded folder>/<session id>.jsonl`;
 * see docs/session-format.md. Transcripts only grow, so nook reads each byte once.
 *
 * With a data folder, transcripts are also copied into nook's backup (#11, docs/backup.md),
 * and a session whose transcript Claude Code deleted is listed as archived.
 */
import { lstat, open, readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isSessionId, type Message, type Kept, type SessionDetail, type SessionId, type SessionProcess, type SessionSummary } from "@nook/contract";
import { isSubagentFile, openBackup, type Backup, type Described } from "../backup/backup.ts";
import type { Facts } from "./facts.ts";
import { createSessionReader, parseSession, type ParsedSession, type SessionReader } from "./parse.ts";
import type { Registry } from "./registry.ts";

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

/** The newest step in a few words, while the conversation ends with Claude's steps. */
export function doingOf(messages: readonly Message[]): string | null {
  const last = messages.at(-1);
  const step = last?.kind === "activity" ? last.steps.at(-1) : undefined;
  switch (step?.kind) {
    case undefined: return null;
    case "read": return `Reading ${step.path}`;
    case "edit": return `Editing ${step.path}`;
    case "command": {
      const lines = step.command.split("\n").map((l) => l.trim()).filter((l) => l !== "");
      return `Running ${(lines.find((l) => !l.startsWith("#")) ?? lines[0] ?? "").slice(0, 80)}`;
    }
    case "tool": return `Using ${step.name}`;
  }
}

/** The searchable text of one message: what was said, and the files and commands Claude touched. */
function searchText(message: Message): readonly string[] {
  switch (message.kind) {
    case "user": case "assistant": return [message.text];
    case "error": return [];
    case "activity": return message.steps.map((step) => {
      switch (step.kind) {
        case "command": return step.command;
        case "tool": return `${step.name} ${step.detail}`;
        case "read": case "edit": return step.path;
      }
    });
  }
}

/** What nook's index keeps about a transcript. */
export function describeTranscript(parsed: ParsedSession, fallbackTime: string): Described {
  return { title: titleOf(parsed), updatedAt: parsed.updatedAt ?? fallbackTime, headless: parsed.facts.headless === true, texts: parsed.messages.flatMap(searchText) };
}

/** Single-quotes a path for the shell when it needs it, keeping a leading ~ expandable. */
export function shellPath(path: string): string {
  if (/^[A-Za-z0-9_./~-]+$/.test(path)) return path;
  const [head, rest] = path.startsWith("~/") ? ["~/", path.slice(2)] : ["", path];
  return `${head}'${rest.replace(/'/g, "'\\''")}'`;
}

/** The stamp of a session that only the backup still has. */
export const ARCHIVED = "archived";

/** Order of every list of sessions. */
export function newestFirst(a: SessionSummary, b: SessionSummary): number {
  return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
}

/** One session as the context view needs it: its facts and those of its subagents. */
export interface SessionRecord {
  readonly summary: SessionSummary;
  readonly facts: Facts;
  readonly subagents: readonly Facts[];
  readonly kept: Kept;
}

export interface SessionStore {
  /** Claude Code's folder with this workspace's transcripts. */
  readonly projectFolder: string;
  list(): Promise<readonly SessionSummary[]>;
  /** Null when this workspace has no session with that id. */
  read(id: SessionId): Promise<SessionDetail | null>;
  /** Every session that still has its transcript, newest first. */
  records(): Promise<readonly SessionRecord[]>;
  /** Changes whenever `read(id)` would answer something else. Knows the sessions of the last `list()`. */
  stamps(): ReadonlyMap<SessionId, string>;
  /** Copies that were not up to date at the last look: still waiting (the session is running) or failed. */
  behind(): { readonly waiting: number; readonly failed: number };
  /** The backup, when the store has a data folder. */
  readonly backup: Backup | null;
  /** Brings the backup up to date and closes it. */
  close(): Promise<void>;
}

export interface SessionStoreOptions {
  readonly folder: string;
  readonly displayPath: string;
  /** The folder's name in the list when it is a subfolder of the workspace (workspaceStore.ts). */
  readonly label?: string | null;
  readonly configFolder: string;
  /** nook's data folder for the backup and its index, or null for no backup. */
  readonly dataFolder: string | null;
  readonly registry: Registry;
  /** Claude Code's `cleanupPeriodDays` for this workspace (settings.ts). Without it nook does not say when a transcript goes. */
  readonly cleanupDays?: () => Promise<number>;
  /** The transcript of a running session is copied at most this often: every copy hashes and indexes all of it. */
  readonly backupEveryMs?: number;
}

interface Cached {
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  /** Bytes the reader has seen: up to the last complete line. */
  readonly offset: number;
  readonly reader: SessionReader;
  readonly parsed: ParsedSession;
}

const DAY = 24 * 60 * 60 * 1000;
/** A subagent that wrote within this time probably goes on. The others are looked at this often. */
const SUBAGENT_QUIET_MS = 10 * 60 * 1000;

/** `at` was less than `span` before `now`. A file dated in the future says nothing. */
const within = (span: number, at: number, now: number): boolean => now >= at && now - at < span;

/** Claude Code's cleanup goes by the time of the last write. A setting of a million years has no date. */
function keptUntil(mtimeMs: number, days: number): string | null {
  const at = new Date(mtimeMs + days * DAY);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

const NEWLINE = 0x0a;

/** Reads a growing JSONL file, each byte once: looks at the same file wait for each other, because they feed one reader. */
function createFileReader(folder: string): (file: string) => Promise<Cached | null> {
  const cache = new Map<string, Cached>();
  const latest = new Map<string, Promise<Cached | null>>();
  const look = async (file: string): Promise<Cached | null> => {
    let info;
    try { info = await stat(file); } catch { cache.delete(file); return null; }
    if (!info.isFile()) return null;
    const hit = cache.get(file);
    if (hit?.ino === info.ino && hit.size === info.size && hit.mtimeMs === info.mtimeMs) return hit;

    const grown = hit?.ino === info.ino && info.size > hit.size ? hit : null;
    const reader = grown?.reader ?? createSessionReader(folder);
    const from = grown?.offset ?? 0;
    const handle = await open(file, "r");
    let bytes: Buffer;
    try {
      const buffer = Buffer.alloc(info.size - from);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, from);
      bytes = buffer.subarray(0, bytesRead);
    } finally { await handle.close(); }
    // A line Claude Code is still writing waits for the next look.
    const complete = bytes.lastIndexOf(NEWLINE) + 1;
    reader.feed(bytes.toString("utf8", 0, complete));
    const next: Cached = { ino: info.ino, size: info.size, mtimeMs: info.mtimeMs, offset: from + complete, reader, parsed: reader.read() };
    cache.set(file, next);
    return next;
  };
  return async (file) => {
    const before = latest.get(file);
    const mine = before === undefined ? look(file) : before.then(() => look(file), () => look(file));
    latest.set(file, mine);
    try { return await mine; } finally { if (latest.get(file) === mine) latest.delete(file); }
  };
}

export function createSessionStore(options: SessionStoreOptions): SessionStore {
  const dir = join(options.configFolder, "projects", encodeProjectFolder(options.folder));
  const label = options.label ?? null;
  const backupEveryMs = options.backupEveryMs ?? 30_000;
  const readTranscript = createFileReader(options.folder);
  const readSubagent = createFileReader(options.folder);
  /** The version of each transcript that is in the backup, and when it was copied. A failed copy has no version. */
  const copied = new Map<SessionId, { readonly version: string | null; readonly at: number }>();
  /** The version of each subagent file that is in the backup, by path. */
  const copiedFiles = new Map<string, string>();
  /** When a session's subagents were last looked at, for which transcript, and why to look again. */
  const subagentsAt = new Map<SessionId, { readonly version: string; readonly at: number; readonly growing: boolean; readonly failed: boolean; /** The newest write of one of them. */ readonly wroteAt: number }>();
  let behind = { waiting: 0, failed: 0 };
  let stamps: ReadonlyMap<SessionId, string> = new Map();
  const backup = options.dataFolder === null ? null : openBackup({
    dataFolder: options.dataFolder,
    folder: options.folder,
    describe: (bytes) => describeTranscript(parseSession(bytes.toString("utf8"), options.folder), new Date(0).toISOString()),
  });

  const versionOf = (file: Pick<Cached, "ino" | "size" | "mtimeMs">): string => `${String(file.ino)}:${String(file.size)}:${String(file.mtimeMs)}`;

  /** Copies now, or later while the session is still growing. A failing backup must never hide a session: report it and go on. */
  const backUp = async (id: SessionId, file: string, loaded: Cached, growing: boolean): Promise<void> => {
    if (backup === null || loaded.parsed.messages.length === 0) return;
    const last = copied.get(id);
    const version = versionOf(loaded);
    if (last?.version === version || ((growing || last?.version === null) && last !== undefined && Date.now() - last.at < backupEveryMs)) return;
    copied.set(id, { version, at: Date.now() });
    try { backup.save(id, await readFile(file)); } catch (error) {
      copied.set(id, { version: null, at: Date.now() }); // Tried again later, not at every look.
      console.error(`nook: could not back up ${id}:`, error);
    }
  };

  /** Subagents can work while the session itself writes nothing, so a running session is looked at again and again. */
  const backUpSubagents = async (id: SessionId, loaded: Cached, growing: boolean): Promise<void> => {
    if (backup === null || loaded.parsed.messages.length === 0) return;
    const last = subagentsAt.get(id);
    const version = versionOf(loaded);
    if (last !== undefined) {
      // A subagent can go on after its session ended, for example after /clear.
      const busy = growing || last.failed || within(SUBAGENT_QUIET_MS, last.wroteAt, Date.now());
      const again = busy ? Date.now() - last.at >= backupEveryMs : last.version !== version || Date.now() - last.at >= SUBAGENT_QUIET_MS;
      if (!again && !(last.growing && !growing)) return;
    }
    const folder = join(dir, id, "subagents");
    let names: string[] = [];
    let failed = false;
    let wroteAt = 0;
    try {
      if (!(await lstat(folder)).isDirectory()) throw new Error("not a folder");
      names = await readdir(folder);
    } catch (error) {
      // Most sessions have no such folder. One that cannot be listed is not "nothing to copy".
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
        failed = true;
        if (last?.failed !== true) console.error(`nook: could not list the subagents of ${id}:`, error);
      }
    }
    for (const name of names.filter(isSubagentFile)) {
      const file = join(folder, name);
      try {
        const info = await lstat(file);
        if (!info.isFile()) continue; // A link could bring any file into the backup.
        wroteAt = Math.max(wroteAt, info.mtimeMs);
        const now = versionOf(info);
        if (copiedFiles.get(file) === now) continue;
        backup.saveSubagentFile(id, name, await readFile(file));
        copiedFiles.set(file, now);
      } catch (error) {
        failed = true;
        if (last?.failed !== true) console.error(`nook: could not back up a subagent of ${id}:`, error);
      }
    }
    subagentsAt.set(id, { version, at: Date.now(), growing, failed, wroteAt });
  };

  /** Transcripts nook could not read: reported once, not at every look. */
  const unreadable = new Set<string>();

  /** Folders like `a-b` and `a/b` share one project folder: a session started in the other one is not ours. */
  const isOurs = (loaded: Cached): boolean => {
    const start = loaded.parsed.facts.cwd;
    return start === null || start === options.folder || encodeProjectFolder(start) !== encodeProjectFolder(options.folder);
  };

  const load = async (id: SessionId, growing: boolean): Promise<Cached | null> => {
    const file = join(dir, `${id}.jsonl`);
    let loaded: Cached | null;
    try { loaded = await readTranscript(file); } catch (error) {
      if (!unreadable.has(file)) console.error(`nook: could not read ${id}:`, error);
      unreadable.add(file);
      return null;
    }
    if (loaded === null || !isOurs(loaded)) return null;
    await backUp(id, file, loaded, growing);
    await backUpSubagents(id, loaded, growing);
    return loaded;
  };

  /** A session Claude Code deleted, as nook's backup has it. */
  const archived = (id: SessionId): { readonly parsed: ParsedSession; readonly bytes: number } | null => {
    const bytes = backup?.read(id) ?? null;
    return bytes === null ? null : { parsed: parseSession(bytes.toString("utf8"), options.folder), bytes: bytes.length };
  };

  /** The transcript and its subagents: Claude Code deletes them together. */
  const copyOf = (id: SessionId, loaded: Cached): Kept["copy"] => {
    if (backup === null) return "off";
    const version = copied.get(id)?.version;
    const looked = subagentsAt.get(id);
    if (version === null || looked?.failed === true) return "failed";
    // What a subagent wrote since the last look is not copied yet.
    return version !== versionOf(loaded) || (looked !== undefined && within(backupEveryMs, looked.wroteAt, looked.at)) ? "behind" : "current";
  };
  const keptOf = (id: SessionId, loaded: Cached, days: number | undefined): Kept =>
    ({ transcriptUntil: days === undefined ? null : keptUntil(loaded.mtimeMs, days), copy: copyOf(id, loaded) });

  const summarize = (id: SessionId, loaded: Cached, process: SessionProcess | undefined): SessionSummary => ({
    id,
    title: titleOf(loaded.parsed),
    state: process === undefined ? "ended" : "running",
    endedWithError: process === undefined && loaded.parsed.endedWithError,
    updatedAt: loaded.parsed.updatedAt ?? new Date(loaded.mtimeMs).toISOString(),
    folder: label,
    headless: loaded.parsed.facts.headless === true,
    status: process?.status ?? null,
    doing: process?.status === "busy" ? doingOf(loaded.parsed.messages) : null,
  });

  const detail = (summary: SessionSummary, parsed: ParsedSession, bytes: number, process: SessionProcess | null, kept: Kept): SessionDetail => {
    const { facts } = parsed;
    return {
      summary, messages: parsed.messages, process, kept,
      facts: {
        startedAt: facts.startedAt, bytes, models: [...facts.models], tokens: facts.tokens, contextTokens: facts.contextTokens,
        compactions: facts.compactions, toolCalls: facts.toolCalls, blockedCalls: facts.blockedCalls, claudeVersion: facts.claudeVersion,
      },
      resumeCommand: `cd ${shellPath(options.displayPath)} && claude --resume ${summary.id}`,
      restoreCommand: summary.state === "archived" ? `nook restore ${summary.id}` : null,
    };
  };

  /** Every transcript with a conversation: files without one (a cancelled start) are not sessions. */
  const loadAll = async (growing: (id: SessionId) => boolean): Promise<readonly { readonly id: SessionId; readonly loaded: Cached }[]> => {
    let names: string[];
    try { names = await readdir(dir); } catch { names = []; }
    const all: { id: SessionId; loaded: Cached }[] = [];
    for (const name of names) {
      const id = name.endsWith(".jsonl") ? name.slice(0, -".jsonl".length) : "";
      if (!isSessionId(id)) continue;
      const loaded = await load(id, growing(id));
      if (loaded !== null && loaded.parsed.messages.length > 0) all.push({ id, loaded });
    }
    if (backup !== null) {
      behind = { waiting: 0, failed: 0 };
      for (const { id, loaded } of all) {
        const copy = copyOf(id, loaded);
        if (copy === "failed") behind.failed++;
        else if (copy === "behind") behind.waiting++;
      }
    }
    return all;
  };

  return {
    projectFolder: dir,
    backup,
    stamps: () => stamps,
    behind: () => behind,
    async close() {
      if (backup === null) return;
      for (const [id, { version }] of copied) if (version === null) copied.delete(id); // One last try.
      subagentsAt.clear(); // Any of them can have gone on.
      await loadAll(() => false); // What a running session wrote since its last copy.
      backup.close();
    },
    async list() {
      const running = await options.registry.read();
      const next = new Map<SessionId, string>();
      const sessions: SessionSummary[] = [];
      for (const { id, loaded } of await loadAll((id) => running.has(id))) {
        sessions.push(summarize(id, loaded, running.get(id)));
        next.set(id, `${versionOf(loaded)} ${JSON.stringify(running.get(id) ?? null)}`);
      }
      // Archived: in the backup, but Claude Code's transcript is gone.
      for (const kept of backup?.list() ?? []) {
        if (next.has(kept.id)) continue;
        const still = await load(kept.id, false);
        if (still !== null && still.size > 0) continue;
        sessions.push({ id: kept.id, title: kept.title, state: "archived", endedWithError: false, updatedAt: kept.updatedAt, folder: label, headless: kept.headless, status: null, doing: null });
        next.set(kept.id, ARCHIVED);
      }
      stamps = next;
      return sessions.sort(newestFirst);
    },
    async read(id) {
      const process = (await options.registry.read()).get(id);
      const loaded = await load(id, process !== undefined);
      // A transcript cut to nothing is as good as gone.
      const kept = loaded === null || loaded.size === 0 ? archived(id) : null;
      if (loaded !== null && kept === null) {
        return detail(summarize(id, loaded, process), loaded.parsed, loaded.size, process ?? null, keptOf(id, loaded, await options.cleanupDays?.()));
      }
      if (kept === null) return null;
      const described = describeTranscript(kept.parsed, new Date(0).toISOString());
      return detail(
        { id, title: described.title, state: "archived", endedWithError: false, updatedAt: described.updatedAt, folder: label, headless: described.headless, status: null, doing: null },
        kept.parsed, kept.bytes, null, { transcriptUntil: null, copy: "only" },
      );
    },
    async records() {
      const running = await options.registry.read();
      const days = await options.cleanupDays?.();
      const all: SessionRecord[] = [];
      for (const { id, loaded } of await loadAll((id) => running.has(id))) {
        const folder = join(dir, id, "subagents");
        let names: string[];
        try { names = await readdir(folder); } catch { names = []; }
        const subagents: Facts[] = [];
        for (const name of names.filter((n) => n.endsWith(".jsonl"))) {
          const sub = await readSubagent(join(folder, name)).catch(() => null); // The backup reports what it cannot read.
          if (sub !== null) subagents.push(sub.parsed.facts);
        }
        all.push({ summary: summarize(id, loaded, running.get(id)), facts: loaded.parsed.facts, subagents, kept: keptOf(id, loaded, days) });
      }
      return all.sort((a, b) => newestFirst(a.summary, b.summary));
    },
  };
}
