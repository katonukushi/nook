import { expect, it } from "vitest";
import { backupNote } from "./settings";

it("raises a worry only when a copy is missing", () => {
  const backup = { folder: "~/nook", bytes: 1, workspaces: 1, sessions: 3, waiting: 0, failed: 0 };
  const fine = backupNote(backup, 3);
  expect(fine.tone).toBeUndefined();
  for (const wrong of [{ failed: 1 }, { waiting: 1 }, { sessions: 2 }]) expect(backupNote({ ...backup, ...wrong }, 3).note).not.toBe(fine.note);
  expect(backupNote({ ...backup, waiting: 1, failed: 1 }, 3).tone).toBe("bad");
});
