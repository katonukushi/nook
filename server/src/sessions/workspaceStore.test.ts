import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decodeSessionList, parseSessionId, type SessionId } from "@nook/contract";
import { encodeProjectFolder } from "./store.ts";
import { createWorkspaceStore, type WorkspaceStore } from "./workspaceStore.ts";

const id = (n: number): SessionId => parseSessionId(`3b9e2f1a-7c4d-4e8b-9a6f-${String(n).padStart(12, "0")}`);
let root: string;
let folder: string;
let config: string;
let data: string;
const opened: WorkspaceStore[] = [];

const open = (dataFolder: string | null = null): WorkspaceStore => {
  const store = createWorkspaceStore({
    folder, display: (path) => path, configFolder: config, dataFolder, registry: { read: () => Promise.resolve(new Map()) },
  });
  opened.push(store);
  return store;
};
/** A session started in `cwd`; `entrypoints` has one prompt each. */
const session = async (n: number, cwd: string, title: string, entrypoints: readonly string[] = ["cli"]): Promise<string> => {
  const dir = join(config, "projects", encodeProjectFolder(cwd));
  await mkdir(dir, { recursive: true });
  const lines = entrypoints.map((entrypoint, i) => JSON.stringify({
    type: "user", uuid: `p${String(i)}`, parentUuid: i === 0 ? null : `p${String(i - 1)}`, cwd, entrypoint,
    timestamp: `2026-03-02T09:0${String(n)}:0${String(i)}.000Z`, message: { role: "user", content: title },
  }));
  const file = join(dir, `${id(n)}.jsonl`);
  await writeFile(file, `${lines.join("\n")}\n`);
  return file;
};

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "nook-workspace-")));
  folder = join(root, "traveling");
  config = join(root, "claude");
  data = join(root, "data");
  await mkdir(folder);
});
afterEach(async () => {
  for (const store of opened.splice(0)) await store.close();
  await rm(root, { recursive: true, force: true });
});

describe("sessions started in a subfolder (#46)", () => {
  it("lists them with their folder and resumes them there", async () => {
    await session(1, folder, "Main");
    await session(2, join(folder, "plans"), "Plans");
    await session(3, join(folder, "plans", "2026"), "Deep");
    const store = open();
    const list = decodeSessionList(JSON.parse(JSON.stringify(await store.list())));
    expect(list.map((s) => [s.title, s.folder])).toEqual([["Deep", "plans/2026"], ["Plans", "plans"], ["Main", null]]);
    expect((await store.read(id(2)))?.resumeCommand).toBe(`cd ${folder}/plans && claude --resume ${id(2)}`);
    expect([...store.stamps().keys()].sort()).toEqual([id(1), id(2), id(3)]);
  });
  it("leaves out siblings that only share the start of the name", async () => {
    await session(1, folder, "Main");
    await session(2, `${folder}-old`, "Sibling");
    await session(3, join(root, "traveling.plans"), "Same encoded prefix");
    expect((await open().list()).map((s) => s.title)).toEqual(["Main"]);
  });
  it("leaves out a repository of its own, but not a worktree of this one", async () => {
    await mkdir(join(folder, "tool", ".git"), { recursive: true });
    await mkdir(join(folder, "tree"), { recursive: true });
    await writeFile(join(folder, "tree", ".git"), "gitdir: ../.git/worktrees/tree\n");
    await session(1, join(folder, "tool", "src"), "Another project");
    await session(2, join(folder, "tree"), "Worktree");
    expect((await open().list()).map((s) => s.title)).toEqual(["Worktree"]);
  });
  it("notices a subfolder's first session while nook runs", async () => {
    const store = open();
    expect(await store.list()).toEqual([]);
    await session(1, join(folder, "plans"), "New");
    expect((await store.list()).map((s) => s.title)).toEqual(["New"]);
  });
  it("keeps them from the backup when Claude Code has deleted the whole project folder", async () => {
    await session(1, join(folder, "plans"), "Plans");
    await open(data).list();
    await rm(join(config, "projects"), { recursive: true });
    const again = open(data);
    expect((await again.list()).map((s) => [s.title, s.state, s.folder])).toEqual([["Plans", "archived", "plans"]]);
    expect((await again.read(id(1)))?.restoreCommand).toBe(`nook restore ${id(1)}`);
  });
});

describe("headless sessions", () => {
  it("are marked, until you go on with one in the terminal", async () => {
    await session(1, folder, "Script", ["sdk-cli"]);
    await session(2, folder, "Taken over", ["sdk-cli", "cli"]);
    await session(3, folder, "Mine");
    expect((await open().list()).map((s) => [s.title, s.headless])).toEqual([["Mine", false], ["Taken over", false], ["Script", true]]);
  });
  it("stay marked in the backup", async () => {
    const file = await session(1, folder, "Script", ["sdk-cli"]);
    const store = open(data);
    await store.list();
    await rm(file);
    const [archived] = await store.list();
    expect([archived?.state, archived?.headless]).toEqual(["archived", true]);
    expect((await store.read(id(1)))?.summary.headless).toBe(true);
  });
});
