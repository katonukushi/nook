import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { homeFolder, displayPath } from "./workspace.ts";

describe("displayPath", () => {
  it("shortens the home folder to ~", () => {
    expect(displayPath("/Users/a/workspaces/traveling", "/Users/a")).toBe("~/workspaces/traveling");
    expect(displayPath("/Users/a", "/Users/a")).toBe("~");
  });
  it("leaves other paths and look-alike prefixes alone", () => {
    expect(displayPath("/Users/ab/x", "/Users/a")).toBe("/Users/ab/x");
    expect(displayPath("/srv/x", "/Users/a")).toBe("/srv/x");
  });
});

it("knows the home folder behind a link and with a slash at the end", async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "nook-home-")));
  await mkdir(join(base, "real", "project"), { recursive: true });
  await symlink(join(base, "real"), join(base, "link"));
  for (const home of [join(base, "real"), `${join(base, "real")}/`, join(base, "link")]) {
    expect(homeFolder(home)).toBe(join(base, "real"));
    expect(displayPath(join(base, "real", "project"), homeFolder(home))).toBe("~/project");
  }
  expect(homeFolder(join(base, "gone"))).toBe(join(base, "gone"));
  expect(displayPath(process.cwd(), homeFolder(""))).toBe(process.cwd());
  await rm(base, { recursive: true });
});
