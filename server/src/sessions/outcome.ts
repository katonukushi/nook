/**
 * What happened to one tool call: did it run, who stopped it, did it wait for you?
 * Claude Code records this next to the tool result (docs/session-format.md, "Tool results"):
 * `permissionDecision`, `sandboxed`, `sandboxViolations`.
 */
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { FrictionCause } from "@nook/contract";
import { isRecord, records, text, type Json } from "../json.ts";

export interface ToolCall {
  readonly name: string;
  readonly input: Json;
}

export interface Friction {
  readonly cause: FrictionCause;
  readonly subject: string;
  /** One line for the conversation. */
  readonly reason: string;
  readonly fix: string | null;
}

/** The text of a tool_result block, whichever of its two shapes it has. */
export function resultText(block: Json): string {
  const content = block["content"];
  return typeof content === "string" ? content : records(content).map((b) => text(b, "text") ?? "").join("\n");
}

const WITH_SUBCOMMAND = new Set(["git", "gh", "npm", "pnpm", "yarn", "just", "nix", "cargo", "docker", "brew", "uv", "go", "kubectl", "claude", "systemctl", "launchctl"]);

const LEADING_CD = /^cd\s+(?:"[^"]*"|'[^']*'|[^\s;&]+)\s*(?:&&|;|\n)\s*/;

