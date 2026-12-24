/**
 * nook's session backup and its index (#11, docs/backup.md).
 *
 * Three layers, one direction:
 *   Claude Code's transcripts  ──copy──▶  backup files  ──derive──▶  SQLite index
 * Claude Code is the source of truth while a transcript exists; the backup is only read
 * once it is gone (the session is then archived); the index can always be rebuilt from
 * the backup files. nook writes only into its own data folder, never into Claude Code's.
 *
 * Transcripts are append-only, so a backup normally grows by the bytes added since the
 * last copy. The index remembers how many bytes are backed up and their SHA-256, which
 * proves the new transcript still starts with them. If it does not (the history was
 * changed), the old copy is kept next to the new one instead of being overwritten.
 *
 * Everything that writes runs synchronously inside one `BEGIN IMMEDIATE` transaction,
 * so two nook servers on the same data folder never append the same bytes twice.
 */
import { createHash } from "node:crypto";
import {
  chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync, writeSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { isSessionId, type SearchHit, type SessionId } from "@nook/contract";
import { isRecord, parseJson, text } from "../json.ts";

/** What the index keeps about one transcript, read from its bytes by the session parser. */
export interface Described {
  readonly title: string;
  /** ISO time of the newest entry. */
  readonly updatedAt: string;
  /** Only ever run by `claude -p` or the Agent SDK. */
  readonly headless: boolean;
  /** Searchable text: prompts, replies, file paths and commands. */
  readonly texts: readonly string[];
}

export interface BackedUp {
  readonly id: SessionId;
  readonly title: string;
  readonly updatedAt: string;
  readonly headless: boolean;
  readonly bytes: number;
  /** When nook last saw Claude Code's transcript; null when the row was rebuilt from the backup alone. */
  readonly sourceSeenAt: string | null;
}

/**
 * - `new`: first copy of this session.
 * - `appended`: the transcript grew; only the new bytes were copied.
 * - `unchanged`: nothing new.
 * - `behind`: this snapshot is older than the backup (another nook already copied more); nothing written.
 * - `replaced`: the transcript no longer starts with the backed-up bytes; the old copy was kept aside.
 */
export type SaveOutcome = "new" | "appended" | "unchanged" | "behind" | "replaced";

export interface Backup {
  /** This workspace's backup folder. */
  readonly folder: string;
  /** Copies what is new in a transcript nook just read. Only complete lines are copied. */
  save(id: SessionId, bytes: Uint8Array): SaveOutcome;
  /** Copies a file from the session's `subagents/` folder. Transcripts follow the rules of `save`; they are not indexed. */
  saveSubagentFile(id: SessionId, name: string, bytes: Uint8Array): void;
  /** Every backed-up session of this workspace, newest first. */
  list(): readonly BackedUp[];
  /** The backed-up transcript, or null. */
  read(id: SessionId): Buffer | null;
  /** This workspace's id in the index. */
  readonly workspaceId: number;
  /** Full-text search, best match first. Takes several workspaces at once: asking for each one costs as much as asking for all. */
  search(query: string, workspaceIds?: ReadonlySet<number>): readonly SearchHit[];
  close(): void;
}

export interface BackupOptions {
  /** nook's data folder (`nookDataFolder()`), shared by every workspace. */
  readonly dataFolder: string;
  /** Absolute, resolved path of the workspace folder. */
  readonly folder: string;
  /** Reads title, time and search text from a transcript's bytes. */
  readonly describe: (bytes: Buffer) => Described;
  /** The clock, for tests. */
  readonly now?: () => Date;
}

/**
 * Where nook keeps its own data: `NOOK_DATA_DIR`, else `$XDG_DATA_HOME/nook`, else
 * `~/Library/Application Support/nook` on macOS and `~/.local/share/nook` elsewhere.
 */
export function nookDataFolder(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  const configured = env["NOOK_DATA_DIR"];
  if (configured !== undefined && configured !== "") return configured;
  const xdg = env["XDG_DATA_HOME"];
  if (xdg !== undefined && xdg !== "") return join(xdg, "nook");
  return platform === "darwin" ? join(home, "Library", "Application Support", "nook") : join(home, ".local", "share", "nook");
}

/** Every folder that has a backup, from the markers next to the copies. */
export function backedUpFolders(dataFolder: string): readonly string[] {
  const root = join(dataFolder, "backup");
  const found: string[] = [];
  for (const name of existsSync(root) ? readdirSync(root) : []) {
    const marker = join(root, name, "workspace.json");
    const parsed = existsSync(marker) ? parseJson(readFileSync(marker, "utf8")) : undefined;
    const path = isRecord(parsed) ? text(parsed, "path") : undefined;
    if (path !== undefined) found.push(path);
  }
  return found;
}

export const INDEX_FILE = "index.sqlite";
const SCHEMA_VERSION = 2;

/**
 * No status column on purpose: running, ended and archived are worked out on every request
 * (live process, transcript, backup). No transcripts either: they live as files, so
 * `nook restore` can copy them back byte for byte.
 */
const SCHEMA = `
  CREATE TABLE workspace (
    id     INTEGER PRIMARY KEY,
    path   TEXT NOT NULL UNIQUE,   -- realpath of the workspace folder
    folder TEXT NOT NULL UNIQUE    -- its folder under backup/
  );
  CREATE TABLE session (
    workspace_id   INTEGER NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    session_id     TEXT    NOT NULL,   -- Claude Code's UUID
    title          TEXT    NOT NULL,
    updated_at     TEXT    NOT NULL,
    headless       INTEGER NOT NULL,   -- 1: only ever run by claude -p or the Agent SDK
    backup_bytes   INTEGER NOT NULL,   -- this many bytes of the transcript are backed up
    backup_sha256  TEXT    NOT NULL,   -- the hash of exactly those bytes
    source_seen_at TEXT,               -- when nook last saw the transcript; NULL after a rebuild
    PRIMARY KEY (workspace_id, session_id)
  ) WITHOUT ROWID;
  CREATE VIRTUAL TABLE message_text USING fts5(workspace_id UNINDEXED, session_id UNINDEXED, text);
`;

type Row = Readonly<Record<string, SQLOutputValue>>;

function textOf(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new TypeError(`index: ${key} is not text`);
  return value;
}
function textOrNull(row: Row, key: string): string | null {
  const value = row[key];
  if (value === null) return null;
  if (typeof value !== "string") throw new TypeError(`index: ${key} is not text`);
  return value;
}
function intOf(row: Row, key: string): number {
  const value = row[key];
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value === "bigint") return Number(value);
  throw new TypeError(`index: ${key} is not an integer`);
}
function idOf(row: Row, key: string): SessionId {
  const value = textOf(row, key);
  if (!isSessionId(value)) throw new TypeError(`index: ${key} is not a session id`);
  return value;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The transcript up to its last newline: a line Claude Code is still writing waits for the next copy. */
export function completeLines(bytes: Uint8Array): Uint8Array {
  return bytes.subarray(0, bytes.lastIndexOf(0x0a) + 1);
}

/** `traveling-3fa9c1d2e4b5`: readable, and unique per real path. */
function workspaceFolderName(path: string): string {
  const name = (basename(path) || "root").replace(/[^A-Za-z0-9]/g, "-").slice(0, 40);
  return `${name}-${sha256(Buffer.from(path, "utf8")).slice(0, 12)}`;
}

function stamp(now: Date): string {
  return now.toISOString().replace(/[:.]/g, "-");
}

function writeDurably(file: string, bytes: Uint8Array): void {
  const partial = `${file}.partial`;
  writeFileSync(partial, bytes, { mode: 0o600 });
  const fd = openSync(partial, "r+");
  try { fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(partial, file);
}

function appendDurably(file: string, bytes: Uint8Array): void {
  const fd = openSync(file, "a", 0o600);
  try {
    let written = 0;
    while (written < bytes.length) written += writeSync(fd, bytes, written);
    fsyncSync(fd);
  } finally { closeSync(fd); }
}

/** What `subagents/` holds for each subagent: its transcript and a small file about it. */
export function isSubagentFile(name: string): boolean {
  return /^agent-.+(?:\.jsonl|\.meta\.json)$/.test(name);
}

/** Snippets are two short lines: a long path or word must not push the match out of sight, nor be sent whole. */
const [BEFORE, MATCH, AFTER] = [24, 60, 120];
const charsOf = (text: string): readonly string[] => Array.from(new Intl.Segmenter().segment(text), (part) => part.segment);
function endOf(text: string): string {
  const chars = charsOf(text.slice(-1000)); // Splitting a word of a megabyte takes long.
  return text.length <= 1000 && chars.length <= BEFORE + 1 ? text : `…${chars.slice(-BEFORE).join("")}`;
}
function startOf(text: string, length = AFTER): string {
  const chars = charsOf(text.slice(0, 1000));
  return text.length <= 1000 && chars.length <= length + 1 ? text : `${chars.slice(0, length).join("")}…`;
}

/** SQLite marks each match with \u0002 and \u0003, which no conversation contains. */
function snippetParts(marked: string): SearchHit["snippet"] {
  return marked.split("\u0002").flatMap((piece, i) => {
    const [match = "", ...after] = i === 0 ? ["", endOf(piece)] : piece.split("\u0003");
    return [{ text: startOf(match, MATCH), hit: true }, { text: i === 0 ? after.join("") : startOf(after.join("")), hit: false }].filter((part) => part.text !== "");
  });
}

function openIndex(file: string): DatabaseSync {
  // SQLite gives its -wal and -shm files the mode of the main file.
  closeSync(openSync(file, "a", 0o600));
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
    const version = intOf(db.prepare("PRAGMA user_version").get() ?? {}, "user_version");
    if (version !== SCHEMA_VERSION) {
      // The index is derived: an unknown version is dropped and rebuilt from the backup files.
      db.exec("BEGIN IMMEDIATE");
      db.exec("DROP TABLE IF EXISTS message_text; DROP TABLE IF EXISTS session; DROP TABLE IF EXISTS workspace;");
      db.exec(SCHEMA);
      db.exec(`PRAGMA user_version = ${String(SCHEMA_VERSION)}`);
      db.exec("COMMIT");
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function openBackup(options: BackupOptions): Backup {
  const now = options.now ?? ((): Date => new Date());
  mkdirSync(join(options.dataFolder, "backup"), { recursive: true, mode: 0o700 });

  const indexFile = join(options.dataFolder, INDEX_FILE);
  let db: DatabaseSync;
  try {
    db = openIndex(indexFile);
  } catch (error) {
    // A broken index loses nothing: set it aside and rebuild it from the backup files.
    console.error(`nook: the index could not be opened (${error instanceof Error ? error.message : String(error)}); rebuilding it`);
    const aside = `${indexFile}.broken-${stamp(now())}`;
    for (const suffix of ["", "-wal", "-shm"]) if (existsSync(indexFile + suffix)) renameSync(indexFile + suffix, aside + suffix);
    db = openIndex(indexFile);
  }

  const inTransaction = <T>(work: () => T): T => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };

  const folderName = workspaceFolderName(options.folder);
  const folder = join(options.dataFolder, "backup", folderName);
  const workspaceId = inTransaction(() => {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    // Lets a rebuilt index find which workspace this folder belongs to.
    const marker = join(folder, "workspace.json");
    if (!existsSync(marker)) writeDurably(marker, Buffer.from(`${JSON.stringify({ path: options.folder })}\n`, "utf8"));
    db.prepare("INSERT INTO workspace (path, folder) VALUES (?, ?) ON CONFLICT(path) DO NOTHING").run(options.folder, folderName);
    return intOf(db.prepare("SELECT id FROM workspace WHERE path = ?").get(options.folder) ?? {}, "id");
  });

  const fileOf = (id: SessionId): string => join(folder, `${id}.jsonl`);

  const sessionRow = db.prepare("SELECT backup_bytes, backup_sha256 FROM session WHERE workspace_id = ? AND session_id = ?");
  const upsert = db.prepare(`
    INSERT INTO session (workspace_id, session_id, title, updated_at, headless, backup_bytes, backup_sha256, source_seen_at)
    VALUES (:workspace, :id, :title, :updatedAt, :headless, :bytes, :sha, :seen)
    ON CONFLICT (workspace_id, session_id) DO UPDATE SET
      title = excluded.title, updated_at = excluded.updated_at, headless = excluded.headless, backup_bytes = excluded.backup_bytes,
      backup_sha256 = excluded.backup_sha256, source_seen_at = coalesce(excluded.source_seen_at, session.source_seen_at)`);
  const touch = db.prepare("UPDATE session SET source_seen_at = ? WHERE workspace_id = ? AND session_id = ?");
  const dropText = db.prepare("DELETE FROM message_text WHERE workspace_id = ? AND session_id = ?");
  const addText = db.prepare("INSERT INTO message_text (workspace_id, session_id, text) VALUES (?, ?, ?)");
  const findText = db.prepare("SELECT rowid, workspace_id, session_id FROM message_text WHERE message_text MATCH ? ORDER BY rank");
  // `+rowid` keeps FTS5 from running the whole search again for every row.
  const findSnippets = db.prepare("SELECT rowid, snippet(message_text, 2, char(2), char(3), '…', 12) AS snippet FROM message_text WHERE message_text MATCH ? AND +rowid IN (SELECT value FROM json_each(?))");
  const dropSession = db.prepare("DELETE FROM session WHERE workspace_id = ? AND session_id = ?");

  /** Writes the row and the search text for a backup file that now holds `bytes`. */
  const index = (id: SessionId, bytes: Buffer, seen: string | null): void => {
    const described = options.describe(bytes);
    upsert.run({
      workspace: workspaceId, id, title: described.title, updatedAt: described.updatedAt, headless: described.headless ? 1 : 0,
      bytes: bytes.length, sha: sha256(bytes), seen,
    });
    dropText.run(workspaceId, id);
    for (const part of described.texts) if (part.trim() !== "") addText.run(workspaceId, id, part);
  };

  /** Moves a backup whose history no longer matches the transcript out of the way, under a name that is not a session. */
  const keepAside = (file: string, id: SessionId): void => {
    let aside = join(folder, `${id}.${stamp(now())}.jsonl`);
    for (let n = 1; existsSync(aside); n++) aside = join(folder, `${id}.${stamp(now())}-${String(n)}.jsonl`);
    renameSync(file, aside);
  };

  /**
   * Makes the index match the backup files of this workspace: after a crash between writing a file
   * and committing its row, after an index rebuild, or after someone removed a file by hand.
   */
  const reconcile = (): void => {
    inTransaction(() => {
      const rows = db.prepare("SELECT session_id, backup_bytes FROM session WHERE workspace_id = ?").all(workspaceId);
      const known = new Set<string>();
      for (const row of rows) {
        const id = idOf(row, "session_id");
        known.add(id);
        const file = fileOf(id);
        if (!existsSync(file)) {
          dropSession.run(workspaceId, id);
          dropText.run(workspaceId, id);
        } else if (statSync(file).size !== intOf(row, "backup_bytes")) {
          index(id, readFileSync(file), null);
        }
      }
      for (const name of readdirSync(folder)) {
        const id = name.endsWith(".jsonl") ? name.slice(0, -".jsonl".length) : "";
        if (isSessionId(id) && !known.has(id)) index(id, readFileSync(join(folder, name)), null);
      }
    });
  };
  reconcile();

  return {
    folder,
    save(id, bytes) {
      const snapshot = Buffer.from(completeLines(bytes));
      if (snapshot.length === 0) return "unchanged";
      const seen = now().toISOString();
      return inTransaction((): SaveOutcome => {
        const file = fileOf(id);
        const row = sessionRow.get(workspaceId, id);
        if (row === undefined) {
          // A file without a row is a crash leftover; the history check below still applies to it.
          if (!existsSync(file)) {
            writeDurably(file, snapshot);
            index(id, snapshot, seen);
            return "new";
          }
          index(id, readFileSync(file), null);
        } else if (!existsSync(file)) {
          // Deleted by hand while nook runs.
          writeDurably(file, snapshot);
          index(id, snapshot, seen);
          return "new";
        } else if (statSync(file).size !== intOf(row, "backup_bytes")) {
          // An earlier copy stopped between the file and its row (full disk): the file says what is there.
          index(id, readFileSync(file), null);
        }
        const backed = sessionRow.get(workspaceId, id) ?? {};
        const backedBytes = intOf(backed, "backup_bytes");
        const backedSha = textOf(backed, "backup_sha256");

        if (snapshot.length < backedBytes) {
          if (readFileSync(file).subarray(0, snapshot.length).equals(snapshot)) {
            touch.run(seen, workspaceId, id);
            return "behind";
          }
        } else if (sha256(snapshot.subarray(0, backedBytes)) === backedSha) {
          if (snapshot.length === backedBytes) {
            touch.run(seen, workspaceId, id);
            return "unchanged";
          }
          appendDurably(file, snapshot.subarray(backedBytes));
          index(id, snapshot, seen);
          return "appended";
        }
        keepAside(file, id);
        writeDurably(file, snapshot);
        index(id, snapshot, seen);
        return "replaced";
      });
    },
    saveSubagentFile(id, name, bytes) {
      const snapshot = Buffer.from(name.endsWith(".jsonl") ? completeLines(bytes) : bytes);
      if (snapshot.length === 0) return;
      const target = join(folder, id, "subagents");
      const file = join(target, name);
      // The transaction only makes two nooks take turns: these files have no row.
      inTransaction(() => {
        mkdirSync(target, { recursive: true, mode: 0o700 });
        if (existsSync(file)) {
          const kept = readFileSync(file);
          if (kept.equals(snapshot)) return;
          if (name.endsWith(".jsonl")) {
            if (kept.subarray(0, snapshot.length).equals(snapshot)) return; // Another nook already copied more.
            if (snapshot.subarray(0, kept.length).equals(kept)) {
              appendDurably(file, snapshot.subarray(kept.length));
              return;
            }
            renameSync(file, `${file}.${stamp(now())}.old`);
          }
        }
        writeDurably(file, snapshot);
      });
    },
    list() {
      return db.prepare(`
        SELECT session_id, title, updated_at, headless, backup_bytes, source_seen_at FROM session
        WHERE workspace_id = ? ORDER BY updated_at DESC`).all(workspaceId).map((row) => ({
        id: idOf(row, "session_id"),
        title: textOf(row, "title"),
        updatedAt: textOf(row, "updated_at"),
        headless: intOf(row, "headless") === 1,
        bytes: intOf(row, "backup_bytes"),
        sourceSeenAt: textOrNull(row, "source_seen_at"),
      }));
    },
    read(id) {
      const file = fileOf(id);
      return existsSync(file) ? readFileSync(file) : null;
    },
    workspaceId,
    search(query, workspaceIds = new Set([workspaceId])) {
      // Every word must match, the last one may be unfinished. Only letters and digits, quoted: no FTS5 syntax gets in.
      const words = (query.normalize("NFC").match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).slice(0, 20).map((w, i, all) => `"${w}"${i === all.length - 1 ? "*" : ""}`);
      if (words.length === 0) return [];
      const match = words.join(" ");
      // The best message of each session first; then the words around the match, only for those.
      // One read transaction, so another nook cannot index in between.
      db.exec("BEGIN");
      try {
        const best = new Map<SessionId, number>();
        for (const row of findText.iterate(match)) {
          if (!workspaceIds.has(intOf(row, "workspace_id"))) continue;
          const id = idOf(row, "session_id");
          if (!best.has(id)) best.set(id, intOf(row, "rowid"));
        }
        const snippets = new Map(findSnippets.all(match, JSON.stringify([...best.values()])).map((row) => [intOf(row, "rowid"), textOf(row, "snippet")]));
        return [...best].map(([id, rowid]) => ({ id, snippet: snippetParts(snippets.get(rowid) ?? "") }));
      } finally { db.exec("COMMIT"); }
    },
    close() {
      if (db.isOpen) db.close();
    },
  };
}
