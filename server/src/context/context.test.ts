/** The rules were checked against real `claude` runs (docs/context.md); these tests keep them. */
import { mkdir, mkdtemp, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decodeWorkspaceContext, type WorkspaceContext } from "@nook/contract";
import { createSessionStore, encodeProjectFolder } from "../sessions/store.ts";
import { findFiles, frontmatter, importsOf } from "./files.ts";
import { describeContext } from "./report.ts";

let root: string;
let folder: string;
let config: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "nook-context-")));
  folder = join(root, "work", "app");
  config = join(root, "claude");
  await mkdir(folder, { recursive: true });
  await mkdir(config);
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

const put = async (path: string, content = `text of ${path}`): Promise<void> => {
  const file = join(root, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
};
/** "status path" of every file found, in load order. */
const found = async (): Promise<readonly string[]> =>
  (await findFiles({ folder, configFolder: config, encode: encodeProjectFolder, home: root })).files
    .filter((f) => f.scope !== "managed").map((f) => `${f.status} ${relative(root, f.file)}`);

describe("importsOf", () => {
  it("skips code and comments", () => {
    expect(importsOf("@a.md and @~/b.md\n`@c.md`\n```\n@d.md\n```\n<!-- @e.md -->\nme@mail.com @with\\ space.md")).toEqual(["a.md", "~/b.md", "with space.md"]);
  });
});
describe("frontmatter", () => {
  it("reads one value or a list", () => {
    expect(frontmatter("---\npaths: \"src/**\"\n---\n", "paths")).toBe("src/**");
    expect(frontmatter("---\npaths:\n  - a/**\n  - 'b/**'\nx: 1\n---\n", "paths")).toBe("a/**, b/**");
    expect(frontmatter("no block", "paths")).toBeNull();
  });
});

describe("which files Claude Code reads (#47)", () => {
  it("skips AGENTS.md as soon as any CLAUDE.md is there", async () => {
    await put("work/app/AGENTS.md");
    expect(await found()).toEqual(["start work/app/AGENTS.md"]);
    await put("claude/CLAUDE.md"); // Your own CLAUDE.md does not count.
    expect(await found()).toEqual(["start claude/CLAUDE.md", "start work/app/AGENTS.md"]);
    await put("work/CLAUDE.md"); // One in a parent folder does.
    expect(await found()).toEqual(["start claude/CLAUDE.md", "start work/CLAUDE.md", "skipped work/app/AGENTS.md"]);
  });
  it("reads AGENTS.md when CLAUDE.md imports it, or links to it", async () => {
    await put("work/app/AGENTS.md");
    await put("work/app/CLAUDE.md", "@AGENTS.md");
    expect(await found()).toEqual(["start work/app/CLAUDE.md", "start work/app/AGENTS.md"]);
    await rm(join(folder, "CLAUDE.md"));
    await symlink("AGENTS.md", join(folder, "CLAUDE.md"));
    expect(await found()).toEqual(["start work/app/CLAUDE.md"]);
  });
  it("reads both with the setting claude-md-and-agents-md", async () => {
    await put("work/app/AGENTS.md");
    await put("work/app/CLAUDE.md");
    await put("claude/settings.json", JSON.stringify({ pluginConfigs: { "cc-plugin-agents-md@builtin": { options: { instructionFiles: "claude-md-and-agents-md" } } } }));
    expect(await found()).toEqual(["start work/app/CLAUDE.md", "start work/app/AGENTS.md"]);
  });
  it("goes from the highest folder down, with rules, local files, memory and subfolders", async () => {
    await put("work/CLAUDE.md");
    await put("work/app/CLAUDE.md");
    await put("work/app/CLAUDE.local.md");
    await put("work/app/.claude/rules/always.md");
    await put("work/app/.claude/rules/tests.md", "---\npaths: test/**\n---\nx");
    await put("work/app/web/CLAUDE.md");
    await put("work/app/node_modules/x/CLAUDE.md");
    const memory = `claude/projects/${encodeProjectFolder(folder)}/memory`;
    await put(`${memory}/MEMORY.md`);
    await put(`${memory}/likes-tabs.md`, "---\nmetadata:\n  type: feedback\n---\nx");
    expect(await found()).toEqual([
      "start work/CLAUDE.md", "start work/app/CLAUDE.md", "start work/app/.claude/rules/always.md", "later work/app/.claude/rules/tests.md",
      "start work/app/CLAUDE.local.md", `start ${memory}/MEMORY.md`, `later ${memory}/likes-tabs.md`, "later work/app/web/CLAUDE.md",
    ]);
  });
  it("survives imports that go in circles", async () => {
    await put("work/app/CLAUDE.md", "@a.md");
    await put("work/app/a.md", "@CLAUDE.md @a.md @missing.md");
    expect(await found()).toEqual(["start work/app/CLAUDE.md", "start work/app/a.md"]);
  });
});

describe("describeContext (#53)", () => {
  const session = async (n: number, extra: readonly object[], loaded: readonly string[]): Promise<void> => {
    const id = `3b9e2f1a-7c4d-4e8b-9a6f-1d2c3e4f5a6${String(n)}`;
    const at = `2099-03-0${String(n)}T09:00:00.000Z`;
    const base = { timestamp: at, cwd: folder, version: "2.1.400" };
    const lines = [
      { ...base, type: "user", uuid: "p1", parentUuid: null, message: { role: "user", content: `Session ${String(n)}` } },
      { ...base, type: "attachment", uuid: "i1", parentUuid: "p1", attachment: { type: "instructions", files: loaded.map((path) => ({ path, content: "12345" })) } },
      { ...base, type: "attachment", uuid: "i2", parentUuid: "i1", attachment: { type: "skill_listing", names: ["used", "idle"], content: "- used: does it\n- idle: does nothing" } },
      { ...base, type: "attachment", uuid: "i3", parentUuid: "i2", attachment: { type: "mcp_instructions_delta", addedNames: ["claude.ai Figma"], addedBlocks: ["12345678"] } },
      { ...base, type: "attachment", uuid: "i4", parentUuid: "i3", attachment: { type: "deferred_tools_delta", addedNames: ["mcp__claude_ai_Figma__get", "mcp__db__query", "WebFetch"] } },
      ...extra.map((e) => ({ ...base, ...e })),
    ];
    await put(`claude/projects/${encodeProjectFolder(folder)}/${id}.jsonl`, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  };
  const tool = (id: string, name: string, input: object): object => ({ type: "assistant", uuid: id, parentUuid: "i4", message: { id, role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
  const context = async (): Promise<WorkspaceContext> => {
    const store = createSessionStore({ folder, displayPath: folder, configFolder: config, dataFolder: null, registry: { read: () => Promise.resolve(new Map()) } });
    const report = await describeContext({
      folder, configFolder: config, records: await store.records(),
      found: await findFiles({ folder, configFolder: config, encode: encodeProjectFolder, home: root }),
      display: (path) => relative(folder, path),
    });
    return decodeWorkspaceContext(JSON.parse(JSON.stringify(report)));
  };

  it("counts what is offered and what is used, and says what is idle", async () => {
    await put("work/app/CLAUDE.md");
    const file = join(folder, "CLAUDE.md");
    await session(1, [tool("t1", "Skill", { skill: "used" }), tool("t2", "mcp__db__query", {}), tool("t3", "Edit", { file_path: file }),
      { type: "user", uuid: "r3", parentUuid: "t3", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t3", content: "ok" }] } }], [file]);
    await session(2, [tool("t1", "mcp__db__query", {})], [file]);
    await session(3, [], [file]);
    const report = await context();
    const row = (name: string): object | undefined => report.capabilities.find((c) => c.name === name);
    expect(report.sessions).toBe(3);
    expect(row("used")).toMatchObject({ kind: "skill", offeredIn: 3, uses: 1, usedIn: 1, chars: "- used: does it".length });
    expect(row("idle")).toMatchObject({ kind: "skill", offeredIn: 3, uses: 0, lastUsedAt: null });
    expect(row("claude_ai_Figma")).toMatchObject({ kind: "server", tools: 1, uses: 0, source: "claude.ai connector" });
    expect(row("db")).toMatchObject({ kind: "server", tools: 1, uses: 2, usedIn: 2 });
    expect(report.hints.map(({ about, title }) => `${about}: ${title}`)).toEqual([
      "tools: claude_ai_Figma is in every session here, but never used", "tools: 1 of 2 skills were never used here",
    ]);
    expect(report.hints[0]?.text).toMatch(/^1 tool, less than 10 tokens at every start\. /);
    expect(report.files.find((f) => f.path === "CLAUDE.md")).toMatchObject({ loadedIn: 3, changedBy: { title: "Session 1" } });
    expect(report.check).toMatchObject({ session: { title: "Session 3" }, notLoaded: [], unexpected: [], changedSince: [] });
  });
  it("counts a call, a hook and an interruption once when a resumed or forked session copied them", async () => {
    const copied = [
      tool("t1", "Bash", { command: "ls" }),
      { type: "user", uuid: "r1", parentUuid: "t1", toolDenialKind: "rule", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "The user doesn't want to proceed with this tool use. The tool use was rejected" }] } },
      { type: "attachment", uuid: "h1", parentUuid: "r1", attachment: { type: "hook_success", hookName: "Stop", content: "ok" } },
    ];
    await session(1, copied, []);
    await session(2, [...copied, tool("t9", "Bash", { command: "pwd" })], []);
    const report = await context();
    expect(report.capabilities.find((c) => c.name === "Bash")).toMatchObject({ uses: 2, usedIn: 1 });
    expect(report.capabilities.find((c) => c.name === "Stop")).toMatchObject({ uses: 1 });
    expect(report.friction.map((f) => f.count)).toEqual([1]);
  });
  it("names no session when the file changed again after Claude's edit", async () => {
    await put("work/app/CLAUDE.md");
    const file = join(folder, "CLAUDE.md");
    await session(1, [tool("t3", "Edit", { file_path: file }),
      { type: "user", uuid: "r3", parentUuid: "t3", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t3", content: "ok" }] } }], [file]);
    await utimes(file, new Date("2099-03-01T09:05:00.000Z"), new Date("2099-03-01T09:05:00.000Z"));
    expect((await context()).files.find((f) => f.path === "CLAUDE.md")?.changedBy).toBeNull();
  });
  it("says when Claude Code loaded something else than nook expects", async () => {
    await put("work/app/CLAUDE.md");
    await put("work/app/other.md");
    await session(1, [], [join(folder, "other.md"), join(folder, "gone.md")]);
    expect((await context()).check).toMatchObject({ notLoaded: ["CLAUDE.md"], unexpected: ["other.md"], changedSince: ["gone.md"] });
  });
});
