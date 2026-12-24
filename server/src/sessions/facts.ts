/**
 * What a transcript says about the session besides its conversation: what Claude Code
 * put into the context, which tools were used, what got in the way, how many tokens it took.
 * Unlike the conversation, facts count every branch: a rewound tool call still ran.
 */
import { randomUUID } from "node:crypto";
import type { TokenCount } from "@nook/contract";
import { count, isRecord, records, strings, text, type Json } from "../json.ts";
import { describeCall, frictionOf, stopped, type Friction, type ToolCall } from "./outcome.ts";

/** Every use of one thing: the id of the call and its time. A resumed or forked session starts with copies of older lines, so only ids tell uses apart. */
export type Uses = ReadonlyMap<string, string>;
export interface FrictionEvent extends Friction { /** The tool call. */ readonly id: string; readonly at: string; readonly example: string }
export interface Part { readonly count: number; readonly chars: number }

/** What was in the context when the session started. */
export interface Start {
  system: number;
  toolSchemas: Part;
  instructions: Part;
  skills: Part;
  toolNames: Part;
  serverInstructions: Part;
  agents: Part;
  hooks: Part;
}

export interface Facts {
  startedAt: string | null;
  cwd: string | null;
  claudeVersion: string | null;
  /** Null until a line says how `claude` was started; true while it was only ever `claude -p` or the Agent SDK. */
  headless: boolean | null;
  /** Lines nook did not understand, by kind. */
  readonly unknown: Map<string, number>;
  readonly models: Set<string>;
  tokens: TokenCount;
  contextTokens: number;
  compactions: number;
  toolCalls: number;
  blockedCalls: number;
  /** Instruction files at the start, in load order; null when the session did not record them. */
  instructions: readonly string[] | null;
  /** Every instruction file loaded at any time. */
  readonly loaded: Set<string>;
  readonly start: Start;
  /** Names in the context at any time, with the characters they take. */
  readonly skills: Map<string, number>;
  readonly tools: Map<string, number>;
  readonly servers: Map<string, number>;
  readonly agents: Map<string, number>;
  readonly hooks: Map<string, { readonly runs: Map<string, string>; chars: number }>;
  readonly usedTools: Map<string, Map<string, string>>;
  readonly usedSkills: Map<string, Map<string, string>>;
  readonly usedAgents: Map<string, Map<string, string>>;
  /** Files changed with Edit or Write, with the time of the last change. */
  readonly edited: Map<string, string>;
  readonly friction: FrictionEvent[];
}

const NONE: Part = { count: 0, chars: 0 };
const EXAMPLE_LENGTH = 200;

/**
 * Every kind of line seen with Claude Code 2.1.357 (docs/session-format.md), whether nook uses it or not.
 * Anything else is counted for the settings screen: a new kind may carry something nook should show.
 */
const KNOWN_KINDS = new Set([
  "agent-name", "agent-setting", "ai-title", "api-request", "api-request-blob", "api-request-route", "api-request-shape", "artifact-autoreact-ledger",
  "artifact-comment-monitor", "assistant", "atis-latch", "attachment", "bridge-session", "call-started", "continued-in", "cost-state", "custom-title",
  "data-flow-records", "derived-from", "file-history-delta", "file-history-snapshot", "frame-link", "last-prompt", "mode", "permission-mode", "pr-link",
  "progress", "queue-operation", "session-owner", "summary", "system", "tools-used", "user", "worktree-state",
]);

function sum(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

function use(map: Map<string, Map<string, string>>, name: string, id: string, at: string): void {
  const known = map.get(name);
  if (known === undefined) map.set(name, new Map([[id, at]])); else known.set(id, at);
}

/** `mcp__github__create_issue` belongs to `github`. */
export function serverOf(tool: string): string | null {
  return /^mcp__(.+?)__./.exec(tool)?.[1] ?? null;
}
/** Server names as they appear inside tool names: `claude.ai Figma` is `claude_ai_Figma`. */
export function serverKey(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, "_");
}

export interface FactsCollector {
  readonly facts: Facts;
  /** Tool calls seen so far, for the lines with their results. */
  readonly calls: ReadonlyMap<string, ToolCall>;
  add(line: Json): void;
  /** A line that is not a JSON object. */
  broken(): void;
}

