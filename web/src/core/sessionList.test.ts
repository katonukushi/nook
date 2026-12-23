import { describe, expect, it } from "vitest";
import { parseSessionId, type SessionSummary } from "@nook/contract";
import { arrange, firstToOpen } from "./sessionList";

const s = (n: number, title: string, rest: Partial<SessionSummary> = {}): SessionSummary => ({
  id: parseSessionId(`3b9e2f1a-7c4d-4e8b-9a6f-${String(n).padStart(12, "0")}`),
  title, state: "ended", endedWithError: false, updatedAt: "2026-12-20T00:00:00Z", folder: null, headless: false, ...rest,
});
const mine = s(1, "Mine");
const script = s(2, "Nightly script", { headless: true });
const running = s(3, "Script at work", { headless: true, state: "running" });
const sub = s(4, "Plans", { folder: "plans" });
const all = [script, mine, running, sub];
const titles = (list: readonly SessionSummary[]): readonly string[] => list.map((x) => x.title);

describe("arrange", () => {
  it("hides headless sessions and says how many", () => {
    const { visible, hidden } = arrange(all, { query: "", showHeadless: false, showSubfolders: true, openId: null });
    expect(titles(visible)).toEqual(["Mine", "Script at work", "Plans"]);
    expect(hidden).toBe(1);
  });
  it("shows them on demand, and always the one you are reading", () => {
    expect(arrange(all, { query: "", showHeadless: true, showSubfolders: true, openId: null })).toEqual({ visible: all, hidden: 0 });
    expect(titles(arrange(all, { query: "", showHeadless: false, showSubfolders: true, openId: script.id }).visible)).toContain("Nightly script");
  });
  it("searches title and folder, and counts only hidden matches", () => {
    expect(titles(arrange(all, { query: " PLANS ", showHeadless: false, showSubfolders: true, openId: null }).visible)).toEqual(["Plans"]);
    expect(titles(arrange(all, { query: "plans/", showHeadless: false, showSubfolders: true, openId: null }).visible)).toEqual(["Plans"]);
    expect(arrange(all, { query: "nightly", showHeadless: false, showSubfolders: true, openId: null })).toEqual({ visible: [], hidden: 1 });
  });
});

it("leaves out subfolders when you turned them off", () => {
  const off = { query: "", showHeadless: false, showSubfolders: false };
  expect(titles(arrange(all, { ...off, openId: null }).visible)).toEqual(["Mine", "Script at work"]);
  expect(titles(arrange(all, { ...off, openId: sub.id }).visible)).toContain("Plans");
});

describe("firstToOpen", () => {
  it("prefers what you run yourself, then your newest, then anything", () => {
    expect(firstToOpen([script, mine, s(5, "Live", { state: "running" })])?.title).toBe("Live");
    expect(firstToOpen(all)?.title).toBe("Mine");
    expect(firstToOpen([script])?.title).toBe("Nightly script");
    expect(firstToOpen([])).toBeUndefined();
  });
});
