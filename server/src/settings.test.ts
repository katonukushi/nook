import { appendFile, chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeNookSettings, parseSessionId, type NookSettings, type SessionProcess } from "@nook/contract";
import { describeSettings } from "./settings.ts";
import { encodeProjectFolder } from "./sessions/store.ts";
import { VERSION } from "./version.ts";
import { createWorkspaceStore } from "./sessions/workspaceStore.ts";

let root: string;
let folder: string;
const put = async (path: string, content: string): Promise<void> => {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
};
const settings = async (backup = true): Promise<NookSettings> => {
  const configFolder = join(root, "claude");
  const dataFolder = backup ? join(root, "data") : null;
  const store = createWorkspaceStore({ folder, display: (p) => p, configFolder, dataFolder, registry: { read: () => Promise.resolve(new Map()) }, cleanupDays: () => Promise.resolve(30) });
  await store.list();
  const result = await describeSettings({
    folder, configFolder, configured: false, dataFolder, store, display: (p) => p.replace(root, "~"), managedFile: join(root, "managed.json"),
  });
  await store.close();
  return decodeNookSettings(JSON.parse(JSON.stringify(result)));
};

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "nook-settings-")));
  folder = join(root, "ws");
  await mkdir(folder);
  const line = (cwd: string, extra: object): string => `${JSON.stringify({ timestamp: "2026-03-02T09:00:00.000Z", cwd, version: "2.1.357", ...extra })}\n`;
  const prompt = (cwd: string): string => line(cwd, { type: "user", uuid: "p1", parentUuid: null, message: { role: "user", content: "Private words" } });
  await put(`claude/projects/${encodeProjectFolder(folder)}/3b9e2f1a-7c4d-4e8b-9a6f-000000000001.jsonl`, `${prompt(folder)}${line(folder, { type: "mode" })}${line(folder, { type: "brand-new", secret: "x" })}{broken\n`);
  await put(`claude/projects/${encodeProjectFolder(join(folder, "plans"))}/3b9e2f1a-7c4d-4e8b-9a6f-000000000002.jsonl`, prompt(join(folder, "plans")) + line(folder, { type: "brand-new" }));
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

