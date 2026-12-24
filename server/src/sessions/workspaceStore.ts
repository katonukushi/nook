/**
 * All sessions of a workspace: those started in the folder itself and those started in a
 * subfolder (#46), which Claude Code keeps in a project folder of their own.
 *
 * The encoded folder names are lossy (`a-b` and `a/b` look the same), so a name only hints at a
 * subfolder; the `cwd` inside a transcript proves it, for every transcript (store.ts, `isOurs`). A subfolder that is a git repository of its
 * own is another project and stays out.
 */
import { open, readdir, stat } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import type { SearchHit, SessionDetail, SessionId, SessionSummary } from "@nook/contract";
import { backedUpFolders } from "../backup/backup.ts";
import { parseJson } from "../json.ts";
import type { Registry } from "./registry.ts";
import { ARCHIVED, createSessionStore, encodeProjectFolder, newestFirst, type SessionRecord, type SessionStore } from "./store.ts";

export interface WorkspaceStore {
  /** Newest first. */
  list(): Promise<readonly SessionSummary[]>;
  /** Null when this workspace has no session with that id. */
  read(id: SessionId): Promise<SessionDetail | null>;
  /** The sessions started in the folder itself: a subfolder has a context of its own. */
  records(): Promise<readonly SessionRecord[]>;
  /** Those started in subfolders too, newest first. */
  allRecords(): Promise<readonly SessionRecord[]>;
  /** How many sessions of this workspace have a copy, and how many copies were not up to date at the last look. */
  backedUp(): { readonly sessions: number; readonly waiting: number; readonly failed: number };
  search(query: string): Promise<readonly SearchHit[]>;
  /** Changes whenever `read(id)` would answer something else. Knows the sessions of the last `list()`. */
  stamps(): ReadonlyMap<SessionId, string>;
  close(): Promise<void>;
}

export interface WorkspaceStoreOptions {
  readonly folder: string;
  readonly display: (path: string) => string;
  readonly configFolder: string;
  readonly dataFolder: string | null;
  readonly registry: Registry;
  /** Claude Code's `cleanupPeriodDays` for a folder: a subfolder can have settings of its own. */
  readonly cleanupDays?: (folder: string) => Promise<number>;
}

/** The first `cwd` comes within the first lines, but a large system prompt can come before it. */
const HEAD_BYTES = 512 * 1024;

/** The folder a session was started in. */
async function startFolder(file: string): Promise<string | null> {
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    const found = /"cwd": ?("(?:[^"\\]|\\.)+")/.exec(buffer.toString("utf8", 0, bytesRead))?.[1];
    const cwd = found === undefined ? undefined : parseJson(found);
    return typeof cwd === "string" ? cwd : null;
  } finally { await handle.close(); }
}

/** Whether a repository of its own starts somewhere between the workspace and this subfolder. */
async function isOwnRepository(subfolder: string, workspace: string): Promise<boolean> {
  for (let at = subfolder; at !== workspace && at !== dirname(at); at = dirname(at)) {
    // In a worktree or submodule `.git` is a file: that still belongs to this workspace.
    try { if ((await stat(join(at, ".git"))).isDirectory()) return true; } catch { /* no .git here */ }
  }
  return false;
}