export function collectFacts(): FactsCollector {
  const calls = new Map<string, ToolCall>();
  /** Claude Code repeats a reply's usage on each of its lines: the last one per reply counts. */
  const usage = new Map<string, TokenCount>();
  let replied = false;
  const facts: Facts = {
    startedAt: null, cwd: null, claudeVersion: null, headless: null, unknown: new Map(), models: new Set(),
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextTokens: 0, compactions: 0, toolCalls: 0, blockedCalls: 0,
    instructions: null, loaded: new Set(),
    start: { system: 0, toolSchemas: NONE, instructions: NONE, skills: NONE, toolNames: NONE, serverInstructions: NONE, agents: NONE, hooks: NONE },
    skills: new Map(), tools: new Map(), servers: new Map(), agents: new Map(), hooks: new Map(),
    usedTools: new Map(), usedSkills: new Map(), usedAgents: new Map(), edited: new Map(), friction: [],
  };

  /** Part of the start: before the first reply, or the first of its kind (Claude Code may write those lines late). */
  const early = (part: Part): boolean => !replied || part.count === 0;

  const attachment = (a: Json, id: string, at: string): void => {
    switch (text(a, "type")) {
      case "instructions": {
        const files = records(a["files"]);
        const paths = files.map((f) => text(f, "path")).filter((p) => p !== undefined);
        for (const path of paths) facts.loaded.add(path);
        if (facts.instructions === null) {
          facts.instructions = paths;
          facts.start.instructions = { count: files.length, chars: sum(files.map((f) => text(f, "content")?.length ?? 0)) };
        }
        return;
      }
      case "nested_memory": {
        const path = text(a, "path");
        if (path !== undefined) facts.loaded.add(path);
        return;
      }
      case "skill_listing": {
        // "- name: description" per skill; a description may span lines.
        const listing = `\n${text(a, "content") ?? ""}`;
        const names = strings(a["names"]);
        // "plan" must not find "plan-trip" or the plugin skill "plan:deep".
        const starts = names.map((name) => [": ", ":\n", "\n"].map((end) => `${listing}\n`.indexOf(`\n- ${name}${end}`)).find((at) => at !== -1) ?? -1);
        for (const [i, name] of names.entries()) {
          const from = starts[i] ?? -1;
          const next = starts.filter((s) => s > from).reduce((min, s) => Math.min(min, s), listing.length);
          facts.skills.set(name, from === -1 ? 0 : next - from - 1);
        }
        if (early(facts.start.skills)) facts.start.skills = { count: facts.skills.size, chars: sum(facts.skills.values()) };
        return;
      }
      case "deferred_tools_delta": {
        for (const name of strings(a["addedNames"])) if (!facts.tools.has(name)) facts.tools.set(name, name.length + 1);
        if (early(facts.start.toolNames)) {
          const names = strings(a["addedNames"]);
          facts.start.toolNames = {
            count: facts.start.toolNames.count + names.length,
            chars: facts.start.toolNames.chars + sum(names.map((n) => n.length + 1)),
          };
        }
        return;
      }
      case "mcp_instructions_delta": {
        const blocks = strings(a["addedBlocks"]);
        for (const [i, name] of strings(a["addedNames"]).entries()) facts.servers.set(serverKey(name), blocks[i]?.length ?? 0);
        if (early(facts.start.serverInstructions)) facts.start.serverInstructions = { count: facts.servers.size, chars: sum(facts.servers.values()) };
        return;
      }
      case "agent_listing_delta": {
        const lines = strings(a["addedLines"]);
        for (const [i, name] of strings(a["addedTypes"]).entries()) facts.agents.set(name, lines[i]?.length ?? 0);
        if (early(facts.start.agents)) facts.start.agents = { count: facts.agents.size, chars: sum(facts.agents.values()) };
        return;
      }
      case "hook_success":
      case "hook_non_blocking_error": {
        const name = text(a, "hookName") ?? "hook";
        const chars = text(a, "content")?.length ?? 0;
        const runs = facts.hooks.get(name)?.runs ?? new Map<string, string>();
        facts.hooks.set(name, { runs: runs.set(id, at), chars });
        if (name.startsWith("SessionStart") && early(facts.start.hooks)) facts.start.hooks = { count: facts.start.hooks.count + 1, chars: facts.start.hooks.chars + chars };
        return;
      }
      case undefined:
      default:
        return;
    }
  };

  const reply = (message: Json, sidechain: boolean, line: string, at: string): void => {
    const model = text(message, "model");
    if (model !== undefined && !model.startsWith("<")) facts.models.add(model);
    const used = message["usage"];
    if (isRecord(used)) {
      const next: TokenCount = {
        input: count(used, "input_tokens"), output: count(used, "output_tokens"),
        cacheRead: count(used, "cache_read_input_tokens"), cacheWrite: count(used, "cache_creation_input_tokens"),
      };
      const id = text(message, "id") ?? `line-${String(usage.size)}`;
      const before = usage.get(id) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      usage.set(id, next);
      facts.tokens = {
        input: facts.tokens.input + next.input - before.input, output: facts.tokens.output + next.output - before.output,
        cacheRead: facts.tokens.cacheRead + next.cacheRead - before.cacheRead, cacheWrite: facts.tokens.cacheWrite + next.cacheWrite - before.cacheWrite,
      };
      const context = next.input + next.cacheRead + next.cacheWrite;
      if (!sidechain && context > 0) facts.contextTokens = context;
    }
    for (const [i, block] of records(message["content"]).entries()) {
      const name = text(block, "name");
      if (block["type"] !== "tool_use" || name === undefined) continue;
      const input = isRecord(block["input"]) ? block["input"] : {};
      const id = text(block, "id") ?? `${line}:${String(i)}`;
      calls.set(id, { name, input });
      facts.toolCalls += 1;
      use(facts.usedTools, name, id, at);
      if (name === "Skill") use(facts.usedSkills, text(input, "skill") ?? "unknown", id, at);
      if (name === "Agent" || name === "Task") use(facts.usedAgents, text(input, "subagent_type") ?? "general-purpose", id, at);
    }
  };

  const results = (line: Json, message: Json, at: string): void => {
    for (const block of records(message["content"])) {
      const id = text(block, "tool_use_id") ?? "";
      const call = block["type"] === "tool_result" ? calls.get(id) : undefined;
      if (call === undefined) continue;
      const found = frictionOf(line, block, call);
      const example = describeCall(call).replace(/\s+/g, " ").slice(0, EXAMPLE_LENGTH);
      for (const one of found) facts.friction.push({ ...one, id, at, example });
      if (found.some(stopped)) facts.blockedCalls += 1;
      const path = text(call.input, "file_path");
      if (path !== undefined && ["Edit", "MultiEdit", "Write"].includes(call.name) && block["is_error"] !== true) facts.edited.set(path, at);
    }
  };

  return {
    facts,
    calls,
    broken() { facts.unknown.set("not JSON", (facts.unknown.get("not JSON") ?? 0) + 1); },
    add(line) {
      const kind = text(line, "type") ?? "no type";
      if (!KNOWN_KINDS.has(kind)) facts.unknown.set(kind.slice(0, 60), (facts.unknown.get(kind.slice(0, 60)) ?? 0) + 1);
      const type = text(line, "type");
      const id = text(line, "uuid") ?? randomUUID(); // Never the same as in another file.
      const at = text(line, "timestamp") ?? facts.startedAt ?? new Date(0).toISOString();
      if (text(line, "uuid") !== undefined) {
        facts.startedAt ??= text(line, "timestamp") ?? null;
        facts.cwd ??= text(line, "cwd") ?? null;
        facts.claudeVersion = text(line, "version") ?? facts.claudeVersion;
        const entrypoint = text(line, "entrypoint");
        if (entrypoint !== undefined && facts.headless !== false) facts.headless = entrypoint.startsWith("sdk-");
      }
      const message = line["message"];
      if (type === "attachment" && isRecord(line["attachment"])) attachment(line["attachment"], id, at);
      else if (type === "system" && line["subtype"] === "compact_boundary") facts.compactions += 1;
      else if (type === "assistant" && isRecord(message)) { reply(message, line["isSidechain"] === true, id, at); replied = true; }
      else if (type === "user" && isRecord(message)) {
        results(line, message, at);
        const typed = typeof message["content"] === "string" ? /<command-name>\/?([^<]+)<\/command-name>/.exec(message["content"])?.[1] : undefined;
        if (typed !== undefined) use(facts.usedSkills, typed.trim(), id, at);
      } else if (type === "api-request-shape" && facts.start.system === 0 && isRecord(line["shape"])) {
        const schemas = records(line["shape"]["tools"]);
        facts.start.system = sum(records(line["shape"]["system"]).map((s) => text(s, "text")?.length ?? 0));
        facts.start.toolSchemas = { count: schemas.length, chars: sum(schemas.map((s) => JSON.stringify(s).length)) };
        for (const schema of schemas) facts.tools.set(text(schema, "name") ?? "unknown", JSON.stringify(schema).length);
      }
    },
  };
}
