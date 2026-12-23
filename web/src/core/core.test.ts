import { describe, expect, it } from "vitest";
import { aboutTokens, bytes, plural, short } from "./numbers";
import { createRefresher } from "./refresher";
import { clock, relativeTime, timeAgo } from "./time";
import { hashOf, viewFromHash } from "./view";

const now = Date.parse("2026-12-20T12:00:00Z");
const ago = (ms: number): string => new Date(now - ms).toISOString();
const M = 60_000, H = 60 * M, D = 24 * H;

describe("time", () => {
  it.each([
    [0, "now", "just now"], [12 * M, "12 min", "12 min ago"], [2 * H, "2 h", "2 h ago"], [26 * H, "Yesterday", "yesterday"],
    [3 * D, "3 d", "3 d ago"], [9 * D, "Last week", "last week"], [47 * D, "47 d", "47 d ago"],
  ])("%i ms ago is %s", (ms, label, sentence) => {
    expect(relativeTime(ago(ms), now)).toBe(label);
    expect(timeAgo(ago(ms), now)).toBe(sentence);
  });
  it("shows the day only when it is not today", () => {
    expect(clock(ago(0), now)).toMatch(/^\d\d:\d\d$/);
    expect(clock(ago(3 * D), now)).toMatch(/^17 Dec, \d\d:\d\d$/);
    expect(clock(ago(400 * D), now)).toMatch(/2025, \d\d:\d\d$/);
  });
});

describe("numbers", () => {
  it("shortens", () => {
    expect([0, 950, 1000, 3210, 41_000, 999_600, 1_340_000].map(short)).toEqual(["0", "950", "1k", "3.2k", "41k", "1M", "1.3M"]);
    expect([500, 86_016, 45_000_000].map(bytes)).toEqual(["500 B", "84 KB", "42.9 MB"]);
    expect([plural(1, "line"), plural(1200, "line")]).toEqual(["1 line", "1,200 lines"]);
    expect([aboutTokens(3), aboutTokens(13_640)]).toEqual(["about 1 token", "about 3,410 tokens"]);
  });
});

describe("view", () => {
  it("survives the URL", () => {
    for (const hash of ["#/session/7f3a91c2-4b6e-4d1a-9c3e-2f8b5a6d1e07", "#/context/tools"]) {
      const view = viewFromHash(hash);
      expect(view === null ? null : hashOf(view)).toBe(hash);
    }
    expect(viewFromHash("")).toBeNull();
    expect(viewFromHash("#/session/../../x")).toBeNull();
    expect(viewFromHash("#/context/nonsense")).toEqual({ kind: "context", tab: "instructions" });
  });
});

describe("refresher", () => {
  it("never overlaps, and runs once more for calls that came in between", async () => {
    let running = 0, most = 0, runs = 0;
    const refresher = createRefresher(async () => {
      running += 1; runs += 1; most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
    });
    refresher.run(); refresher.run(); refresher.run();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect([runs, most]).toEqual([2, 1]);
    refresher.stop();
    refresher.run();
    expect(runs).toBe(2);
  });
});
