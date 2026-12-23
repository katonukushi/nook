import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decodeNookSettings, type NookSettings } from "@nook/contract";
import { describeSettings } from "./settings.ts";
import { encodeProjectFolder } from "./sessions/store.ts";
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
  const store = createWorkspaceStore({ folder, display: (p) => p, configFolder, dataFolder, registry: { read: () => Promise.resolve(new Map()) } });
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
      configFolder: "~/claude", configured: false, projectFolder: `~/claude/projects/${encodeProjectFolder(folder)}`, transcripts: 1, registryFolder: "~/claude/sessions",
      backup: { folder: "~/data", workspaces: 2, sessions: 2 },
    });
    expect(s.backup?.bytes).toBeGreaterThan(300);
    expect((await settings(false)).backup).toBeNull();
  });
  it("counts the lines nook did not understand by kind, without their content", async () => {
    const { health } = await settings();
    expect(health).toEqual({ claudeVersion: "2.1.357", lines: 3, sessions: 2, kinds: [{ kind: "brand-new", count: 2 }, { kind: "not JSON", count: 1 }] });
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
    await put("managed.json", '{"cleanupPeriodDays": 7}');
    expect((await settings()).cleanup).toEqual({ days: 7, source: "~/managed.json" });
  });
});