/** The part of a shell command worth grouping by: `cd x && FOO=1 git push -u origin` is `git push`. */
export function commandHead(command: string): string {
  let rest = command.trim();
  for (let before = ""; before !== rest;) {
    before = rest;
    rest = rest.replace(LEADING_CD, "").replace(/^[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+/, "");
  }
  const [program = "", second = "", third = ""] = rest.split(/\s+/);
  // "/nix/store/…/bin/python3" is python3.
  const first = program.startsWith("/") ? program.slice(program.lastIndexOf("/") + 1) : program;
  if (first === "npx") return second.startsWith("-") ? `${first} ${second} ${third}`.trim() : `${first} ${second}`.trim();
  return WITH_SUBCOMMAND.has(first) && /^[a-z][a-z0-9-]*$/.test(second) ? `${first} ${second}` : first.slice(0, 80);
}

/** One line that says what a call was about: the command, the file, the page. */
export function describeCall(call: ToolCall): string {
  for (const key of ["command", "file_path", "notebook_path", "url", "query", "pattern", "skill", "subagent_type", "description", "path"]) {
    const value = text(call.input, key);
    if (value !== undefined && value !== "") return value;
  }
  return "";
}

function subjectOf(call: ToolCall): string {
  const command = text(call.input, "command");
  if (call.name === "Bash" && command !== undefined) return commandHead(command);
  const target = text(call.input, "file_path");
  return target === undefined ? call.name : `${call.name} ${target}`;
}

/** Tools whose whole point is to wait for you: that is not friction. */
const ASKS_YOU = new Set(["AskUserQuestion", "ExitPlanMode"]);

/**
 * Rules nook dares to suggest. A list of what is known to be harmless, never of what is not:
 * most programs have some flag that runs anything (`git push --receive-pack=…`, `npm exec`).
 */
const ANY_ARGUMENTS = /^(git (?:add|commit))(?: |$)/;
/** The project's own checks, only exactly as you approved them. */
const EXACTLY = /^(?:just|npm|pnpm|yarn|npm run|pnpm run|yarn run|cargo|go) (?:test|check|lint|typecheck|build|fmt|format|clippy|vet)$/;
/** An MCP tool that says it only reads; `get_and_run` does not. */
const READS = /^(?:get|list|search|read)(?:[_-]|[A-Z]|$)/;
const DOES_MORE = /and|or[_-]|run|exec|eval|write|create|update|replace|set|delete|remove/i;

function allowRule(call: ToolCall): string | null {
  const allow = (rule: string): string => JSON.stringify({ permissions: { allow: [rule] } });
  if (call.name.startsWith("mcp__")) {
    const tool = call.name.split("__").slice(2).join("__");
    return READS.test(tool) && !DOES_MORE.test(tool) ? allow(call.name) : null;
  }
  if (call.name !== "Bash") return null;
  const command = (text(call.input, "command") ?? "").trim().replace(LEADING_CD, "");
  if (/[;&|`$<>\n]/.test(command)) return null; // More than one command: a rule for the first would not help.
  const head = ANY_ARGUMENTS.exec(command)?.[1];
  if (head !== undefined) return allow(`Bash(${head} *)`);
  return EXACTLY.test(command) ? allow(`Bash(${command})`) : null;
}

/** Whether a path is one ordinary file below home, /opt or /tmp: visible, and no program. A folder could hold every repo. */
function isPlainFile(path: string): boolean {
  const root = [homedir(), "/opt", "/tmp", "/private/tmp"].find((r) => path.startsWith(`${r}/`));
  if (root === undefined || /[*?[\]{}]/.test(path)) return false; // A setting would read those as a pattern.
  const parts = path.slice(root.length + 1).toLowerCase().split("/"); // macOS does not tell Library from library.
  return /\.(?!app$|git$)[a-z0-9]+$/.test(parts.at(-1) ?? "") && parts[0] !== "library" && !parts.some((p) => p.startsWith(".") || /^s?bin$/.test(p));
}

function decided(decision: Json, call: ToolCall): Friction | null {
  const source = text(decision, "source") ?? "";
  const type = text(decision, "reasonType") ?? "";
  const code = text(decision, "reasonCode") ?? "";
  const subject = subjectOf(call);
  const risky = code.includes("safetyCheck") || decision["circuitBreaker"] !== undefined;

  if (text(decision, "decision") === "accept") {
    return source.startsWith("user") && !ASKS_YOU.has(call.name)
      ? { cause: "asked", subject, reason: "Claude waited for your approval", fix: risky ? null : allowRule(call) }
      : null;
  }
  if (text(decision, "decision") !== "reject") return null;
  if (source.startsWith("user")) return { cause: "you", subject, reason: "You declined this", fix: null };
  if (source === "hook" || type === "hook") return { cause: "hook", subject, reason: "Stopped by a hook", fix: null };
  if (type === "classifier" || code.startsWith("classifier")) {
    const category = text(decision, "classifierCategory")?.replace(/_/g, " ");
    return { cause: "classifier", subject, reason: `Stopped by auto mode${category === undefined ? "" : `: ${category}`}`, fix: null };
  }
  if (risky) return { cause: "safety", subject, reason: "Stopped by Claude Code's safety check", fix: null };
  const noRule = code.startsWith("bashMiss") || code === "workingDir";
  return {
    cause: "rule", subject,
    reason: noRule ? "No permission rule allows this" : "Denied by your permission rules",
    fix: noRule ? allowRule(call) : null,
  };
}

/** The file a denied write was about. */
function deniedWrite(output: string, cwd: string): Friction | null {
  const path = /([^\s'":]+)['"]?: Operation not permitted/.exec(output)?.[1] ?? /Operation not permitted: '([^']+)'/.exec(output)?.[1];
  if (path === undefined) return null;
  const full = path.startsWith("~/") ? resolve(homedir(), path.slice(2)) : resolve(cwd, path);
  return {
    cause: "sandbox", subject: full,
    reason: `Probably the sandbox: not permitted to change ${path}`,
    fix: isPlainFile(full) ? JSON.stringify({ sandbox: { filesystem: { allowWrite: [full] } } }) : null,
  };
}

function sandboxed(line: Json, output: string): readonly Friction[] {
  if (line["sandboxed"] !== true) return [];
  const seen = new Map<string, Friction>();
  for (const violation of records(line["sandboxViolations"])) {
    const host = text(violation, "host");
    const subject = host ?? text(violation, "path") ?? text(violation, "kind") ?? "unknown";
    seen.set(subject, {
      cause: "sandbox", subject,
      reason: host === undefined ? `Sandbox blocked ${subject}` : `Sandbox blocked the network: ${host}`,
      fix: host === undefined ? null : JSON.stringify({ sandbox: { network: { allowedDomains: [host] } } }),
    });
  }
  if (seen.size > 0) return [...seen.values()];
  const write = deniedWrite(output, text(line, "cwd") ?? "/");
  return write === null ? [] : [write];
}

/** Shells say it in two ways: `zsh: command not found: jq` and `bash: line 1: jq: command not found`. */
function missingCommand(output: string): Friction | null {
  const found = /^(?:\(eval\)|zsh|sh|bash|\/bin\/\w+)(?::\d+)?:.*?command not found: (\S+)/m.exec(output) ??
    /^(?:\/bin\/)?(?:ba)?sh: (?:line \d+: )?(\S+): command not found/m.exec(output);
  const name = found?.[1];
  return name === undefined || !/^[\w./+-]+$/.test(name) || name.startsWith("-")
    ? null
    : { cause: "missing", subject: name, reason: `Command not found: ${name}`, fix: null };
}

/** Everything that got in the way of one tool call. `line` is the transcript line with the result. */
export function frictionOf(line: Json, block: Json, call: ToolCall): readonly Friction[] {
  const decision = line["permissionDecision"];
  const byDecision = isRecord(decision) ? decided(decision, call) : null;
  if (byDecision !== null && byDecision.cause !== "asked") return [byDecision];
  // Older versions record only that a call was denied.
  if (byDecision === null && !isRecord(decision) && text(line, "toolDenialKind") !== undefined) {
    return [{ cause: "rule", subject: subjectOf(call), reason: "Not allowed", fix: null }];
  }
  const output = call.name === "Bash" ? resultText(block) : "";
  const missing = missingCommand(output);
  return [
    ...(byDecision === null ? [] : [byDecision]),
    ...sandboxed(line, output),
    ...(missing === null ? [] : [missing]),
  ];
}

/** Causes that stopped a call; the others only slowed it down. */
export function stopped(friction: Friction): boolean {
  return friction.cause !== "asked" && friction.cause !== "missing";
}

