import { appendFile, chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeSearchHits, decodeSessionList, parseSessionId, type SessionId } from "@nook/contract";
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
  it("tells a subfolder from a sibling that shares its project folder", async () => {
    await session(1, join(folder, "old"), "Subfolder");
    await session(2, `${folder}-old`, "Sibling");
    const store = open(data);
    expect((await store.list()).map((s) => [s.title, s.folder])).toEqual([["Subfolder", "old"]]);
    expect(await store.read(id(2))).toBeNull();
    const copies = (await readdir(join(data, "backup"), { recursive: true })).filter((f) => f.endsWith(".jsonl"));
    expect(copies.map((f) => f.slice(-42))).toEqual([`${id(1)}.jsonl`]);
  });
  it("tells the workspace itself from a folder that shares its project folder", async () => {
    await session(1, folder, "Main");
    folder = join(root, "a-b");
    await session(2, folder, "Mine");
    await session(3, join(root, "a.b"), "Stranger");
    const store = open();
    expect((await store.list()).map((s) => s.title)).toEqual(["Mine"]);
    expect((await store.records()).map((r) => r.summary.title)).toEqual(["Mine"]);
  });
  it("finds a session whose first lines have no folder yet", async () => {
    const file = await session(1, join(folder, "plans"), "Late");
    const text = await readFile(file, "utf8");
    await writeFile(file, '{"type":"mode","mode":"default"}\n');
    const store = open();
    expect(await store.list()).toEqual([]);
    await appendFile(file, text); // The project folder itself does not change.
    expect((await store.list()).map((s) => s.title)).toEqual(["Late"]);
  });
  it.skipIf(process.getuid?.() === 0)("one unreadable transcript does not hide the others", async () => {
    const plans = join(folder, "plans");
    const locked = await session(1, plans, "Locked");
    await session(2, plans, "Readable");
    await chmod(locked, 0);
    const log = vi.spyOn(console, "error").mockReturnValue(undefined);
    const store = open();
    expect((await store.list()).map((s) => s.title)).toEqual(["Readable"]);
    await store.list();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
  it("answers everyone completely while it looks for the first time", async () => {
    for (let n = 1; n <= 8; n++) await session(n, join(folder, `sub${String(n)}`), `S${String(n)}`);
    const store = open();
    const [a, b, c] = await Promise.all([store.list(), store.list(), store.read(id(8))]);
    expect([a.length, b.length, c?.summary.title]).toEqual([8, 8, "S8"]);
  });
  it("shows a session once when it exists twice, and prefers the live transcript", async () => {
    const file = await session(1, folder, "Moved");
    const store = open(data);
    await store.list();
    const text = await readFile(file, "utf8");
    await rm(file);
    const copy = await session(1, join(folder, "plans"), "Moved");
    await writeFile(copy, text.replaceAll(folder, join(folder, "plans")));
    expect((await store.list()).map((s) => [s.state, s.folder])).toEqual([["ended", "plans"]]);
    expect((await store.read(id(1)))?.summary.state).toBe("ended");
    expect(store.stamps().get(id(1))).not.toBe("archived");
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

describe("search (#11)", () => {
  const found = async (store: WorkspaceStore, query: string): Promise<readonly (readonly [string, string])[]> => {
    const hits = decodeSearchHits(JSON.parse(JSON.stringify(await store.search(query))));
    return hits.map((h) => [h.id.slice(-1), h.snippet.map((p) => (p.hit ? `<${p.text}>` : p.text)).join("")]);
  };
  it("finds words in conversations, also in subfolders and in deleted sessions", async () => {
    const gone = await session(1, folder, "Ferry times [to] Cacilhas");
    await session(2, join(folder, "plans"), "The ferry is cheaper");
    const store = open(data);
    await store.list();
    await rm(gone);
    expect([...await found(store, "ferry")].sort()).toEqual([["1", "<Ferry> times [to] Cacilhas"], ["2", "The <ferry> is cheaper"]]);
    expect(await found(store, "cacil")).toEqual([["1", "Ferry times [to] <Cacilhas>"]]); // While you type.
    expect(await found(store, "ferry cheaper")).toHaveLength(1);
  });
  it("does not let one long session push the others out", async () => {
    await session(1, folder, "ferry ferry ferry", Array.from({ length: 300 }, () => "cli"));
    await session(2, folder, `One ferry in a much longer message ${"about something else ".repeat(20)}`);
    const store = open(data);
    await store.list();
    expect(await found(store, "ferry")).toHaveLength(2);
  });
  it("never finds sessions of another workspace", async () => {
    const other = join(root, "elsewhere");
    await mkdir(other);
    await session(1, folder, "Our ferry");
    await session(2, other, "Their ferry");
    const theirs = createWorkspaceStore({ folder: other, display: (p) => p, configFolder: config, dataFolder: data, registry: { read: () => Promise.resolve(new Map()) } });
    await theirs.list();
    const ours = open(data);
    await ours.list();
    expect((await found(ours, "ferry")).map(([id]) => id)).toEqual(["1"]);
    expect((await found(theirs, "ferry")).map(([id]) => id)).toEqual(["2"]);
    await theirs.close();
  });
  it("keeps the match in sight next to very long words", async () => {
    await session(1, folder, `${"x".repeat(300)} ferry ${"y".repeat(300)}`);
    const store = open(data);
    await store.list();
    expect(await found(store, "ferry")).toEqual([["1", `…${"x".repeat(23)} <ferry> ${"y".repeat(119)}…`]]);
  });
  it("takes any text as words, not as a query language", async () => {
    await session(1, folder, "Plain words");
    const store = open(data);
    await store.list();
    for (const query of ["", "  ", '"', "*", "AND", "plain OR", "NEAR(", "text:plain", "'; DROP TABLE session; --"]) expect(await found(store, query), query).toEqual([]);
    expect(await found(open(null), "plain")).toEqual([]);
  });
});

it("lists whether Claude works or waits (#57)", async () => {
  await session(1, folder, "Main");
  let status: "busy" | "idle" = "busy";
  const store = createWorkspaceStore({
    folder, display: (path) => path, configFolder: config, dataFolder: null,
    registry: { read: () => Promise.resolve(new Map([[id(1), { pid: 1, status, startedAt: "2026-03-02T09:00:00.000Z", folder }]])) },
  });
  opened.push(store);
  const listed = async (): Promise<unknown> => decodeSessionList(JSON.parse(JSON.stringify(await store.list())))[0]?.status;
  expect(await listed()).toBe("busy");
  status = "idle";
  expect(await listed()).toBe("idle");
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
