/**
 * Which skills and MCP servers are in context in how many workspaces, and where they are used (#53, docs/context.md).
 * This is the only place where nook looks beyond its own folder, and only numbers and names leave it:
 * nothing of a conversation is kept, and there is no way to ask for one.
 *
 * All transcripts together can be a gigabyte, so most lines are skipped before they are parsed, a file is read again
 * only when it changed, and what stays in memory is a few names per session.
 */
import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { isSessionId, type AllWorkspaces, type Hint, type SharedCapability } from "@nook/contract";
import { isRecord, parseJson } from "../json.ts";
import { collectFacts, serverOf, type Facts, type FactsCollector, type Uses } from "../sessions/facts.ts";
import { ENOUGH_SESSIONS, lastOf, serversOf, tokens, usedServers } from "./report.ts";

export interface Everywhere {
  /** Whoever asks during a look waits for that look. */
  read(): Promise<AllWorkspaces>;
}

export interface EverywhereOptions {
  readonly configFolder: string;
  readonly display: (path: string) => string;
}

type Kind = SharedCapability["kind"];

/** What nook keeps of one transcript. */
interface Digest {
  readonly cwd: string | null;
  /** Someone talked: a cancelled start is not a session. */
  readonly talked: boolean;
  /** Claude Code recorded what it put into the context. */
  readonly recorded: boolean;
  /** Names in the context, with the characters they take. */
  readonly offered: Readonly<Record<Kind, ReadonlyMap<string, number>>>;
  readonly used: Readonly<Record<Kind, ReadonlyMap<string, Uses>>>;
  /** How many tools each server brings. */
  readonly tools: ReadonlyMap<string, number>;
}

interface Look {
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  /** Up to the last complete line. */
  readonly offset: number;
  readonly digest: Digest;
  /** To go on from `offset`. Dropped once the file is quiet, because it holds every tool call. */
  readonly reader: { readonly collector: FactsCollector; talked: boolean } | null;
}

/** The lines that say what was offered or used. Everything else, most of a transcript, is not even parsed. */
const WANTED = /"type": ?"(?:tool_use|attachment|api-request-shape)"|<command-name>/;
const REPLY = /"type": ?"assistant"/;
const CHUNK = 1024 * 1024;
const NEWLINE = 0x0a;
/** A session that wrote within this time probably goes on. */
const QUIET_MS = 60 * 60 * 1000;

function digestOf({ facts }: FactsCollector, talked: boolean): Digest {
  const tools = new Map<string, Set<string>>();
  for (const tool of [...facts.tools.keys(), ...facts.usedTools.keys()]) {
    const server = serverOf(tool);
    if (server !== null) tools.set(server, (tools.get(server) ?? new Set()).add(tool));
  }
  const used = (f: Facts): Digest["used"] => ({ server: usedServers(f), skill: new Map([...f.usedSkills].map(([name, uses]) => [name, new Map(uses)])) });
  return {
    cwd: facts.cwd, talked, recorded: facts.instructions !== null,
    offered: { server: serversOf(facts), skill: new Map(facts.skills) }, used: used(facts),
    tools: new Map([...tools].map(([server, names]) => [server, names.size])),
  };
}

async function readOn(file: string, from: number, reader: { readonly collector: FactsCollector; talked: boolean }): Promise<number> {
  const handle = await open(file, "r");
  let offset = from;
  try {
    let rest: Buffer = Buffer.alloc(0);
    for (let at = from; ;) {
      const buffer = Buffer.alloc(CHUNK);
      const { bytesRead } = await handle.read(buffer, 0, CHUNK, at);
      if (bytesRead === 0) return offset;
      at += bytesRead;
      const bytes = Buffer.concat([rest, buffer.subarray(0, bytesRead)]);
      const complete = bytes.lastIndexOf(NEWLINE) + 1;
      rest = bytes.subarray(complete);
      offset += complete;
      for (const raw of bytes.toString("utf8", 0, complete).split("\n")) {
        reader.talked ||= REPLY.test(raw);
        // The first lines say in which folder the session runs.
        if (reader.collector.facts.cwd !== null && !WANTED.test(raw)) continue;
        const line = parseJson(raw);
        if (isRecord(line)) reader.collector.add(line);
      }
    }
  } finally { await handle.close(); }
}

async function names(folder: string): Promise<readonly string[]> {
  try { return (await readdir(folder)).filter((name) => name.endsWith(".jsonl")); } catch { return []; }
}

async function isFolder(path: string): Promise<boolean> {
  try { return (await stat(path)).isDirectory(); } catch { return false; }
}

interface Session { readonly at: number; readonly own: Digest; readonly all: readonly Digest[] }

interface Row { chars: number; tools: number | null; inContext: number; readonly uses: Map<string, string>; readonly usedIn: Map<string, number> }

