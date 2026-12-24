import { appendFile, mkdtemp, mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeSessionDetail, decodeSessionList, parseSessionId } from "@nook/contract";
import { parseSession } from "./parse.ts";
import { createRegistry } from "./registry.ts";
import { claudeConfigFolder, createSessionStore, doingOf, encodeProjectFolder } from "./store.ts";

const FOLDER = "/Users/demo/workspaces/traveling";
const ID = parseSessionId("3b9e2f1a-7c4d-4e8b-9a6f-1d2c3e4f5a6b");
const OTHER = parseSessionId("9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d");
const fixture = (): Promise<string> => readFile(new URL("fixtures/session.jsonl", import.meta.url), "utf8");

const line = (value: unknown): string => `${JSON.stringify(value)}\n`;
const prompt = (uuid: string, text: string, parentUuid: string | null = null, timestamp = "2026-03-02T09:00:00.000Z"): string =>
  line({ type: "user", uuid, parentUuid, isSidechain: false, timestamp, message: { role: "user", content: text } });

describe("parseSession (docs/session-format.md)", () => {
  it("turns the visible branch into contract messages", async () => {
    const parsed = parseSession(await fixture(), FOLDER);
    expect(parsed.messages).toEqual([
      { kind: "user", id: "e01", text: "Plan a 3-day trip to Lisbon in March.", at: "2026-03-01T10:01:00.000Z" },
      { kind: "assistant", id: "e04", text: "Let me check your notes first." },
      {
        kind: "activity", id: "e05-steps", steps: [
          { kind: "read", path: "notes.md", blocked: null },
          { kind: "edit", path: "plan.md", blocked: null, diff: [
            { kind: "context", text: "# Lisbon" },
            { kind: "remove", text: "Day 1: TBD" },
            { kind: "add", text: "Day 1: Alfama and the castle" },
          ] },
          { kind: "command", command: "ls", blocked: null, exitCode: 0, output: "notes.md\nplan.md", hiddenLines: 0 },
        ],
      },
      { kind: "assistant", id: "e11", text: "Day 1 is planned: Alfama and the castle." },
      { kind: "user", id: "e14", text: "Add a day trip to Sintra.", at: "2026-03-01T10:15:00.000Z" },
      { kind: "error", id: "e19", title: "Claude Code reported an error", detail: "API Error: 529 overloaded" },
      { kind: "assistant", id: "e20", text: "Sintra fits on day 3." },
    ]);
  });
  it("leaves out the rewound branch, subagents, compaction summaries and internal lines", async () => {
    const texts = JSON.stringify(parseSession(await fixture(), FOLDER).messages);
    for (const hidden of ["cheaper", "hostels", "subagent", "continued", "Caveat", "system-reminder"]) expect(texts).not.toContain(hidden);
  });
  it("takes the title and the newest time", async () => {
    const parsed = parseSession(await fixture(), FOLDER);
    expect(parsed.title).toBe("Lisbon trip in March");
    expect(parsed.updatedAt).toBe("2026-03-01T10:21:00.000Z");
  });
  it("prefers a title the user set over Claude Code's own", () => {
    const parsed = parseSession(`${prompt("p1", "hi")}${line({ type: "ai-title", aiTitle: "Greeting" })}${line({ type: "custom-title", customTitle: "Mine" })}`, FOLDER);
    expect(parsed.title).toBe("Mine");
  });
  it("leaves out the marker Claude Code writes when a reply is stopped", () => {
    const marker = (uuid: string, parent: string, content: unknown): string =>
      line({ type: "user", uuid, parentUuid: parent, timestamp: "2026-03-02T09:00:02.000Z", message: { role: "user", content } });
    const parsed = parseSession(
      `${prompt("p1", "Count to 300.")}${marker("m1", "p1", [{ type: "text", text: "[Request interrupted by user]" }])}` +
        `${marker("m2", "m1", "[Request interrupted by user for tool use]")}${prompt("p2", "Never mind.", "m2")}`,
      FOLDER,
    );
    expect(parsed.messages.map((m) => (m.kind === "user" ? m.text : m.kind))).toEqual(["Count to 300.", "Never mind."]);
  });
  it("survives garbage", () => {
    expect(parseSession("not json\n[1,2]\nnull\n{}\n", FOLDER).messages).toEqual([]);
  });
  it("joins the text blocks of one reply that Claude Code wrote on several lines", () => {
    const reply = (uuid: string, parent: string, text: string): string =>
      line({ type: "assistant", uuid, parentUuid: parent, timestamp: "2026-03-02T09:00:01.000Z", message: { id: "msg_x", role: "assistant", content: [{ type: "text", text }] } });
    const parsed = parseSession(`${prompt("p1", "hi")}${reply("a1", "p1", "Hello.")}${reply("a2", "a1", "How can I help?")}`, FOLDER);
    expect(parsed.messages[1]).toEqual({ kind: "assistant", id: "a1", text: "Hello.\n\nHow can I help?" });
  });
});

