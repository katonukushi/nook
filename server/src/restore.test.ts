import { appendFile, chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseSessionId, type SessionId, type SessionProcess } from "@nook/contract";
import { restoreSession } from "./restore.ts";
import { createSessionStore, encodeProjectFolder, type SessionStore } from "./sessions/store.ts";

const FOLDER = "/Users/demo/workspaces/traveling";
const ID = parseSessionId("3b9e2f1a-7c4d-4e8b-9a6f-1d2c3e4f5a6b");
const TEXT = `${JSON.stringify({ type: "user", uuid: "p1", parentUuid: null, timestamp: "2026-03-02T09:00:00.000Z", message: { role: "user", content: "Plan" } })}\n`;
let root: string;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "nook-restore-")); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

it("puts a deleted transcript back, once, and never over an existing one (#17)", async () => {
  const [config, data] = [join(root, "claude"), join(root, "data")];
  const dir = join(config, "projects", encodeProjectFolder(FOLDER));
  const file = join(dir, `${ID}.jsonl`);
  await mkdir(dir, { recursive: true });
  await writeFile(file, TEXT);
  const store = createSessionStore({ folder: FOLDER, displayPath: FOLDER, configFolder: config, dataFolder: data, registry: { read: () => Promise.resolve(new Map()) } });
  await store.list();
  await rm(dir, { recursive: true });
  expect((await store.read(ID))?.restoreCommand).toBe(`nook restore ${ID}`);

  expect(await restoreSession(ID, data, config)).toEqual({ ok: true, workspace: FOLDER });
  expect(await readFile(file, "utf8")).toBe(TEXT);
  expect((await store.read(ID))?.summary.state).toBe("ended");
  await store.close();

  // A transcript cut to nothing is as good as gone: the session stays listed and can come back.
  await writeFile(file, "");
  const again = createSessionStore({ folder: FOLDER, displayPath: FOLDER, configFolder: config, dataFolder: data, registry: { read: () => Promise.resolve(new Map()) } });
  expect((await again.list()).map((s) => s.state)).toEqual(["archived"]);
  expect((await again.read(ID))?.restoreCommand).toBe(`nook restore ${ID}`);
  await again.close();
  expect(await restoreSession(ID, data, config)).toEqual({ ok: true, workspace: FOLDER });
  expect(await readFile(file, "utf8")).toBe(TEXT);

  await writeFile(file, "newer");
  expect(await restoreSession(ID, data, config)).toMatchObject({ ok: false });
  expect(await readFile(file, "utf8")).toBe("newer");
  expect(await restoreSession(parseSessionId("9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"), data, config)).toEqual({
    ok: false, error: "session 9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d is not in nook's backup",
  });
});