export function createEverywhere(options: EverywhereOptions): Everywhere {
  const projects = join(options.configFolder, "projects");
  let looks = new Map<string, Look>();

  const look = async (file: string): Promise<Look | null> => {
    const last = looks.get(file);
    try {
      const { ino, size, mtimeMs } = await stat(file);
      const quiet = Date.now() - mtimeMs > QUIET_MS;
      const same = last?.ino === ino ? last : undefined;
      if (same?.size === size && same.mtimeMs === mtimeMs) return quiet && same.reader !== null ? { ...same, reader: null } : same;
      const grown = same !== undefined && same.reader !== null && size > same.size ? { from: same.offset, reader: same.reader } : { from: 0, reader: { collector: collectFacts(), talked: false } };
      const offset = await readOn(file, grown.from, grown.reader);
      return { ino, size, mtimeMs, offset, digest: digestOf(grown.reader.collector, grown.reader.talked), reader: quiet ? null : grown.reader };
    } catch { return null; } // Gone or not readable: the others still count.
  };

  const sessions = async (): Promise<ReadonlyMap<string, readonly Session[]>> => {
    const next = new Map<string, Look>();
    const byFolder = new Map<string, Session[]>();
    let projectFolders: string[];
    try { projectFolders = await readdir(projects); } catch { projectFolders = []; }
    for (const project of projectFolders) {
      for (const name of await names(join(projects, project))) {
        const id = name.slice(0, -".jsonl".length);
        if (!isSessionId(id)) continue;
        const file = join(projects, project, name);
        const own = await look(file);
        if (own === null) continue;
        next.set(file, own);
        const all = [own.digest];
        const subagents = join(projects, project, id, "subagents");
        for (const sub of await names(subagents)) {
          const found = await look(join(subagents, sub));
          if (found === null) continue;
          next.set(join(subagents, sub), found);
          all.push(found.digest);
        }
        const { cwd, talked } = own.digest;
        if (cwd === null || !talked) continue;
        byFolder.set(cwd, [...byFolder.get(cwd) ?? [], { at: own.mtimeMs, own: own.digest, all }]);
      }
    }
    looks = next;
    return byFolder;
  };

  const describe = async (): Promise<AllWorkspaces> => {
    const rows: Readonly<Record<Kind, Map<string, Row>>> = { server: new Map(), skill: new Map() };
    const row = (kind: Kind, name: string): Row => {
      const known = rows[kind].get(name) ?? { chars: 0, tools: null, inContext: 0, uses: new Map<string, string>(), usedIn: new Map<string, number>() };
      rows[kind].set(name, known);
      return known;
    };
    const kinds = ["server", "skill"] as const;
    let [workspaces, count] = [0, 0];
    const newest: Session[] = [];
    for (const [folder, all] of await sessions()) {
      for (const digest of all.flatMap((s) => s.all)) {
        for (const kind of kinds) {
          for (const [name, uses] of digest.used[kind]) {
            const r = row(kind, name);
            for (const [id, at] of uses) {
              if (r.uses.has(id)) continue; // Copied from the session it was resumed or forked from.
              r.uses.set(id, at);
              r.usedIn.set(folder, (r.usedIn.get(folder) ?? 0) + 1);
            }
          }
        }
      }
      // In a folder that is gone there is nothing to turn off, but what it used was used.
      if (!await isFolder(folder)) continue;
      workspaces += 1;
      count += all.length;
      const last = all.filter((s) => s.own.recorded).sort((a, b) => b.at - a.at)[0];
      if (last !== undefined) newest.push(last);
    }
    // Oldest first, so the size in the newest session stays.
    for (const { own } of newest.sort((a, b) => a.at - b.at)) {
      for (const kind of kinds) {
        for (const [name, chars] of own.offered[kind]) {
          const r = row(kind, name);
          r.inContext += 1;
          r.chars = chars;
          if (kind === "server") r.tools = own.tools.get(name) ?? 0;
        }
      }
    }
    const capabilities = kinds.flatMap((kind) => [...rows[kind]]
      .filter(([, r]) => r.inContext > 0)
      .map(([name, { usedIn, uses, ...r }]): SharedCapability => ({
        kind, name, ...r, uses: uses.size, lastUsedAt: lastOf(uses), usedIn: [...usedIn].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([folder]) => options.display(folder)),
      }))
      // First what is used nowhere, and of that what costs most.
      .sort((a, b) => Number(a.uses > 0) - Number(b.uses > 0) || (a.uses === 0 ? b.chars * b.inContext - a.chars * a.inContext : b.uses - a.uses) || a.name.localeCompare(b.name)));
    return { workspaces, sessions: count, capabilities, hints: count < ENOUGH_SESSIONS ? [] : hintsFor(capabilities) };
  };

  let looking: Promise<AllWorkspaces> | null = null;
  return { read: () => looking ??= describe().finally(() => { looking = null; }) };
}

function hintsFor(all: readonly SharedCapability[]): readonly Hint[] {
  return (["server", "skill"] as const).flatMap((kind): readonly Hint[] => {
    // One folder alone is what its own tab is for.
    const idle = all.filter((c) => c.kind === kind && c.uses === 0 && c.inContext > 1);
    const [first] = idle;
    if (first === undefined) return [];
    const label = (c: SharedCapability): string => (kind === "skill" ? `/${c.name}` : c.name);
    const how = `with /${kind === "skill" ? "skills" : "mcp"} in a claude session`;
    const cost = tokens(idle.reduce((sum, c) => sum + c.chars, 0));
    if (idle.length === 1) {
      return [{
        about: "tools", title: `${label(first)} is in context in ${String(first.inContext)} workspaces, but used in none`,
        text: `${first.tools === null ? "" : `${String(first.tools)} tool${first.tools === 1 ? "" : "s"}, `}${cost} at every start. Turn it off in each folder ${how}.`,
      }];
    }
    const some = idle.slice(0, 3).map(label).join(", ");
    return [{
      about: "tools", title: `${String(idle.length)} ${kind === "skill" ? "skills" : "MCP servers"} are in context in several workspaces, but used in none`,
      text: `${some}${idle.length > 3 ? ` and ${String(idle.length - 3)} more` : ""}: together ${cost}. Turn off what you don't need in each folder ${how}.`,
    }];
  });
}