describe("encodeProjectFolder", () => {
  it("matches Claude Code's folder names", () => {
    expect(encodeProjectFolder("/Users/demo/workspaces/traveling")).toBe("-Users-demo-workspaces-traveling");
    expect(encodeProjectFolder("/Users/demo/.cache/my repo")).toBe("-Users-demo--cache-my-repo");
  });
  it("finds the config folder", () => {
    expect(claudeConfigFolder({ CLAUDE_CONFIG_DIR: "/cfg" })).toBe("/cfg");
    expect(claudeConfigFolder({})).toMatch(/\.claude$/);
  });
});

describe("session store (#5)", () => {
  let config: string;
  const store = (): ReturnType<typeof createSessionStore> =>
    createSessionStore({ folder: FOLDER, displayPath: "~/workspaces/my trip", configFolder: config, dataFolder: null, registry: createRegistry(config, (path) => path) });

  beforeAll(async () => {
    config = await mkdtemp(join(tmpdir(), "nook-sessions-"));
    const mine = join(config, "projects", encodeProjectFolder(FOLDER));
    const theirs = join(config, "projects", encodeProjectFolder("/Users/demo/workspaces/travel"));
    await mkdir(join(mine, ID, "subagents"), { recursive: true });
    await mkdir(theirs, { recursive: true });
    await writeFile(join(mine, `${ID}.jsonl`), await fixture());
    await writeFile(join(mine, `${OTHER}.jsonl`), prompt("p1", `  Book   trains ${"x".repeat(100)}`));
    await writeFile(join(mine, "7f3a91c2-4b6e-4d1a-9c3e-2f8b5a6d1e07.jsonl"), line({ type: "permission-mode", permissionMode: "default" }));
    await writeFile(join(mine, "not-a-session.jsonl"), prompt("p1", "ignored"));
    await writeFile(join(mine, ID, "subagents", "agent-1.jsonl"), prompt("p1", "subagent"));
    await writeFile(join(theirs, "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d.jsonl"), prompt("p1", "another folder"));
    await utimes(join(mine, `${OTHER}.jsonl`), new Date(), new Date());
  });
  afterAll(async () => { await rm(config, { recursive: true, force: true }); });

  it("lists only this folder's chats, newest first", async () => {
    const sessions = decodeSessionList(JSON.parse(JSON.stringify(await store().list())));
    expect(sessions.map((s) => s.id)).toEqual([OTHER, ID]);
    expect(sessions[1]).toEqual({ id: ID, title: "Lisbon trip in March", state: "ended", endedWithError: false, updatedAt: "2026-03-01T10:21:00.000Z", folder: null, headless: false, status: null, doing: null });
  });
  it("names an untitled chat after its first prompt, on one short line", async () => {
    const [first] = await store().list();
    expect(first?.title).toMatch(/^Book trains x+…$/);
    expect(first?.title.length).toBe(80);
  });
  it("reads one session with a resume command that survives the shell", async () => {
    const detail = decodeSessionDetail(JSON.parse(JSON.stringify(await store().read(ID))));
    expect(detail.messages).toHaveLength(7);
    expect(detail.process).toBeNull();
    expect(detail.restoreCommand).toBeNull();
    expect(detail.resumeCommand).toBe(`cd ~/'workspaces/my trip' && claude --resume ${ID}`);
  });
  it("does not read sessions of other folders", async () => {
    expect(await store().read(parseSessionId("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"))).toBeNull();
  });
  it("sees a session grow", async () => {
    const s = store();
    expect((await s.read(OTHER))?.messages).toHaveLength(1);
    const file = join(config, "projects", encodeProjectFolder(FOLDER), `${OTHER}.jsonl`);
    await writeFile(file, `${await readFile(file, "utf8")}${prompt("p2", "and a hotel", "p1")}`);
    expect((await s.read(OTHER))?.messages).toHaveLength(2);
  });
  it("reads a line Claude Code is still writing only once it is complete", async () => {
    const s = store();
    const id = parseSessionId("5d5d5d5d-5e4f-4a3b-8c2d-1e0f9a8b7c6d");
    const file = join(config, "projects", encodeProjectFolder(FOLDER), `${id}.jsonl`);
    const second = prompt("p2", "Zweite Zeile mit Umlaut: ü", "p1");
    await writeFile(file, prompt("p1", "one") + second.slice(0, 60));
    expect((await s.read(id))?.messages).toHaveLength(1);
    await appendFile(file, second.slice(60));
    expect((await s.read(id))?.messages.at(-1)).toEqual({ kind: "user", id: "p2", text: "Zweite Zeile mit Umlaut: ü", at: "2026-03-02T09:00:00.000Z" });
    await rm(file);
  });
  it("shows a session as running while its process is in the registry and alive (#38)", async () => {
    const file = join(config, "sessions", `${String(process.pid)}.json`);
    await mkdir(join(config, "sessions"), { recursive: true });
    const entry = { pid: process.pid, sessionId: OTHER, cwd: FOLDER, startedAt: 1_772_000_000_000, status: "busy" };
    await writeFile(file, JSON.stringify(entry));
    const running = await store().read(OTHER);
    expect(running?.summary.state).toBe("running");
    expect(running?.process).toMatchObject({ pid: process.pid, status: "busy", folder: FOLDER });
    await writeFile(file, JSON.stringify({ ...entry, status: "waiting" }));
    expect((await store().read(OTHER))?.process?.status).toBe("waiting");
    // The same pid, but started at another time: a crash left the file, and the pid is someone else's now.
    await writeFile(file, JSON.stringify({ ...entry, procStart: "Mon Jan  5 05:54:36 2015" }));
    expect((await store().read(OTHER))?.summary.state).toBe("ended");
    // No such process.
    await writeFile(file, JSON.stringify({ ...entry, pid: 2 ** 30 }));
    expect((await store().read(OTHER))?.summary.state).toBe("ended");
    await rm(file);
  });
  it("says what Claude does right now, while it works", async () => {
    const call = (name: string, input: Record<string, string>): string => line({
      type: "assistant", uuid: `c-${name}`, parentUuid: "p1", timestamp: "2026-03-02T09:00:01.000Z",
      message: { id: name, role: "assistant", content: [{ type: "tool_use", id: `t-${name}`, name, input }] },
    });
    const doing = (more: string): string | null => doingOf(parseSession(prompt("p1", "hi") + more, FOLDER).messages);
    expect(doing("")).toBeNull();
    expect(doing(call("Read", { file_path: `${FOLDER}/notes/a.md` }))).toBe("Reading notes/a.md");
    expect(doing(call("Edit", { file_path: `${FOLDER}/plans/lisbon.md` }))).toBe("Editing plans/lisbon.md");
    expect(doing(call("Bash", { command: "npm test\necho done" }))).toBe("Running npm test");
    expect(doing(call("Bash", { command: "\n# Look first\n\nls -la" }))).toBe("Running ls -la");
    expect(doing(call("Bash", { command: "# only words" }))).toBe("Running # only words");
    expect(doing(call("WebSearch", { query: "ferry times" }))).toBe("Using WebSearch");
    expect(doing(call("Read", { file_path: `${FOLDER}/a.md` }) + prompt("p2", "again", "c-Read"))).toBeNull();

    const file = join(config, "sessions", `${String(process.pid)}.json`);
    await mkdir(join(config, "sessions"), { recursive: true });
    const id = parseSessionId("5d5d5d5d-0000-4000-8000-000000000001");
    const transcript = join(config, "projects", encodeProjectFolder(FOLDER), `${id}.jsonl`);
    await writeFile(transcript, prompt("p1", "hi") + call("Edit", { file_path: `${FOLDER}/plans/lisbon.md` }));
    const entry = { pid: process.pid, sessionId: id, cwd: FOLDER, startedAt: 1_772_000_000_000 };
    await writeFile(file, JSON.stringify({ ...entry, status: "busy" }));
    expect((await store().read(id))?.summary.doing).toBe("Editing plans/lisbon.md");
    await writeFile(file, JSON.stringify({ ...entry, status: "idle" }));
    expect((await store().read(id))?.summary.doing).toBeNull();
    await rm(file);
    expect((await store().read(id))?.summary.doing).toBeNull();
    await rm(transcript);
  });
  it("marks a session whose last reply is an API error (#16), until you go on", () => {
    const failed = line({
      type: "assistant", uuid: "a1", parentUuid: "p1", timestamp: "2026-03-02T09:00:01.000Z", isApiErrorMessage: true,
      message: { id: "x", role: "assistant", content: [{ type: "text", text: "API Error: 529" }] },
    });
    const parsed = parseSession(prompt("p1", "hi") + failed, FOLDER);
    expect(parsed.endedWithError).toBe(true);
    expect(parseSession(prompt("p1", "hi") + failed + prompt("p2", "again", "a1"), FOLDER).endedWithError).toBe(false);
  });
});

