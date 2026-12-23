import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parseSessionId } from "@nook/contract";
import { restoreSession } from "./restore.ts";
import { createSessionStore, encodeProjectFolder } from "./sessions/store.ts";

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
