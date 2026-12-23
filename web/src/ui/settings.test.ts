import { expect, it } from "vitest";
import { backupNote } from "./settings";

it("says everything is copied only when it is", () => {
  const backup = { folder: "~/nook", bytes: 1, workspaces: 1, sessions: 3, waiting: 0, failed: 0 };
  expect(backupNote(backup, 3)).toEqual({ note: "Everything is copied", tone: "good" });
  for (const wrong of [{ failed: 1 }, { waiting: 1 }, { sessions: 2 }]) expect(backupNote({ ...backup, ...wrong }, 3).note).not.toContain("Everything");
  expect(backupNote({ ...backup, waiting: 1, failed: 1 }, 3).tone).toBe("bad");
});
