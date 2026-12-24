import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeSessionDetail, decodeSessionList, parseSessionId } from "@nook/contract";
import { parseSession } from "../sessions/parse.ts";
import { createSessionStore, describeTranscript, encodeProjectFolder } from "../sessions/store.ts";
import { completeLines, INDEX_FILE, nookDataFolder, openBackup, type Backup } from "./backup.ts";

const FOLDER = "/Users/demo/workspaces/traveling";
const ID = parseSessionId("3b9e2f1a-7c4d-4e8b-9a6f-1d2c3e4f5a6b");
const OTHER = parseSessionId("9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d");

const line = (value: unknown): string => `${JSON.stringify(value)}\n`;
const prompt = (uuid: string, text: string, parentUuid: string | null = null): string =>
  line({ type: "user", uuid, parentUuid, timestamp: `2026-03-02T09:00:0${uuid.slice(-1)}.000Z`, message: { role: "user", content: text } });
const reply = (uuid: string, parent: string, text: string): string =>
  line({ type: "assistant", uuid, parentUuid: parent, timestamp: `2026-03-02T09:00:0${uuid.slice(-1)}.000Z`, message: { id: `msg_${uuid}`, role: "assistant", content: [{ type: "text", text }] } });

const bytes = (text: string): Buffer => Buffer.from(text, "utf8");

let root: string;
let data: string;
let config: string;
const opened: { close(): void | Promise<void> }[] = [];

const backupFor = (folder = FOLDER): Backup => {
  const backup = openBackup({
    dataFolder: data,
    folder,
    describe: (b) => describeTranscript(parseSession(b.toString("utf8"), folder), "1970-01-01T00:00:00.000Z"),
    now: () => new Date("2026-12-21T18:00:00.000Z"),
  });
  opened.push(backup);
  return backup;
};
const storeFor = (): ReturnType<typeof createSessionStore> => {
  const store = createSessionStore({ folder: FOLDER, displayPath: "~/workspaces/traveling", configFolder: config, dataFolder: data, backupEveryMs: 0, registry: { read: () => Promise.resolve(new Map()) } });
  opened.push(store);
  return store;
};
const transcript = (id: string): string => join(config, "projects", encodeProjectFolder(FOLDER), `${id}.jsonl`);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "nook-backup-"));
  data = join(root, "nook-data");
  config = join(root, "claude");
  await mkdir(join(config, "projects", encodeProjectFolder(FOLDER)), { recursive: true });
});
afterEach(async () => {
  for (const o of opened.splice(0)) await o.close();
  await rm(root, { recursive: true, force: true });
});

describe("nookDataFolder", () => {
  it("follows NOOK_DATA_DIR, then XDG, then the platform's place", () => {
    expect(nookDataFolder({ NOOK_DATA_DIR: "/d" }, "linux", "/home/me")).toBe("/d");
    expect(nookDataFolder({ XDG_DATA_HOME: "/x" }, "linux", "/home/me")).toBe("/x/nook");
    expect(nookDataFolder({}, "linux", "/home/me")).toBe("/home/me/.local/share/nook");
    expect(nookDataFolder({}, "darwin", "/Users/me")).toBe("/Users/me/Library/Application Support/nook");
  });
});

describe("a save that fails halfway", () => {
  it("does not copy the same bytes twice when the index write failed", async () => {
    let broken = false;
    const backup = openBackup({
      dataFolder: data, folder: FOLDER,
      describe: () => { if (broken) throw new Error("disk full"); return { title: "t", updatedAt: "2026-03-02T09:00:00.000Z", headless: false, texts: [] }; },
    });
    opened.push(backup);
    backup.save(ID, bytes("a\n"));
    broken = true;
    expect(() => backup.save(ID, bytes("a\nb\n"))).toThrow("disk full");
    broken = false;
    backup.save(ID, bytes("a\nb\nc\n"));
    expect(await readFile(join(backup.folder, `${ID}.jsonl`), "utf8")).toBe("a\nb\nc\n");
  });
  it("completes a copy that was cut in the middle of a line", async () => {
    const backup = backupFor();
    const text = prompt("p1", "Plan a trip.");
    backup.save(ID, bytes(text));
    const more = text + reply("a2", "p1", "Alfama first.");
    await writeFile(join(backup.folder, `${ID}.jsonl`), more.slice(0, text.length + 20));
    backup.save(ID, bytes(more));
    expect(await readFile(join(backup.folder, `${ID}.jsonl`), "utf8")).toBe(more);
    expect(backup.list()[0]?.bytes).toBe(more.length);
  });
  it("writes the whole transcript when the copy was deleted while nook runs", async () => {
    const backup = backupFor();
    const text = prompt("p1", "Plan a trip.");
    backup.save(ID, bytes(text));
    await rm(join(backup.folder, `${ID}.jsonl`));
    const more = text + reply("a2", "p1", "Alfama first.");
    backup.save(ID, bytes(more));
    expect(await readFile(join(backup.folder, `${ID}.jsonl`), "utf8")).toBe(more);
  });
});

