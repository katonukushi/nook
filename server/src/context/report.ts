/**
 * What Claude reads, what it can use, what it really uses and what gets in its way, for
 * one workspace (#47, #53, docs/context.md). Files come from disk, everything else from
 * what Claude Code recorded in the transcripts.
 */
import { access } from "node:fs/promises";
import { join } from "node:path";
import type {
  Capability, CapabilityKind, ContextPart, FrictionGroup, Hint, InstructionFile, InstructionsCheck, SessionRef, WorkspaceContext,
} from "@nook/contract";
import { serverOf, type Facts, type Part, type Uses } from "../sessions/facts.ts";
import type { SessionRecord } from "../sessions/store.ts";
import type { FoundFile, FoundFiles } from "./files.ts";

export interface ReportOptions {
  readonly folder: string;
  readonly configFolder: string;
  /** Newest first. */
  readonly records: readonly SessionRecord[];
  readonly found: FoundFiles;
  readonly display: (path: string) => string;
}

const MAX_SESSIONS_PER_GROUP = 10;
/** Claude Code writes the file a moment before it records the edit; allow for slow hooks. */
const EDIT_DELAY_MS = 10_000;
const BUILT_IN_AGENTS = new Set(["claude", "claude-code-guide", "Explore", "general-purpose", "Plan", "statusline-setup", "web-fetch"]);

const refOf = (record: SessionRecord): SessionRef => ({ id: record.summary.id, title: record.summary.title });
/** Four characters per token is rough, so nook always says "about". */
export const tokens = (chars: number): string => (chars < 40 ? "less than 10 tokens" : `about ${(Math.round(chars / 40) * 10).toLocaleString("en-US")} tokens`);

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

// ---------- Files ----------

function describeFiles(options: ReportOptions): readonly InstructionFile[] {
  return options.found.files.map((file) => {
    let changedBy: SessionRef | null = null;
    let changedAt = "";
    for (const record of options.records) {
      for (const facts of [record.facts, ...record.subagents]) {
        const at = facts.edited.get(file.file);
        if (at !== undefined && at > changedAt) { changedAt = at; changedBy = refOf(record); }
      }
    }
    // Changed again after that edit (by hand, a script, git): then nook does not know by whom.
    if (file.changedAt !== null && Date.parse(file.changedAt) > Date.parse(changedAt) + EDIT_DELAY_MS) changedBy = null;
    return {
      path: options.display(file.file), scope: file.scope, status: file.status, note: file.note,
      content: file.content, lines: file.lines, chars: file.chars, memoryType: file.memoryType, changedAt: file.changedAt, changedBy,
      loadedIn: options.records.filter((r) => r.facts.loaded.has(file.file)).length,
    };
  });
}

/** Compares nook's reading of the rules with the newest session that recorded what it loaded. */
async function check(options: ReportOptions): Promise<InstructionsCheck | null> {
  const newest = options.records
    .filter((r) => r.facts.instructions !== null && r.facts.cwd === options.folder && r.facts.startedAt !== null)
    .sort((a, b) => (b.facts.startedAt ?? "").localeCompare(a.facts.startedAt ?? ""))[0];
  const at = newest?.facts.startedAt ?? null;
  if (newest === undefined || at === null || newest.facts.instructions === null) return null;
  const loaded = new Set(newest.facts.instructions);
  // An empty file adds nothing, and Claude Code does not record it.
  const expected = options.found.files.filter((f) => f.status === "start" && f.content.trim() !== "");
  const paths = new Set(expected.map((f) => f.file));
  const changedSince: string[] = [];
  const notLoaded: string[] = [];
  const unexpected: string[] = [];
  for (const file of expected) {
    if (!loaded.has(file.file)) ((file.createdAt ?? "") > at ? changedSince : notLoaded).push(options.display(file.file));
  }
  for (const file of loaded) {
    if (!paths.has(file)) (await exists(file) ? unexpected : changedSince).push(options.display(file));
  }
  return { session: refOf(newest), at, notLoaded, unexpected, changedSince };
}