export function createWorkspaceStore(options: WorkspaceStoreOptions): WorkspaceStore {
  const { folder, configFolder, dataFolder, registry } = options;
  const projects = join(configFolder, "projects");
  const inside = folder.endsWith("/") ? folder : `${folder}/`;
  const encodedPrefix = encodeProjectFolder(inside);

  const { cleanupDays } = options;
  const storeFor = (path: string): SessionStore => createSessionStore({
    folder: path, displayPath: options.display(path), label: path === folder ? null : relative(folder, path),
    configFolder, dataFolder, registry, ...(cleanupDays === undefined ? {} : { cleanupDays: () => cleanupDays(path) }),
  });
  const own = storeFor(folder);
  const stores = new Map<string, SessionStore>([[folder, own]]);
  /** Project folders already listed, with their time then: a new file changes it. */
  const listed = new Map<string, number>();
  /** Transcripts whose start folder is not known yet, with their size at the last look. */
  const undecided = new Map<string, number>();
  const decided = new Set<string>();

  const add = async (path: string): Promise<void> => {
    if (path.startsWith(inside) && !stores.has(path) && !await isOwnRepository(path, folder)) stores.set(path, storeFor(path));
  };

  /** Reads the start folder of one transcript, once it says so. */
  const decide = async (name: string, file: string): Promise<void> => {
    try {
      const { size } = await stat(file);
      if (undecided.get(file) === size) return;
      undecided.set(file, size);
      const start = await startFolder(file);
      if (start === null) return;
      // A folder that does not encode to this name says nothing about where the session was started.
      if (encodeProjectFolder(start) === name) await add(start);
      decided.add(file);
      undecided.delete(file);
    } catch { /* Gone or not readable: the others still count. */ }
  };

  const discover = async (): Promise<void> => {
    let names: string[];
    try { names = await readdir(projects); } catch { return; }
    for (const name of names.filter((n) => n.startsWith(encodedPrefix))) {
      const dir = join(projects, name);
      try {
        const { mtimeMs } = await stat(dir);
        if (listed.get(name) === mtimeMs) continue;
        const files = (await readdir(dir)).filter((f) => f.endsWith(".jsonl")).map((f) => join(dir, f));
        for (const file of files) if (!decided.has(file)) await decide(name, file);
        listed.set(name, mtimeMs);
      } catch { /* The folder went away while nook looked. */ }
    }
    for (const file of [...undecided.keys()]) await decide(basename(dirname(file)), file);
  };

  let known: Promise<void> | null = null;
  let discovering: Promise<void> | null = null;
  const all = async (): Promise<readonly SessionStore[]> => {
    known ??= (async (): Promise<void> => {
      for (const path of dataFolder === null ? [] : backedUpFolders(dataFolder)) await add(path);
    })();
    await known;
    // Whoever asks during a look waits for that look, or would see half of it.
    discovering ??= discover().finally(() => { discovering = null; });
    await discovering;
    return [...stores.values()];
  };

  return {
    async list() {
      // A transcript can move to another project folder; the one Claude Code still has counts, not the copy.
      const sessions = new Map<SessionId, SessionSummary>();
      for (const store of await all()) {
        for (const session of await store.list()) {
          const known = sessions.get(session.id);
          if (known === undefined || known.state === "archived") sessions.set(session.id, session);
        }
      }
      return [...sessions.values()].sort(newestFirst);
    },
    async read(id) {
      let archived: SessionDetail | null = null;
      for (const store of await all()) {
        const session = await store.read(id);
        if (session !== null && session.summary.state !== "archived") return session;
        archived ??= session;
      }
      return archived;
    },
    records: () => own.records(),
    async allRecords() {
      // As in the list: a transcript that is in two project folders is one session.
      const records = new Map<SessionId, SessionRecord>();
      for (const store of await all()) {
        for (const record of await store.records()) if (!records.has(record.summary.id)) records.set(record.summary.id, record);
      }
      return [...records.values()].sort((a, b) => newestFirst(a.summary, b.summary));
    },
    backedUp() {
      const ids = new Set<SessionId>();
      let [waiting, failed] = [0, 0];
      for (const store of stores.values()) {
        for (const kept of store.backup?.list() ?? []) ids.add(kept.id);
        const behind = store.behind();
        waiting += behind.waiting;
        failed += behind.failed;
      }
      return { sessions: ids.size, waiting, failed };
    },
    async search(query) {
      // They all share one index.
      const backups = (await all()).flatMap((store) => store.backup ?? []);
      return backups[0]?.search(query, new Set(backups.map((backup) => backup.workspaceId))) ?? [];
    },
    stamps() {
      const stamps = new Map<SessionId, string>();
      for (const store of stores.values()) {
        for (const [id, stamp] of store.stamps()) if (stamp !== ARCHIVED || !stamps.has(id)) stamps.set(id, stamp);
      }
      return stamps;
    },
    async close() { for (const store of stores.values()) await store.close(); },
  };
}
