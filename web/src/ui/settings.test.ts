import { expect, it } from "vitest";
import { parseSessionId } from "@nook/contract";
import { dayAhead } from "../core/time";
import { backupNote, leavingNotice } from "./settings";

it("raises a worry only when a copy is missing", () => {
  const backup = { folder: "~/nook", bytes: 1, workspaces: 1, sessions: 3, waiting: 0, failed: 0 };
  const fine = backupNote(backup, 3);
  expect(fine.tone).toBeUndefined();
  for (const wrong of [{ failed: 1 }, { waiting: 1 }, { sessions: 2 }]) expect(backupNote({ ...backup, ...wrong }, 3).note).not.toBe(fine.note);
  expect(backupNote({ ...backup, waiting: 1, failed: 1 }, 3).tone).toBe("bad");
});

it("raises a worry only when a session would be lost for good (#10)", () => {
  const one = { id: parseSessionId("3b9e2f1a-7c4d-4e8b-9a6f-000000000001"), title: "A", until: "2026-12-24T00:00:00.000Z", copied: true };
  expect(leavingNotice([one])).toMatchObject({ kind: "neutral", title: "Claude Code deletes 1 session of this workspace within a week" });
  expect(leavingNotice([one, { ...one, copied: false }])).toMatchObject({ kind: "problem", text: "nook has no full copy of 1. Raise cleanupPeriodDays before you start claude again." });
});
it("says when a transcript goes", () => {
  const now = new Date(2026, 11, 24, 22).getTime();
  const at = (days: number, hour: number): string => new Date(2026, 11, 24 + days, hour).toISOString();
  expect([at(0, 21), at(0, 23), at(1, 1), at(3, 1)].map((iso) => dayAhead(iso, now))).toEqual(["At the next start", "Today", "Tomorrow", "In 3 d"]);
});