// ---------- Context at the start ----------

function atStart(records: readonly SessionRecord[]): readonly ContextPart[] {
  const start = records.find((r) => r.facts.instructions !== null)?.facts.start;
  if (start === undefined) return [];
  const part = (label: string, value: Part): ContextPart => ({ label, count: value.count, chars: value.chars });
  return [
    { label: "System prompt", count: start.system > 0 ? 1 : 0, chars: start.system },
    part("Tools with full description", start.toolSchemas),
    part("Instruction files", start.instructions),
    part("Skill descriptions", start.skills),
    part("MCP server instructions", start.serverInstructions),
    part("Tool names (loaded on demand)", start.toolNames),
    part("Subagent descriptions", start.agents),
    part("Hook output", start.hooks),
  ].filter((p) => p.count > 0).sort((a, b) => b.chars - a.chars);
}

// ---------- Capabilities ----------

interface Row { offeredIn: number; chars: number; readonly uses: Map<string, string>; usedIn: number; readonly tools: Set<string> }

/** The time of the last use, or null. */
export function lastOf(uses: Uses): string | null {
  let last: string | null = null;
  for (const at of uses.values()) if (last === null || at > last) last = at;
  return last;
}

function tally(records: readonly SessionRecord[], offered: (facts: Facts) => ReadonlyMap<string, number>, used: (facts: Facts) => ReadonlyMap<string, Uses>): Map<string, Row> {
  const rows = new Map<string, Row>();
  const row = (name: string): Row => {
    const known = rows.get(name) ?? { offeredIn: 0, chars: 0, uses: new Map<string, string>(), usedIn: 0, tools: new Set<string>() };
    rows.set(name, known);
    return known;
  };
  // Newest first, so the first size seen is the newest one.
  for (const { facts, subagents } of records) {
    for (const [name, chars] of offered(facts)) {
      const r = row(name);
      if (r.offeredIn === 0) r.chars = chars;
      r.offeredIn += 1;
    }
    const usedHere = new Set<string>();
    for (const source of [facts, ...subagents]) {
      for (const [name, uses] of used(source)) {
        const known = row(name).uses;
        for (const [id, at] of uses) {
          if (known.has(id)) continue; // Copied from the session it was resumed or forked from.
          known.set(id, at);
          usedHere.add(name);
        }
      }
    }
    for (const name of usedHere) row(name).usedIn += 1;
  }
  return rows;
}

/** Tool names and server instructions of one session, added up per server. */
export function serversOf(facts: Facts): ReadonlyMap<string, number> {
  const servers = new Map(facts.servers);
  for (const [tool, chars] of facts.tools) {
    const server = serverOf(tool);
    if (server !== null) servers.set(server, (servers.get(server) ?? 0) + chars);
  }
  return servers;
}

export function usedServers(facts: Facts): ReadonlyMap<string, Uses> {
  const servers = new Map<string, Uses>();
  for (const [tool, uses] of facts.usedTools) {
    const server = serverOf(tool);
    if (server !== null) servers.set(server, new Map([...servers.get(server) ?? [], ...uses]));
  }
  return servers;
}

function builtIn<T>(map: ReadonlyMap<string, T>): ReadonlyMap<string, T> {
  return new Map([...map].filter(([name]) => serverOf(name) === null));
}

async function skillSource(name: string, options: ReportOptions): Promise<string> {
  const parts = name.split(":");
  if (parts.length > 1) return (parts[0] ?? "").startsWith("claude_ai_") ? "claude.ai connector" : `Plugin ${parts[0] ?? ""}`;
  for (const kind of ["skills", "commands"]) {
    const file = kind === "skills" ? name : `${name}.md`;
    if (await exists(join(options.folder, ".claude", kind, file))) return `Project · .claude/${kind}`;
    if (await exists(join(options.configFolder, kind, file))) return `Personal · ${options.display(join(options.configFolder, kind))}`;
  }
  return "Claude Code or plugin";
}

