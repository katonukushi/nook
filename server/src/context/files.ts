/**
 * Which Markdown files Claude Code reads in a workspace, and which it skips (#47).
 * The rules are Claude Code's own (docs/context.md); `check` in report.ts compares
 * the result with what Claude Code recorded in the newest session.
 */
import type { Dirent } from "node:fs";
import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { FileScope, FileStatus } from "@nook/contract";
import { isRecord, parseJson, text } from "../json.ts";

export interface FoundFile {
  /** Absolute path. */
  readonly file: string;
  readonly scope: FileScope;
  readonly status: FileStatus;
  readonly note: string;
  readonly content: string;
  readonly chars: number;
  readonly lines: number;
  readonly memoryType: string | null;
  readonly changedAt: string | null;
  /** When this path appeared on disk (for a symlink: the link itself). */
  readonly createdAt: string | null;
}

export interface FoundFiles {
  readonly projectInstructions: string;
  readonly files: readonly FoundFile[];
}

const MAX_CONTENT = 64 * 1024;
const MAX_IMPORT_HOPS = 4;
/** MEMORY.md is read up to here at the start. */
const MEMORY_LINES = 200;
const MEMORY_BYTES = 25 * 1024;
/** Looking for CLAUDE.md in subfolders stops here, so `nook ~` does not walk the whole disk. */
const MAX_FOLDERS = 3000;
const MAX_DEPTH = 6;
const SKIPPED_FOLDERS = new Set(["node_modules", "dist", "build", "target", "vendor", "Library", "__pycache__", "venv"]);

export const DEFAULT_PROJECT_INSTRUCTIONS = "claude-md-or-agents-md";

async function read(file: string): Promise<{ content: string; changedAt: string; createdAt: string } | null> {
  try {
    const info = await stat(file);
    if (!info.isFile()) return null;
    return { content: await readFile(file, "utf8"), changedAt: info.mtime.toISOString(), createdAt: (await lstat(file)).birthtime.toISOString() };
  } catch {
    return null;
  }
}

/** Claude Code drops HTML comments before Claude sees the file. */
function withoutComments(content: string): string {
  return content.replace(/<!--[\s\S]*?-->/g, "");
}

function lineCount(content: string): number {
  return content === "" ? 0 : content.replace(/\n$/, "").split("\n").length;
}

