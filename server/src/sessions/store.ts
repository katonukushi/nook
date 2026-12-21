/**
 * The sessions of one workspace (#5): Claude Code's session files for exactly
 * this folder, and nothing from other folders.
 *
 * Claude Code keeps them in `<config>/projects/<encoded folder>/<session id>.jsonl`;
 * see docs/session-format.md. Files are parsed once and cached by size and mtime.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isSessionId, type SessionDetail, type SessionId, type SessionSummary } from "@nook/contract";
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
}

interface Cached { readonly size: number; readonly mtimeMs: number; readonly parsed: ParsedSession }

export function createSessionStore(options: { readonly folder: string; readonly displayPath: string; readonly configFolder: string }): SessionStore {
  const dir = join(options.configFolder, "projects", encodeProjectFolder(options.folder));
  const cache = new Map<SessionId, Cached>();

  const load = async (id: SessionId): Promise<{ parsed: ParsedSession; mtime: Date } | null> => {
    const file = join(dir, `${id}.jsonl`);
    let info;
    try { info = await stat(file); } catch { return null; }
    if (!info.isFile()) return null;
    const hit = cache.get(id);
    if (hit?.size === info.size && hit.mtimeMs === info.mtimeMs) return { parsed: hit.parsed, mtime: info.mtime };
    const parsed = parseSession(await readFile(file, "utf8"), options.folder);
    cache.set(id, { size: info.size, mtimeMs: info.mtimeMs, parsed });
    return { parsed, mtime: info.mtime };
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
    async list() {
      let names: string[];
      try { names = await readdir(dir); } catch { return []; }
      const sessions: SessionSummary[] = [];
      for (const name of names) {
        const id = name.endsWith(".jsonl") ? name.slice(0, -".jsonl".length) : "";
        if (!isSessionId(id)) continue;
        const loaded = await load(id);
        // Files with no visible message (only settings or a cancelled start) are not chats.
        if (loaded === null || loaded.parsed.messages.length === 0) continue;
        sessions.push(summary(id, loaded.parsed, loaded.mtime));
      }
      return sessions.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    },
    async read(id) {
      const loaded = await load(id);
      if (loaded === null) return null;
      return {
        summary: summary(id, loaded.parsed, loaded.mtime),
        messages: loaded.parsed.messages,
        run: { kind: "idle" },
        resumeCommand: resumeCommand(id),
      };
    },
  };
}