describe("the index file", () => {
  it("is readable only by you", async () => {
    backupFor().save(ID, bytes(prompt("p1", "x")));
    for (const suffix of ["", "-wal", "-shm"]) expect((await stat(join(data, INDEX_FILE + suffix))).mode & 0o777).toBe(0o600);
  });
});

describe("completeLines", () => {
  it("keeps a line Claude Code is still writing for the next copy", () => {
    expect(Buffer.from(completeLines(bytes('{"a":1}\n{"b":'))).toString()).toBe('{"a":1}\n');
    expect(completeLines(bytes('{"b":')).length).toBe(0);
  });
});

describe("backup (#11)", () => {
  it("copies a new session and indexes it", async () => {
    const backup = backupFor();
    const text = prompt("p1", "Plan a trip to Lisbon.") + reply("a2", "p1", "Alfama first.");
    expect(backup.save(ID, bytes(text))).toBe("new");
    expect(await readFile(join(backup.folder, `${ID}.jsonl`), "utf8")).toBe(text);
    expect(backup.list()).toEqual([{ id: ID, title: "Plan a trip to Lisbon.", updatedAt: "2026-03-02T09:00:02.000Z", headless: false, bytes: text.length, sourceSeenAt: "2026-12-21T18:00:00.000Z" }]);
    expect(backup.search("alfama")).toEqual([{ id: ID, snippet: [{ text: "Alfama", hit: true }, { text: " first.", hit: false }] }]);
  });

  it("sends only the start of a huge word (#68)", () => {
    const backup = backupFor();
    backup.save(ID, bytes(prompt("p1", `key${"a".repeat(5000)} end`)));
    const hit = backup.search("key")[0]?.snippet.find((part) => part.hit);
    expect(hit?.text).toBe(`key${"a".repeat(57)}…`);
    backup.save(OTHER, bytes(prompt("p1", `mark${"\u0301".repeat(5000)} end`)));
    expect(backup.search("mark")[0]?.snippet.find((part) => part.hit)?.text.length).toBeLessThan(1100);
  });

  it("appends only what is new, and leaves a half-written line for later", async () => {
    const backup = backupFor();
    const first = prompt("p1", "Plan a trip.");
    backup.save(ID, bytes(first));
    const half = '{"type":"assistant","uu';
    expect(backup.save(ID, bytes(first + half))).toBe("unchanged");
    const grown = first + reply("a2", "p1", "Sure.");
    expect(backup.save(ID, bytes(grown))).toBe("appended");
    expect(await readFile(join(backup.folder, `${ID}.jsonl`), "utf8")).toBe(grown);
    expect(backup.list()[0]?.bytes).toBe(grown.length);
    expect(backup.search("sure").map((h) => h.id)).toEqual([ID]);
  });

  it("does not go back when a snapshot is older than the backup", async () => {
    const backup = backupFor();
    const first = prompt("p1", "Plan a trip.");
    const grown = first + reply("a2", "p1", "Sure.");
    backup.save(ID, bytes(grown));
    expect(backup.save(ID, bytes(first))).toBe("behind");
    expect(await readFile(join(backup.folder, `${ID}.jsonl`), "utf8")).toBe(grown);
  });

  it("keeps the old copy when the history changed instead of overwriting it", async () => {
    const backup = backupFor();
    const old = prompt("p1", "Plan a trip to Lisbon.");
    backup.save(ID, bytes(old));
    const rewritten = prompt("p1", "Plan a trip to Porto.") + reply("a2", "p1", "Ribeira first.");
    expect(backup.save(ID, bytes(rewritten))).toBe("replaced");
    const files = await readdir(backup.folder);
    expect(files.sort()).toEqual([`${ID}.2026-12-21T18-00-00-000Z.jsonl`, `${ID}.jsonl`, "workspace.json"]);
    expect(await readFile(join(backup.folder, `${ID}.2026-12-21T18-00-00-000Z.jsonl`), "utf8")).toBe(old);
    expect(backup.search("lisbon")).toEqual([]);
    expect(backup.search("porto").map((h) => h.id)).toEqual([ID]);
  });

  it("keeps workspaces apart, also in search", () => {
    const mine = backupFor();
    const theirs = backupFor("/Users/demo/workspaces/work");
    mine.save(ID, bytes(prompt("p1", "Lisbon")));
    theirs.save(OTHER, bytes(prompt("p1", "Lisbon too")));
    expect(mine.list().map((s) => s.id)).toEqual([ID]);
    expect(theirs.search("lisbon").map((h) => h.id)).toEqual([OTHER]);
    expect(mine.folder).not.toBe(theirs.folder);
  });

  it("quotes search words, so FTS syntax in a query cannot break it", () => {
    const backup = backupFor();
    backup.save(ID, bytes(prompt("p1", 'He said "AND" OR NOT*')));
    expect(backup.search('"AND" NOT*')).toHaveLength(1);
    expect(backup.search("   ")).toEqual([]);
  });

  it("rebuilds a deleted index from the backup files", async () => {
    const backup = backupFor();
    backup.save(ID, bytes(prompt("p1", "Plan a trip to Lisbon.")));
    backup.close();
    for (const suffix of ["", "-wal", "-shm"]) await rm(join(data, INDEX_FILE + suffix), { force: true });
    const rebuilt = backupFor();
    expect(rebuilt.list()).toEqual([expect.objectContaining({ id: ID, title: "Plan a trip to Lisbon.", sourceSeenAt: null })]);
    expect(rebuilt.search("lisbon").map((h) => h.id)).toEqual([ID]);
  });

  it("sets a broken index aside and rebuilds it", async () => {
    const backup = backupFor();
    backup.save(ID, bytes(prompt("p1", "Lisbon")));
    backup.close();
    for (const suffix of ["-wal", "-shm"]) await rm(join(data, INDEX_FILE + suffix), { force: true });
    await writeFile(join(data, INDEX_FILE), "this is not a database, it is a sandwich ".repeat(100));
    const rebuilt = backupFor();
    expect(rebuilt.list().map((s) => s.id)).toEqual([ID]);
    expect((await readdir(data)).some((f) => f.startsWith(`${INDEX_FILE}.broken-`))).toBe(true);
  });

  it("catches up after a crash between writing a file and committing its row", async () => {
    const backup = backupFor();
    const first = prompt("p1", "Plan a trip.");
    backup.save(ID, bytes(first));
    backup.close();
    const more = reply("a2", "p1", "Sure.");
    await appendFile(join(data, "backup", (await readdir(join(data, "backup")))[0] ?? "", `${ID}.jsonl`), more);
    const reopened = backupFor();
    expect(reopened.list()[0]?.bytes).toBe((first + more).length);
    expect(reopened.save(ID, bytes(first + more))).toBe("unchanged");
  });

  it("forgets a session whose backup file was removed by hand", async () => {
    const backup = backupFor();
    backup.save(ID, bytes(prompt("p1", "Lisbon")));
    const folder = backup.folder;
    backup.close();
    await rm(join(folder, `${ID}.jsonl`));
    expect(backupFor().list()).toEqual([]);
  });
});

