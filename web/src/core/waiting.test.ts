// @vitest-environment jsdom
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { beforeEach, expect, it, vi } from "vitest";
import { parseSessionId, type ProcessStatus, type SessionSummary } from "@nook/contract";
import { useTabTitle } from "./waiting";
import { testRoot } from "../testRoot";

const s = (n: number, status: ProcessStatus | null, headless = false): SessionSummary => ({
  id: parseSessionId(`3b9e2f1a-7c4d-4e8b-9a6f-${String(n).padStart(12, "0")}`),
  title: "Trip", state: status === null ? "ended" : "running", status, endedWithError: false, updatedAt: "2026-12-20T00:00:00Z", folder: null, doing: null, headless,
});
let hidden = false;
const look = (away: boolean): void => { hidden = away; document.dispatchEvent(new Event("visibilitychange")); };
const open = (): ((sessions: readonly SessionSummary[]) => Promise<void>) => {
  const root = testRoot();
  function Tab({ sessions }: { readonly sessions: readonly SessionSummary[] }): null { useTabTitle("traveling", sessions); return null; }
  return (sessions) => act(() => { render(h(Tab, { sessions }), root); });
};
beforeEach(() => { hidden = false; vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden); });

it("says how many sessions stopped working while you looked elsewhere, until you look", async () => {
  const show = open();
  await show([s(1, "busy"), s(2, "busy"), s(3, "idle")]);
  expect(document.title).toBe("traveling · nook");
  look(true);
  await show([s(1, "idle"), s(2, "busy"), s(3, "idle")]);
  expect(document.title).toBe("(1) traveling · nook"); // Not the one that was idle all along.
  await show([s(1, "idle"), s(2, "idle"), s(3, "idle")]);
  expect(document.title).toBe("(2) traveling · nook");
  look(false);
  await vi.waitFor(() => { expect(document.title).toBe("traveling · nook"); });
  look(true);
  await show([s(1, "idle"), s(2, "idle"), s(3, "idle")]);
  expect(document.title).toBe("traveling · nook");
});
it("stops counting a session that works again or has ended", async () => {
  const show = open();
  await show([s(1, "busy"), s(2, "busy")]);
  look(true);
  await show([s(1, "idle"), s(2, "idle")]);
  expect(document.title).toBe("(2) traveling · nook");
  await show([s(1, "busy"), s(2, null)]);
  expect(document.title).toBe("traveling · nook");
});
it("counts a session that asks for a permission or an answer", async () => {
  const show = open();
  await show([s(1, "busy")]);
  look(true);
  await show([s(1, "waiting")]);
  expect(document.title).toBe("(1) traveling · nook");
  await show([s(1, "idle")]);
  expect(document.title).toBe("(1) traveling · nook");
  await show([s(1, "busy")]);
  expect(document.title).toBe("traveling · nook");
});
it("does not count what you see happen, nor scripts", async () => {
  const show = open();
  await show([s(1, "busy"), s(2, "busy", true)]);
  await show([s(1, "idle"), s(2, "busy", true)]);
  look(true);
  await show([s(1, "idle"), s(2, "idle", true)]);
  expect(document.title).toBe("traveling · nook");
});
