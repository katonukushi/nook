import { appendFile, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeProjectFolder } from "../sessions/store.ts";
import { createEverywhere, type Everywhere } from "./everywhere.ts";

let dir: string;
let everywhere: Everywhere;
let count = 0;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "nook-everywhere-")));
  everywhere = createEverywhere({ configFolder: join(dir, "claude"), display: (path) => path.replace(dir, "~") });
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

type Line = Record<string, unknown>;
const AT = "2026-12-20T10:00:00.000Z";
const jsonl = (lines: readonly Line[]): string => lines.map((line) => `${JSON.stringify(line)}\n`).join("");
const call = (name: string, input: Line = {}, at = AT): Line => ({ type: "assistant", uuid: `c${String(count++)}`, timestamp: at, message: { role: "assistant", content: [{ type: "tool_use", id: `t${String(count)}`, name, input }] } });
const offers = (skills: readonly string[], servers: readonly string[]): readonly Line[] => [
  { type: "attachment", uuid: "a1", timestamp: AT, attachment: { type: "instructions", files: [] } },
  { type: "attachment", uuid: "a2", timestamp: AT, attachment: { type: "skill_listing", names: skills, content: skills.map((s) => `- ${s}: what it does`).join("\n") } },
  { type: "attachment", uuid: "a3", timestamp: AT, attachment: { type: "deferred_tools_delta", addedNames: servers.map((s) => `mcp__${s}__look`) } },
];

/** A session in `~/<name>`; the folder exists unless `gone`. */
async function session(name: string, lines: readonly Line[], options: { readonly gone?: boolean; readonly subagent?: readonly Line[] } = {}): Promise<string> {
  const folder = join(dir, name);
  if (options.gone !== true) await mkdir(folder, { recursive: true });
  const project = join(dir, "claude", "projects", encodeProjectFolder(folder));
  const id = `3b9e2f1a-7c4d-4e8b-9a6f-${String(count++).padStart(12, "0")}`;
  await mkdir(project, { recursive: true });
  const file = join(project, `${id}.jsonl`);
  await writeFile(file, jsonl([
    { type: "user", uuid: "u1", timestamp: AT, cwd: folder, message: { role: "user", content: "hi" } }, ...lines,
    { type: "assistant", uuid: "r1", timestamp: AT, message: { role: "assistant", content: [{ type: "text", text: "hello" }] } },
  ]));
  if (options.subagent !== undefined) {
    await mkdir(join(project, id, "subagents"), { recursive: true });
    await writeFile(join(project, id, "subagents", "agent-1.jsonl"), jsonl(options.subagent));
  }
  return file;
}

describe("all workspaces", () => {
  it("says in how many workspaces something is in context, and where it is used", async () => {
    await session("traveling", [...offers(["plan"], ["github", "maps"]), call("mcp__maps__look"), call("mcp__maps__look"), call("Skill", { skill: "plan" })]);
    await session("budget", [...offers(["plan"], ["github"])], { subagent: [call("Skill", { skill: "plan" })] });
    const found = await everywhere.read();
    expect(found).toMatchObject({ workspaces: 2, sessions: 2 });
    expect(found.capabilities.map(({ kind, name, inContext, uses, usedIn }) => ({ kind, name, inContext, uses, usedIn }))).toEqual([
      { kind: "server", name: "github", inContext: 2, uses: 0, usedIn: [] },
      { kind: "server", name: "maps", inContext: 1, uses: 2, usedIn: ["~/traveling"] },
      { kind: "skill", name: "plan", inContext: 2, uses: 2, usedIn: ["~/budget", "~/traveling"] },
    ]);
  });

  it("counts a call once when a resumed or forked session copied it", async () => {
    const copied = [...offers(["plan"], ["maps"]), call("mcp__maps__look"), { type: "user", uuid: "typed", timestamp: AT, message: { role: "user", content: "<command-name>/plan</command-name>" } }];
    await session("traveling", copied);
    await session("traveling", [...copied, call("mcp__maps__look")]);
    expect((await everywhere.read()).capabilities).toMatchObject([{ name: "maps", uses: 2 }, { name: "plan", uses: 1 }]);
  });

  it("counts every use without an id, in every file", async () => {
    const bare: Line = { type: "assistant", timestamp: AT, message: { role: "assistant", content: [{ type: "tool_use", name: "mcp__maps__look", input: {} }] } };
    await session("traveling", [...offers([], ["maps"]), bare]);
    await session("budget", [...offers([], ["maps"]), bare]);
    expect((await everywhere.read()).capabilities[0]?.uses).toBe(2);
  });

  it("goes by the newest session of each workspace: what is turned off already is not in context", async () => {
    await session("traveling", offers([], ["github"]));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    await session("traveling", offers([], ["maps"]));
    expect((await everywhere.read()).capabilities.map((c) => c.name)).toEqual(["maps"]);
  });

  it("counts what a deleted folder used, but not the folder", async () => {
    await session("old", [...offers([], ["maps"]), call("mcp__maps__look")], { gone: true });
    await session("traveling", offers([], ["maps"]));
    const found = await everywhere.read();
    expect(found).toMatchObject({ workspaces: 1, sessions: 1 });
    expect(found.capabilities).toMatchObject([{ name: "maps", inContext: 1, uses: 1, usedIn: ["~/old"] }]);
  });

  it("reads what a session wrote since the last look, also when a line was only half there", async () => {
    const file = await session("traveling", offers([], ["maps"]));
    expect((await everywhere.read()).capabilities[0]?.uses).toBe(0);
    const line = JSON.stringify(call("mcp__maps__look", { place: "Belém" }));
    await appendFile(file, line.slice(0, 40));
    expect((await everywhere.read()).capabilities[0]?.uses).toBe(0);
    await appendFile(file, `${line.slice(40)}\n`);
    expect((await everywhere.read()).capabilities[0]?.uses).toBe(1);
    expect((await everywhere.read()).capabilities[0]?.uses).toBe(1);
  });

  it("points at what several workspaces load and none uses, once there are enough sessions", async () => {
    await session("traveling", offers(["pack"], ["github"]));
    await session("budget", offers(["pack"], ["github"]));
    expect((await everywhere.read()).hints).toEqual([]);
    await session("budget", offers(["pack"], ["github"]));
    expect((await everywhere.read()).hints.map((h) => h.title)).toEqual(["github is in context in 2 workspaces, but used in none", "/pack is in context in 2 workspaces, but used in none"]);
  });

  it("is empty without any transcript, and skips what it cannot read", async () => {
    expect(await everywhere.read()).toEqual({ workspaces: 0, sessions: 0, capabilities: [], hints: [] });
    const file = await session("traveling", offers([], ["maps"]));
    await appendFile(file, "not json\n\n[1]\n");
    expect((await everywhere.read()).workspaces).toBe(1);
  });
});