describe("settings (#48)", () => {
  it("says where nook reads and what is backed up", async () => {
    const s = await settings();
    expect(s).toMatchObject({
      version: VERSION, configFolder: "~/claude", configured: false, projectFolder: `~/claude/projects/${encodeProjectFolder(folder)}`, transcripts: 1, registryFolder: "~/claude/sessions",
      backup: { folder: "~/data", workspaces: 2, sessions: 2, waiting: 0, failed: 0 },
    });
    expect(s.backup?.bytes).toBeGreaterThan(300);
    expect((await settings(false)).backup).toBeNull();
  });
  it.skipIf(process.getuid?.() === 0)("does not claim a copy is current when it failed or waits", async () => {
    const configFolder = join(root, "claude");
    const dataFolder = join(root, "data");
    const id = parseSessionId("3b9e2f1a-7c4d-4e8b-9a6f-000000000001");
    let running = false;
    const process: SessionProcess = { pid: 1, status: "busy", startedAt: "2026-03-02T09:00:00.000Z", folder };
    const store = createWorkspaceStore({ folder, display: (p) => p, configFolder, dataFolder, registry: { read: () => Promise.resolve(new Map(running ? [[id, process]] : [])) } });
    const backup = async (): Promise<NookSettings["backup"]> => (await describeSettings({ folder, configFolder, configured: false, dataFolder, store, display: (p) => p })).backup;
    expect(await backup()).toMatchObject({ sessions: 2, waiting: 0, failed: 0 });

    const file = join(configFolder, "projects", encodeProjectFolder(folder), `${id}.jsonl`);
    const next = (n: number): string => `${JSON.stringify({ type: "user", uuid: `q${String(n)}`, parentUuid: "p1", message: { role: "user", content: "More" } })}\n`;
    running = true;
    await appendFile(file, next(1));
    expect(await backup()).toMatchObject({ sessions: 2, waiting: 1, failed: 0 });

    running = false;
    const copies = (await readdir(join(dataFolder, "backup"), { recursive: true })).filter((name) => name.endsWith(`${id}.jsonl`));
    const copy = join(dataFolder, "backup", copies[0] ?? "");
    await chmod(copy, 0o400);
    const log = vi.spyOn(console, "error").mockReturnValue(undefined);
    expect(await backup()).toMatchObject({ sessions: 2, waiting: 0, failed: 1 });
    log.mockRestore();
    await chmod(copy, 0o600);
    await store.close();
  });
  it("lists the sessions that Claude Code deletes within a week, the first to go first (#10)", async () => {
    expect((await settings()).leaving).toEqual([]);
    const day = 24 * 60 * 60 * 1000;
    const age = async (of: string, id: number, days: number): Promise<void> => {
      const at = new Date(Date.now() - days * day);
      await utimes(join(root, "claude", "projects", encodeProjectFolder(of), `3b9e2f1a-7c4d-4e8b-9a6f-00000000000${String(id)}.jsonl`), at, at);
    };
    await age(folder, 1, 22);
    expect((await settings()).leaving).toEqual([]);
    await age(folder, 1, 24);
    await age(join(folder, "plans"), 2, 31);
    expect((await settings()).leaving).toMatchObject([{ id: "3b9e2f1a-7c4d-4e8b-9a6f-000000000002", copied: true }, { id: "3b9e2f1a-7c4d-4e8b-9a6f-000000000001", copied: true }]);
    expect((await settings(false)).leaving.map((s) => s.copied)).toEqual([false, false]);
  });
  it.skipIf(process.getuid?.() === 0)("does not call a session copied when one of its subagents is not, and lists it first (#10)", async () => {
    const day = 24 * 60 * 60 * 1000;
    const project = join(root, "claude", "projects", encodeProjectFolder(folder));
    const at = new Date(Date.now() - 24 * day);
    const older = new Date(Date.now() - 29 * day);
    const id = "3b9e2f1a-7c4d-4e8b-9a6f-000000000001";
    await utimes(join(project, `${id}.jsonl`), at, at);
    await utimes(join(root, "claude", "projects", encodeProjectFolder(join(folder, "plans")), "3b9e2f1a-7c4d-4e8b-9a6f-000000000002.jsonl"), older, older);
    await mkdir(join(project, id, "subagents"), { recursive: true });
    await writeFile(join(project, id, "subagents", "agent-a.jsonl"), "{}\n");
    await chmod(join(project, id, "subagents", "agent-a.jsonl"), 0o000);
    const log = vi.spyOn(console, "error").mockReturnValue(undefined);
    const { leaving, backup } = await settings();
    log.mockRestore();
    expect(leaving.map((s) => s.copied)).toEqual([false, true]);
    expect(backup?.failed).toBe(1);
  });
  it("goes by the setting of the folder a session was started in, and counts a session in two folders once", async () => {
    const store = createWorkspaceStore({
      folder, display: (p) => p, configFolder: join(root, "claude"), dataFolder: null, registry: { read: () => Promise.resolve(new Map()) },
      cleanupDays: (of) => Promise.resolve(of === folder ? 30 : 10),
    });
    const until = (await store.allRecords()).map(({ summary, kept }) => [summary.folder, Math.round((Date.parse(kept.transcriptUntil ?? "") - Date.now()) / 86_400_000)]);
    expect(Object.fromEntries(until)).toEqual({ null: 30, plans: 10 });
    const projects = join(root, "claude", "projects");
    const name = "3b9e2f1a-7c4d-4e8b-9a6f-000000000001.jsonl";
    await writeFile(join(projects, encodeProjectFolder(join(folder, "plans")), name), await readFile(join(projects, encodeProjectFolder(folder), name)));
    expect(await store.allRecords()).toHaveLength(2);
    await store.close();
  });
  it("counts the lines nook did not understand by kind, without their content", async () => {
    const { health } = await settings();
    expect(health).toEqual({ claudeVersion: "2.1.357", lines: 3, sessions: 2, kinds: [{ kind: "brand-new", count: 2 }, { kind: "not JSON", count: 1 }] });
  });
  it("reads local settings from the root of the repository, shared ones from the folder", async () => {
    await mkdir(join(root, ".git"));
    await put(".claude/settings.json", '{"cleanupPeriodDays": 9}');
    expect((await settings()).cleanup).toEqual({ days: 30, source: null });
    await put(".claude/settings.local.json", '{"cleanupPeriodDays": 7}');
    expect((await settings()).cleanup).toEqual({ days: 7, source: "~/.claude/settings.local.json" });
    await put("ws/.claude/settings.local.json", '{"cleanupPeriodDays": 5}'); // Left there by an older version: the root wins.
    expect((await settings()).cleanup.days).toBe(7);
  });
  it("finds how long Claude Code keeps transcripts, and which file says so", async () => {
    expect((await settings()).cleanup).toEqual({ days: 30, source: null });
    await put("claude/settings.json", '{"cleanupPeriodDays": 90}');
    expect((await settings()).cleanup).toEqual({ days: 90, source: "~/claude/settings.json" });
    await put("ws/.claude/settings.json", '{"cleanupPeriodDays": 60}');
    await put("ws/.claude/settings.local.json", "{broken");
    expect((await settings()).cleanup).toEqual({ days: 60, source: "~/ws/.claude/settings.json" });
    await put("ws/.claude/settings.local.json", '{"cleanupPeriodDays": 0}'); // Not valid for Claude Code.
    expect((await settings()).cleanup.days).toBe(60);
    await put("ws/.claude/settings.local.json", '{"cleanupPeriodDays": 30.5}'); // Whole days only.
    expect((await settings()).cleanup.days).toBe(60);
    await put("managed.json", '{"cleanupPeriodDays": 7}');
    expect((await settings()).cleanup).toEqual({ days: 7, source: "~/managed.json" });
  });
});