/** A value from the YAML block at the top of a rule or a memory: enough for one key, not a YAML parser. */
export function frontmatter(content: string, key: string): string | null {
  const block = /^---\n([\s\S]*?)\n---/.exec(content)?.[1];
  if (block === undefined) return null;
  const lines = block.split("\n");
  const at = lines.findIndex((line) => new RegExp(`^\\s*${key}:`).test(line));
  if (at === -1) return null;
  const clean = (value: string): string => value.trim().replace(/^["'](.*)["']$/, "$1");
  const inline = clean((lines[at] ?? "").replace(/^\s*[\w-]+:/, ""));
  if (inline !== "") return inline;
  const items: string[] = [];
  for (const line of lines.slice(at + 1)) {
    const item = /^\s*-\s+(.+)$/.exec(line)?.[1];
    if (item === undefined) break;
    items.push(clean(item));
  }
  return items.length === 0 ? null : items.join(", ");
}

/** The files a text pulls in with `@path`; code spans and code blocks do not count. */
export function importsOf(content: string): readonly string[] {
  const prose = withoutComments(content).replace(/^(```|~~~)[\s\S]*?^\1/gm, "").replace(/`[^`\n]*`/g, "");
  return [...prose.matchAll(/(?:^|\s)@((?:\\ |[^\s\\])+)/g)].map((match) => (match[1] ?? "").replace(/\\ /g, " "));
}

/** The git repository's main folder: its subfolders and worktrees share memory and local settings. */
export async function repositoryRoot(folder: string): Promise<string> {
  for (let at = folder; ; at = dirname(at)) {
    try {
      const git = join(at, ".git");
      if ((await stat(git)).isDirectory()) return at;
      const target = /^gitdir: (.+)$/m.exec(await readFile(git, "utf8"))?.[1];
      const main = target === undefined ? null : /^(.*)\/\.git\/worktrees\/[^/]+$/.exec(resolve(at, target))?.[1];
      return main ?? at;
    } catch { /* no .git here */ }
    if (dirname(at) === at) return folder;
  }
}

async function projectInstructions(configFolder: string): Promise<string> {
  const settings = await read(join(configFolder, "settings.json"));
  const parsed = settings === null ? undefined : parseJson(settings.content);
  const plugins = isRecord(parsed) ? parsed["pluginConfigs"] : undefined;
  const plugin = isRecord(plugins) ? plugins["cc-plugin-agents-md@builtin"] ?? plugins["agents-md@builtin"] : undefined;
  const options = isRecord(plugin) ? plugin["options"] : undefined;
  return (isRecord(options) ? text(options, "instructionFiles") : undefined) ?? DEFAULT_PROJECT_INSTRUCTIONS;
}

async function markdownBelow(folder: string): Promise<readonly string[]> {
  let entries: Dirent[];
  try { entries = await readdir(folder, { withFileTypes: true }); } catch { return []; }
  const found: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) found.push(...await markdownBelow(path));
    else if (entry.name.endsWith(".md")) found.push(path);
  }
  return found;
}

export interface FindOptions {
  readonly folder: string;
  readonly configFolder: string;
  /** The folder with every project's transcripts and memory: `<config>/projects`. */
  readonly encode: (folder: string) => string;
  readonly platform?: NodeJS.Platform;
  readonly home?: string;
}

export async function findFiles(options: FindOptions): Promise<FoundFiles> {
  const { folder, configFolder } = options;
  const home = options.home ?? homedir();
  const setting = await projectInstructions(configFolder);
  const files: FoundFile[] = [];
  const seen = new Set<string>();

  /** Two paths to one file (a symlink) are one file, as they are for Claude Code. */
  const key = async (file: string): Promise<string> => { try { return await realpath(file); } catch { return file; } };

  const add = async (file: string, scope: FileScope, status: FileStatus, note: string): Promise<string | null> => {
    const id = await key(file);
    if (seen.has(id)) return null;
    const got = await read(file);
    if (got === null) return null;
    seen.add(id);
    files.push({
      file, scope, status, note,
      content: got.content.slice(0, MAX_CONTENT),
      chars: withoutComments(got.content).length,
      lines: lineCount(got.content),
      memoryType: scope === "memory" ? frontmatter(got.content, "type") : null,
      changedAt: got.changedAt,
      createdAt: got.createdAt,
    });
    return got.content;
  };

  const addWithImports = async (file: string, scope: FileScope, status: FileStatus, note: string, hops = 0): Promise<boolean> => {
    const content = await add(file, scope, status, note);
    if (content === null) return false;
    if (hops >= MAX_IMPORT_HOPS) return true;
    for (const target of importsOf(content)) {
      const path = target.startsWith("~/") ? join(home, target.slice(2)) : isAbsolute(target) ? target : resolve(dirname(file), target);
      await addWithImports(path, "import", status, `Imported by ${basename(file)}`, hops + 1);
    }
    return true;
  };

  const addRules = async (rules: string, owner: string, always: FileStatus = "start"): Promise<void> => {
    for (const file of await markdownBelow(rules)) {
      const paths = frontmatter((await read(file))?.content ?? "", "paths");
      if (paths === null) await addWithImports(file, "rule", always, owner);
      else await add(file, "rule", "later", `When Claude works on ${paths}`);
    }
  };

  // 1. For every project on this machine.
  const managed = (options.platform ?? process.platform) === "darwin"
    ? "/Library/Application Support/ClaudeCode/CLAUDE.md" : "/etc/claude-code/CLAUDE.md";
  if (!await addWithImports(managed, "managed", "start", "Managed policy")) {
    files.push({ file: managed, scope: "managed", status: "missing", note: "Managed policy", content: "", chars: 0, lines: 0, memoryType: null, changedAt: null, createdAt: null });
  }
  await addWithImports(join(configFolder, "CLAUDE.md"), "user", "start", "Your instructions, every project");
  await addRules(join(configFolder, "rules"), "Your rules, every project");

  // 2. From the highest folder down to this one: the closest file is read last.
  const chain: string[] = [];
  for (let at = folder; ; at = dirname(at)) { chain.unshift(at); if (dirname(at) === at) break; }
  const readsClaude = setting !== "managed-only";
  const claudeFiles: string[] = [];
  for (const at of chain) {
    for (const name of ["CLAUDE.md", join(".claude", "CLAUDE.md"), "CLAUDE.local.md"]) {
      const file = join(at, name);
      if (!seen.has(await key(file)) && await read(file) !== null) claudeFiles.push(file);
    }
  }
  const readsAgents = readsClaude && (setting === "claude-md-and-agents-md" || (setting === DEFAULT_PROJECT_INSTRUCTIONS && claudeFiles.length === 0));

  for (const at of chain) {
    const here = at === folder;
    const where = here ? "This folder" : "A folder above this one";
    const scope: FileScope = here ? "project" : "parent";
    const status: FileStatus = readsClaude ? "start" : "skipped";
    const note = readsClaude ? where : "Project instructions is set to managed-only";
    for (const name of ["CLAUDE.md", join(".claude", "CLAUDE.md")]) await addWithImports(join(at, name), scope, status, note);
    if (readsAgents) await addWithImports(join(at, "AGENTS.md"), "agents", "start", where);
    await addRules(join(at, ".claude", "rules"), here ? "This folder's rules" : "Rules of a folder above this one");
    await addWithImports(join(at, "CLAUDE.local.md"), "local", status, readsClaude ? `${where}, only you` : note);
  }
  // Whatever imported an AGENTS.md has claimed it by now: the rest is skipped.
  const why = setting === DEFAULT_PROJECT_INSTRUCTIONS
    ? `Claude reads ${basename(claudeFiles.at(-1) ?? "CLAUDE.md")} instead` : `Project instructions is set to ${setting}`;
  for (const at of chain) await add(join(at, "AGENTS.md"), "agents", "skipped", why);

  // 3. Auto memory.
  const memory = join(configFolder, "projects", options.encode(await repositoryRoot(folder)), "memory");
  const index = await add(join(memory, "MEMORY.md"), "memory-index", "start", "Auto memory, written by Claude");
  if (index !== null && (lineCount(index) > MEMORY_LINES || Buffer.byteLength(index) > MEMORY_BYTES)) {
    const at = files.findIndex((f) => f.scope === "memory-index");
    const found = files[at];
    if (found !== undefined) files[at] = { ...found, note: "Too long: Claude reads only the first 200 lines or 25 KB" };
  }
  for (const file of await markdownBelow(memory)) await add(file, "memory", "later", "When Claude needs it");

  // 4. Subfolders: loaded once Claude works there.
  let visited = 0;
  const walk = async (at: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || visited >= MAX_FOLDERS) return;
    visited += 1;
    let entries: Dirent[];
    try { entries = await readdir(at, { withFileTypes: true }); } catch { return; }
    if (at !== folder) {
      const note = `When Claude opens a file in ${relative(folder, at)}${sep}`;
      let own = false;
      for (const name of ["CLAUDE.md", join(".claude", "CLAUDE.md"), "CLAUDE.local.md"]) {
        own = await addWithImports(join(at, name), "project", readsClaude ? "later" : "skipped", note) || own;
      }
      await addRules(join(at, ".claude", "rules"), note, "later");
      if (readsAgents) await add(join(at, "AGENTS.md"), "agents", own && setting === DEFAULT_PROJECT_INSTRUCTIONS ? "skipped" : "later", note);
      else await add(join(at, "AGENTS.md"), "agents", "skipped", why);
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith(".") && !SKIPPED_FOLDERS.has(entry.name)) await walk(join(at, entry.name), depth + 1);
    }
  };
  await walk(folder, 0);

  return { projectInstructions: setting, files };
}