async function agentSource(name: string, options: ReportOptions): Promise<string> {
  if (BUILT_IN_AGENTS.has(name)) return "Claude Code";
  if (name.includes(":")) return `Plugin ${name.split(":")[0] ?? ""}`;
  if (await exists(join(options.folder, ".claude", "agents", `${name}.md`))) return "Project · .claude/agents";
  if (await exists(join(options.configFolder, "agents", `${name}.md`))) return "Personal";
  return "Unknown";
}

function serverSource(name: string): string {
  if (name.startsWith("claude_ai_")) return "claude.ai connector";
  const plugin = /^plugin_(.+)_[^_]+$/.exec(name)?.[1];
  return plugin === undefined ? "MCP settings or built in" : `Plugin ${plugin}`;
}

async function capabilities(options: ReportOptions): Promise<readonly Capability[]> {
  const { records } = options;
  const toRows = async (kind: CapabilityKind, rows: ReadonlyMap<string, Row>, source: (name: string) => string | Promise<string>, keep: (row: Row) => boolean = () => true): Promise<readonly Capability[]> => {
    const all: Capability[] = [];
    for (const [name, row] of rows) {
      if (!keep(row)) continue;
      const { offeredIn, chars, usedIn } = row;
      all.push({ kind, name, source: await source(name), tools: kind === "server" ? row.tools.size : null, offeredIn, chars, uses: row.uses.size, usedIn, lastUsedAt: lastOf(row.uses) });
    }
    return all.sort((a, b) => b.uses - a.uses || b.chars - a.chars || a.name.localeCompare(b.name));
  };

  const servers = tally(records, serversOf, usedServers);
  for (const { facts } of records) {
    for (const tool of [...facts.tools.keys(), ...facts.usedTools.keys()]) servers.get(serverOf(tool) ?? "")?.tools.add(tool);
  }
  const hooks = tally(
    records,
    (facts) => new Map([...facts.hooks].map(([name, hook]) => [name, hook.chars])),
    (facts) => new Map([...facts.hooks].map(([name, hook]) => [name, hook.runs])),
  );
  return [
    // A typed "/clear" is a command, not a skill: only names Claude Code listed as skills count.
    ...await toRows("skill", tally(records, (f) => f.skills, (f) => f.usedSkills), (name) => skillSource(name, options), (row) => row.offeredIn > 0),
    ...await toRows("server", servers, serverSource),
    ...await toRows("tool", tally(records, (f) => builtIn(f.tools), (f) => builtIn(f.usedTools)), () => "Claude Code"),
    ...await toRows("agent", tally(records, (f) => f.agents, (f) => f.usedAgents), (name) => agentSource(name, options)),
    ...await toRows("hook", hooks, () => "Settings or plugin"),
  ];
}

// ---------- Friction ----------

function frictionGroups(options: ReportOptions): readonly FrictionGroup[] {
  interface Group extends Omit<FrictionGroup, "sessions"> { readonly sessions: Map<string, SessionRef> }
  const groups = new Map<string, Group>();
  const seen = new Set<string>();
  for (const record of options.records) {
    for (const facts of [record.facts, ...record.subagents]) {
      for (const event of facts.friction) {
        const key = `${event.cause} ${event.subject}`;
        // A resumed or forked session has copies of older lines.
        if (seen.has(`${event.id} ${key}`)) continue;
        seen.add(`${event.id} ${key}`);
        const known = groups.get(key);
        const newer = known === undefined || event.at >= known.lastAt;
        const sessions = known?.sessions ?? new Map<string, SessionRef>();
        sessions.set(record.summary.id, refOf(record));
        groups.set(key, {
          cause: event.cause, subject: options.display(event.subject), count: (known?.count ?? 0) + 1, sessions,
          lastAt: newer ? event.at : known.lastAt, example: newer ? event.example : known.example, fix: known?.fix ?? event.fix,
        });
      }
    }
  }
  return [...groups.values()]
    .map((group) => ({ ...group, sessions: [...group.sessions.values()].slice(0, MAX_SESSIONS_PER_GROUP) }))
    .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));
}