describe("session store with a backup (#11)", () => {
  it("tries a copy that failed again when nook stops", async () => {
    await writeFile(transcript(ID), prompt("p1", "Plan a trip."));
    const store = createSessionStore({ folder: FOLDER, displayPath: "~/t", configFolder: config, dataFolder: data, registry: { read: () => Promise.resolve(new Map()) } });
    const folder = store.backup?.folder ?? "";
    await rm(folder, { recursive: true });
    const log = vi.spyOn(console, "error").mockReturnValue(undefined);
    await store.list();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    await mkdir(folder);
    await store.close();
    expect(await readFile(join(folder, `${ID}.jsonl`), "utf8")).toBe(prompt("p1", "Plan a trip."));
  });
  it("backs up what it reads and lists a deleted transcript as archived", async () => {
    await writeFile(transcript(ID), prompt("p1", "Plan a trip to Lisbon.") + reply("a2", "p1", "Alfama first."));
    await writeFile(transcript(OTHER), prompt("p1", "Book trains."));
    const store = storeFor();
    expect((await store.list()).map((s) => s.state)).toEqual(["ended", "ended"]);

    await rm(transcript(ID));
    const list = decodeSessionList(JSON.parse(JSON.stringify(await store.list())));
    expect(list.find((s) => s.id === ID)).toEqual({ id: ID, title: "Plan a trip to Lisbon.", state: "archived", endedWithError: false, updatedAt: "2026-03-02T09:00:02.000Z", folder: null, headless: false, status: null, doing: null });
    const detail = decodeSessionDetail(JSON.parse(JSON.stringify(await store.read(ID))));
    expect(detail.summary.state).toBe("archived");
    expect(detail.messages.map((m) => (m.kind === "user" || m.kind === "assistant" ? m.text : m.kind))).toEqual(["Plan a trip to Lisbon.", "Alfama first."]);
  });

  it("shows a restored transcript as ended again and keeps backing it up as it grows", async () => {
    const first = prompt("p1", "Plan a trip.");
    await writeFile(transcript(ID), first);
    const store = storeFor();
    await store.list();
    const kept = await readFile(join(store.backup?.folder ?? "", `${ID}.jsonl`), "utf8");
    await rm(transcript(ID));
    expect((await store.list())[0]?.state).toBe("archived");

    await writeFile(transcript(ID), kept);
    expect((await store.list())[0]?.state).toBe("ended");
    await appendFile(transcript(ID), reply("a2", "p1", "Sure."));
    await store.read(ID);
    expect(await readFile(join(store.backup?.folder ?? "", `${ID}.jsonl`), "utf8")).toBe(first + reply("a2", "p1", "Sure."));
  });

  it("copies a running session now and then, an ended one at once, and the rest when nook stops", async () => {
    const running = new Map([[ID, { pid: 1, status: "busy", startedAt: "2026-03-02T09:00:00.000Z", folder: FOLDER } as const]]);
    const store = createSessionStore({ folder: FOLDER, displayPath: FOLDER, configFolder: config, dataFolder: data, registry: { read: () => Promise.resolve(running) } });
    const copy = (): Promise<string> => readFile(join(store.backup?.folder ?? "", `${ID}.jsonl`), "utf8");
    const [one, two, three] = [prompt("p1", "Plan a trip."), reply("a2", "p1", "Sure."), prompt("p3", "Thanks.", "a2")];
    await writeFile(transcript(ID), one);
    await store.list();
    await appendFile(transcript(ID), two);
    await store.list();
    expect(await copy()).toBe(one); // Still running, copied a moment ago.
    running.clear();
    await store.list();
    expect(await copy()).toBe(one + two);
    running.set(ID, { pid: 1, status: "busy", startedAt: "2026-03-02T09:00:00.000Z", folder: FOLDER });
    await appendFile(transcript(ID), three);
    await store.list();
    await store.close();
    expect(await copy()).toBe(one + two + three);
  });

  it("never writes into Claude Code's folder", async () => {
    await writeFile(transcript(ID), prompt("p1", "Plan a trip."));
    const before = await readdir(join(config, "projects", encodeProjectFolder(FOLDER)));
    const store = storeFor();
    await store.list();
    await store.read(ID);
    expect(await readdir(join(config, "projects", encodeProjectFolder(FOLDER)))).toEqual(before);
    expect(await readdir(config)).toEqual(["projects"]);
  });
});