describe("reading while something else reads", () => {
  it("counts every line once (two tabs, or the poll and a tab)", async () => {
    const config = await mkdtemp(join(tmpdir(), "nook-race-"));
    const dir = join(config, "projects", encodeProjectFolder(FOLDER));
    await mkdir(dir, { recursive: true });
    const file = join(dir, `${ID}.jsonl`);
    const call = (n: number): string => line({
      type: "assistant", uuid: `t${String(n)}`, parentUuid: n === 1 ? "p1" : `t${String(n - 1)}`, timestamp: "2026-03-02T09:00:01.000Z",
      message: { id: `m${String(n)}`, role: "assistant", content: [{ type: "tool_use", id: `u${String(n)}`, name: "Bash", input: { command: "ls" } }] },
    });
    await writeFile(file, prompt("p1", "hi") + call(1));
    const store = createSessionStore({ folder: FOLDER, displayPath: FOLDER, configFolder: config, dataFolder: null, registry: { read: () => Promise.resolve(new Map()) } });
    await store.list();
    for (let n = 2; n <= 6; n++) {
      await appendFile(file, call(n));
      await Promise.all([store.list(), store.read(ID), store.read(ID), store.records()]);
      expect((await store.read(ID))?.facts.toolCalls).toBe(n);
    }
    await store.close();
    await rm(config, { recursive: true });
  });
  it("says when Claude Code's cleanup may delete a transcript, and whether nook has a copy (#10)", async () => {
    const config = await mkdtemp(join(tmpdir(), "nook-kept-"));
    const dir = join(config, "projects", encodeProjectFolder(FOLDER));
    const file = join(dir, `${ID}.jsonl`);
    await mkdir(dir, { recursive: true });
    await writeFile(file, prompt("p1", "hi"));
    await utimes(file, new Date("2026-03-02T09:00:00.000Z"), new Date("2026-03-02T09:00:00.000Z"));
    let days = 30;
    const open = (dataFolder: string | null): ReturnType<typeof createSessionStore> => createSessionStore({
      folder: FOLDER, displayPath: FOLDER, configFolder: config, dataFolder, registry: { read: () => Promise.resolve(new Map()) }, cleanupDays: () => Promise.resolve(days),
    });
    const bare = open(null);
    expect((await bare.read(ID))?.kept).toEqual({ transcriptUntil: "2026-04-01T09:00:00.000Z", copy: "off" });
    days = Number.MAX_SAFE_INTEGER;
    expect((await bare.read(ID))?.kept.transcriptUntil).toBeNull();
    await bare.close();
    days = 30;
    const store = open(join(config, "data"));
    expect((await store.read(ID))?.kept.copy).toBe("current");
    await rm(file);
    expect((await store.read(ID))?.kept).toEqual({ transcriptUntil: null, copy: "only" });
    await store.close();
    await rm(config, { recursive: true });
  });
  it("survives a registry entry with an impossible time", async () => {
    const config = await mkdtemp(join(tmpdir(), "nook-registry-"));
    await mkdir(join(config, "sessions"));
    await writeFile(join(config, "sessions", `${String(process.pid)}.json`), JSON.stringify({ pid: process.pid, sessionId: ID, cwd: "/w", startedAt: 1e300 }));
    expect((await createRegistry(config, (path) => path).read()).has(ID)).toBe(true);
    await rm(config, { recursive: true });
  });
  it("sizes a skill by its own line, not by one whose name starts the same", () => {
    const listing = "- plan-trip: books everything\n- plan: thinks\n- plan:deep: thinks longer";
    const parsed = parseSession(line({ type: "attachment", uuid: "a", parentUuid: null, attachment: { type: "skill_listing", names: ["plan-trip", "plan", "plan:deep"], content: listing } }), FOLDER);
    expect([...parsed.facts.skills]).toEqual([["plan-trip", 29], ["plan", 14], ["plan:deep", 26]]);
  });
});