// ---------- Hints ----------

/** Too few sessions say nothing about what is never used. */
export const ENOUGH_SESSIONS = 3;

function hints(options: ReportOptions, all: readonly Capability[], friction: readonly FrictionGroup[]): readonly Hint[] {
  const found: Hint[] = [];
  const sessions = options.records.length;
  const skipped = options.found.files.filter((f: FoundFile) => f.scope === "agents" && f.status === "skipped" && f.file === join(options.folder, "AGENTS.md"));
  if (skipped.length > 0) found.push({ about: "instructions", title: "Claude does not read AGENTS.md here", text: "Open the file under Instructions to see how to change that." });
  const newest = options.records.find((r) => r.facts.instructions !== null)?.facts;
  if (sessions >= ENOUGH_SESSIONS && newest !== undefined) {
    // Only what the newest session still had: what is gone already needs no advice.
    const now: Readonly<Record<"server" | "skill", ReadonlyMap<string, number>>> = { server: serversOf(newest), skill: newest.skills };
    const idle = (kind: "server" | "skill"): readonly Capability[] =>
      all.filter((c) => c.kind === kind && c.uses === 0 && c.offeredIn >= ENOUGH_SESSIONS && now[kind].has(c.name));
    const servers = [...idle("server")].sort((a, b) => b.chars - a.chars);
    if (servers.length > 0) {
      const cost = `${tokens(servers.reduce((n, s) => n + s.chars, 0))} at every start`;
      const [first] = servers;
      found.push(first !== undefined && servers.length === 1
        ? {
          about: "tools",
          title: `${first.name} is in ${first.offeredIn === sessions ? "every session" : `${String(first.offeredIn)} sessions`} here, but never used`,
          text: `${first.tools === null ? "" : `${String(first.tools)} tool${first.tools === 1 ? "" : "s"}, `}${cost}. Turn it off for this folder with /mcp in a claude session.`,
        }
        : {
          about: "tools",
          title: `${String(servers.length)} MCP servers are in context here, but never used`,
          text: `${servers.slice(0, 3).map((s) => s.name).join(", ")}${servers.length > 3 ? ` and ${String(servers.length - 3)} more` : ""}: ${cost}. Turn off what you don't need for this folder with /mcp in a claude session.`,
        });
    }
    const skills = idle("skill");
    if (skills.length > 0) {
      found.push({
        about: "tools",
        title: `${String(skills.length)} of ${String(newest.skills.size)} skills were never used here`,
        text: `Their descriptions take ${tokens(skills.reduce((n, s) => n + s.chars, 0))} at every start. Turn off what you don't need with /skills in a claude session.`,
      });
    }
  }
  const fixable = friction.filter((f) => f.fix !== null).reduce((n, f) => n + f.count, 0);
  if (fixable > 0) {
    found.push({ about: "permissions", title: `${String(fixable)} interruption${fixable === 1 ? "" : "s"} could be avoided`, text: "Permissions shows the setting for each of them." });
  }
  return found;
}

export async function describeContext(options: ReportOptions): Promise<WorkspaceContext> {
  const all = await capabilities(options);
  const friction = frictionGroups(options);
  const started = options.records.map((r) => r.facts.startedAt).filter((at) => at !== null).sort();
  return {
    sessions: options.records.length,
    since: started[0] ?? null,
    projectInstructions: options.found.projectInstructions,
    files: describeFiles(options),
    check: await check(options),
    atStart: atStart(options.records),
    capabilities: all,
    friction,
    hints: hints(options, all, friction),
  };
}