describe("subagents (#56)", () => {
  const process: SessionProcess = { pid: 1, status: "busy", startedAt: "2026-03-02T09:00:00.000Z", folder: FOLDER };
  let running: ReadonlyMap<SessionId, SessionProcess>;
  let paths: { config: string; data: string; dir: string; subagents: string };
  const open = (backupEveryMs = 0): SessionStore => createSessionStore({
    folder: FOLDER, displayPath: FOLDER, configFolder: paths.config, dataFolder: paths.data, backupEveryMs, registry: { read: () => Promise.resolve(running) },
  });
  /** The copies, wherever the backup keeps them. */
  const copies = async (): Promise<readonly string[]> =>
    (await readdir(join(paths.data, "backup"), { recursive: true })).filter((name) => name.includes("agent-")).sort();
  beforeEach(async () => {
    running = new Map();
    const [config, data] = [join(root, "claude"), join(root, "data")];
    const dir = join(config, "projects", encodeProjectFolder(FOLDER));
    paths = { config, data, dir, subagents: join(dir, ID, "subagents") };
    await mkdir(paths.subagents, { recursive: true });
    await writeFile(join(dir, `${ID}.jsonl`), TEXT);
    await writeFile(join(paths.subagents, "agent-a1.jsonl"), '{"n":1}\n');
    await writeFile(join(paths.subagents, "agent-a1.meta.json"), '{"agentType":"Explore"}');
  });

  it("come back with their session byte for byte", async () => {
    const store = open();
    await store.list();
    await store.close();
    await rm(paths.dir, { recursive: true });
    expect(await restoreSession(ID, paths.data, paths.config)).toEqual({ ok: true, workspace: FOLDER });
    expect((await readdir(paths.subagents)).sort()).toEqual(["agent-a1.jsonl", "agent-a1.meta.json"]);
    expect(await readFile(join(paths.subagents, "agent-a1.jsonl"), "utf8")).toBe('{"n":1}\n');
    expect(await readFile(join(paths.subagents, "agent-a1.meta.json"), "utf8")).toBe('{"agentType":"Explore"}');
  });
  it("never replace a file that is there", async () => {
    const store = open();
    await store.list();
    await store.close();
    await rm(join(paths.dir, `${ID}.jsonl`));
    await writeFile(join(paths.subagents, "agent-a1.jsonl"), "newer");
    expect(await restoreSession(ID, paths.data, paths.config)).toMatchObject({ ok: true });
    expect(await readFile(join(paths.subagents, "agent-a1.jsonl"), "utf8")).toBe("newer");
  });
  it("are copied while they work, although the session itself does not change", async () => {
    running = new Map([[ID, process]]);
    const store = open();
    await store.list();
    await appendFile(join(paths.subagents, "agent-a1.jsonl"), '{"n":2}\n{"half');
    await store.list();
    const copy = (await copies()).find((name) => name.endsWith("agent-a1.jsonl")) ?? "";
    expect(await readFile(join(paths.data, "backup", copy), "utf8")).toBe('{"n":1}\n{"n":2}\n');
    await store.close();
  });
  it("are copied once more when nook stops", async () => {
    running = new Map([[ID, process]]);
    const store = open(60_000);
    await store.list();
    await appendFile(join(paths.subagents, "agent-a1.jsonl"), '{"n":2}\n');
    await store.list();
    await store.close();
    const copy = (await copies()).find((name) => name.endsWith("agent-a1.jsonl")) ?? "";
    expect(await readFile(join(paths.data, "backup", copy), "utf8")).toBe('{"n":1}\n{"n":2}\n');
  });
  it("are copied when they go on after their session ended, at the latest when nook stops (#69)", async () => {
    const copied = async (): Promise<string> => await readFile(join(paths.data, "backup", (await copies()).find((name) => name.endsWith("agent-a1.jsonl")) ?? ""), "utf8");
    const file = join(paths.subagents, "agent-a1.jsonl");
    const store = open();
    await store.list();
    await appendFile(file, '{"n":2}\n');
    await store.list();
    expect(await copied()).toBe('{"n":1}\n{"n":2}\n');
    await store.close();
    const slow = open(60_000);
    await slow.list();
    expect(slow.behind()).toEqual({ waiting: 1, failed: 0 }); // It wrote a moment ago, so there may be more.
    await appendFile(file, '{"n":3}\n');
    await slow.close();
    expect(await copied()).toBe('{"n":1}\n{"n":2}\n{"n":3}\n');
  });
  it("are copied when nook stops, also after a long silence (#69)", async () => {
    const file = join(paths.subagents, "agent-a1.jsonl");
    const old = new Date(Date.now() - 11 * 60_000);
    for (const name of ["agent-a1.jsonl", "agent-a1.meta.json"]) await utimes(join(paths.subagents, name), old, old);
    const store = open(60_000);
    await store.list();
    await appendFile(file, '{"n":2}\n');
    await store.close();
    const copy = (await copies()).find((name) => name.endsWith("agent-a1.jsonl")) ?? "";
    expect(await readFile(join(paths.data, "backup", copy), "utf8")).toBe('{"n":1}\n{"n":2}\n');
  });
  it("do not wait for a file dated in the future", async () => {
    const ahead = new Date(Date.now() + 86_400_000);
    for (const name of ["agent-a1.jsonl", "agent-a1.meta.json"]) await utimes(join(paths.subagents, name), ahead, ahead);
    const store = open(60_000);
    await store.list();
    expect(store.behind()).toEqual({ waiting: 0, failed: 0 });
    await store.close();
  });
  it("do not bring in what a link points to (#69)", async () => {
    await writeFile(join(root, "private.txt"), "secret\n");
    await symlink(join(root, "private.txt"), join(paths.subagents, "agent-b2.jsonl"));
    const store = open();
    await store.list();
    await store.close();
    expect((await copies()).filter((name) => name.includes("agent-b2"))).toEqual([]);
  });
  it.skipIf(globalThis.process.getuid?.() === 0)("count as a failed copy when their folder cannot be listed (#69)", async () => {
    await chmod(paths.subagents, 0o000);
    const log = vi.spyOn(console, "error").mockReturnValue(undefined);
    const store = open();
    await store.list();
    expect(store.behind().failed).toBe(1);
    log.mockRestore();
    await chmod(paths.subagents, 0o700);
    await store.list();
    expect(store.behind().failed).toBe(0);
    await store.close();
  });
  it("keep the old copy when the history changed, and restore the new one", async () => {
    const first = open();
    await first.list();
    await first.close();
    await writeFile(join(paths.subagents, "agent-a1.jsonl"), '{"other":1}\n');
    const second = open();
    await second.list();
    await second.close();
    expect((await copies()).filter((name) => name.includes("agent-a1.jsonl"))).toHaveLength(2);
    await rm(paths.dir, { recursive: true });
    await restoreSession(ID, paths.data, paths.config);
    expect((await readdir(paths.subagents)).sort()).toEqual(["agent-a1.jsonl", "agent-a1.meta.json"]);
    expect(await readFile(join(paths.subagents, "agent-a1.jsonl"), "utf8")).toBe('{"other":1}\n');
  });
  it.skipIf(globalThis.process.getuid?.() === 0)("count as a failed copy when they cannot be read, and are tried again", async () => {
    const file = join(paths.subagents, "agent-a1.jsonl");
    await chmod(file, 0o000);
    const log = vi.spyOn(console, "error").mockReturnValue(undefined);
    const store = open();
    expect(await store.list()).toHaveLength(1);
    expect(store.behind().failed).toBe(1);
    expect(await store.records()).toHaveLength(1); // The settings and the context view still work.
    log.mockRestore();
    await chmod(file, 0o600);
    await store.list();
    expect(store.behind().failed).toBe(0);
    await store.close();
  });
});
