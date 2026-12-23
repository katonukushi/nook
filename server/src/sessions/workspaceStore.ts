/**
 * All sessions of a workspace: those started in the folder itself and those started in a
 * subfolder (#46), which Claude Code keeps in a project folder of their own.
 *
 * The encoded folder names are lossy (`a-b` and `a/b` look the same), so a name only hints at a
 * subfolder; the `cwd` inside a transcript proves it. A subfolder that is a git repository of its
 * own is another project and stays out.
 */
import { open, readdir, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { SessionDetail, SessionId, SessionSummary } from "@nook/contract";
import { backedUpFolders } from "../backup/backup.ts";
import { parseJson } from "../json.ts";
import type { Registry } from "./registry.ts";
import { createSessionStore, encodeProjectFolder, newestFirst, type SessionRecord, type SessionStore } from "./store.ts";

export interface WorkspaceStore {
  /** Newest first. */
  list(): Promise<readonly SessionSummary[]>;
  /** Null when this workspace has no session with that id. */
  read(id: SessionId): Promise<SessionDetail | null>;
  /** The sessions started in the folder itself: a subfolder has a context of its own. */
  records(): Promise<readonly SessionRecord[]>;
  /** Those started in subfolders too, newest first. */
  allRecords(): Promise<readonly SessionRecord[]>;
  /** How many sessions of this workspace are in the backup. */
  backedUp(): number;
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

  const storeFor = (path: string): SessionStore => createSessionStore({
    folder: path, displayPath: options.display(path), label: path === folder ? null : relative(folder, path),
    configFolder, dataFolder, registry,
  });
  const own = storeFor(folder);
  const stores = new Map<string, SessionStore>([[folder, own]]);
  /** Project folders already looked at, with their time then: a new session changes it. */
  const looked = new Map<string, number>();

  const add = async (path: string): Promise<void> => {
    if (path.startsWith(inside) && !stores.has(path) && !await isOwnRepository(path, folder)) stores.set(path, storeFor(path));
  };

  const discover = async (): Promise<void> => {
    let names: string[];
    try { names = await readdir(projects); } catch { return; }
    for (const name of names.filter((n) => n.startsWith(encodedPrefix))) {
      const dir = join(projects, name);
      try {
        const { mtimeMs } = await stat(dir);
        if (looked.get(name) === mtimeMs) continue;
        looked.set(name, mtimeMs);
        for (const file of (await readdir(dir)).filter((f) => f.endsWith(".jsonl"))) {
          const start = await startFolder(join(dir, file));
          // A session that moved folders later says nothing about this one.
          if (start !== null && encodeProjectFolder(start) === name) await add(start);
        }
      } catch { /* The folder went away while nook looked. */ }
    }
  };

  let known: Promise<void> | null = null;
  const all = async (): Promise<readonly SessionStore[]> => {
    known ??= (async (): Promise<void> => {
      for (const path of dataFolder === null ? [] : backedUpFolders(dataFolder)) await add(path);
    })();
    await known;
    await discover();
    return [...stores.values()];
  };

  return {
    async list() {
      const lists: SessionSummary[] = [];
      for (const store of await all()) lists.push(...await store.list());
      return lists.sort(newestFirst);
    },
    async read(id) {
      for (const store of await all()) {
        const session = await store.read(id);
        if (session !== null) return session;
      }
      return null;
    },
    records: () => own.records(),
    async allRecords() {
      const lists: SessionRecord[] = [];
      for (const store of await all()) lists.push(...await store.records());
      return lists.sort((a, b) => newestFirst(a.summary, b.summary));
    },
    backedUp: () => [...stores.values()].reduce((total, store) => total + (store.backup?.list().length ?? 0), 0),
    stamps: () => new Map([...stores.values()].flatMap((store) => [...store.stamps()])),
    async close() { for (const store of stores.values()) await store.close(); },
  };
}
