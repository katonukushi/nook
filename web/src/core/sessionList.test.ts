import { describe, expect, it } from "vitest";
import { parseSessionId, type SearchHit, type SessionSummary } from "@nook/contract";
import { arrange, firstToOpen, neighbour } from "./sessionList";

const s = (n: number, title: string, rest: Partial<SessionSummary> = {}): SessionSummary => ({
  id: parseSessionId(`3b9e2f1a-7c4d-4e8b-9a6f-${String(n).padStart(12, "0")}`),
  title, state: "ended", endedWithError: false, updatedAt: "2026-12-20T00:00:00Z", folder: null, headless: false, status: null, doing: null, ...rest,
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
    expect(arrange(all, { query: "", showHeadless: true, showSubfolders: true, openId: null })).toEqual({ visible: all, found: [], hidden: 0, hiddenSubfolders: 0 });
    expect(titles(arrange(all, { query: "", showHeadless: false, showSubfolders: true, openId: script.id }).visible)).toContain("Nightly script");
  });
  it("searches title and folder, and counts only hidden matches", () => {
    expect(titles(arrange(all, { query: " PLANS ", showHeadless: false, showSubfolders: true, openId: null }).visible)).toEqual(["Plans"]);
    expect(titles(arrange(all, { query: "plans/", showHeadless: false, showSubfolders: true, openId: null }).visible)).toEqual(["Plans"]);
    expect(arrange(all, { query: "nightly", showHeadless: false, showSubfolders: true, openId: null })).toEqual({ visible: [], found: [], hidden: 1, hiddenSubfolders: 0 });
  });
});

describe("matches inside conversations", () => {
  const hit = (session: SessionSummary): SearchHit => ({ id: session.id, snippet: [{ text: "ferry", hit: true }] });
  const search = { query: "ferry", showHeadless: false, showSubfolders: true, openId: null };
  it("lists them apart from matching titles, each session once", () => {
    const titled = s(6, "Ferry times");
    const { visible, found } = arrange([...all, titled], { ...search, hits: [hit(titled), hit(mine)] });
    expect(titles(visible)).toEqual(["Ferry times"]);
    expect(found.map((f) => f.session.title)).toEqual(["Mine"]);
  });
  it("counts those in hidden headless sessions, and follows the switches", () => {
    expect(arrange(all, { ...search, hits: [hit(script)] })).toEqual({ visible: [], found: [], hidden: 1, hiddenSubfolders: 0 });
    expect(arrange(all, { ...search, showHeadless: true, hits: [hit(script)] }).found).toHaveLength(1);
    expect(arrange(all, { ...search, showSubfolders: false, hits: [hit(sub)] })).toEqual({ visible: [], found: [], hidden: 0, hiddenSubfolders: 1 });
    const ferry = s(7, "Ferry script", { folder: "plans", headless: true });
    expect(arrange([ferry], { ...search, showSubfolders: false })).toMatchObject({ hidden: 0, hiddenSubfolders: 1 });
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

it("walks through the sidebar from top to bottom", () => {
  const at = (n: number, state: SessionSummary["state"]): SessionSummary => ({
    id: parseSessionId(`00000000-0000-4000-8000-00000000000${String(n)}`), title: String(n), state, endedWithError: false, updatedAt: "2026-12-20T10:00:00Z", folder: null, headless: false, status: null, doing: null,
  });
  const [gone, ended, running] = [at(1, "archived"), at(2, "ended"), at(3, "running")];
  const next = (from: SessionSummary | null, by: 1 | -1): string | undefined => neighbour([gone, ended, running], from?.id ?? null, by)?.title;
  expect([next(null, 1), next(running, 1), next(ended, 1), next(gone, 1), next(running, -1), next(gone, -1)]).toEqual(["3", "2", "1", undefined, undefined, "2"]);
});
