import { describe, expect, it } from "vitest";
import type { CommandResult, NookApi } from "../api/contract";
import { createMockApi } from "../api/mock";
import { createDispatcher } from "./dispatch";
import { relativeTime } from "./time";

describe("dispatcher", () => {
  it("records every command and its result", async () => {
    const dispatcher = createDispatcher(createMockApi("conversation", 0));
    const seen: number[] = [];
    dispatcher.onChange((r) => seen.push(r.length));
    const result = await dispatcher.dispatch({ type: "settings.open" });
    expect(result).toEqual({ ok: true });
    const [record] = dispatcher.records();
    expect(record?.command).toEqual({ type: "settings.open" });
    expect(record?.result).toEqual({ ok: true });
    expect(seen.length).toBeGreaterThanOrEqual(2);
  });

  it("turns a failing back end into an error result", async () => {
    const broken: NookApi = {
      ...createMockApi("conversation", 0),
      send: (): Promise<CommandResult> => Promise.reject(new Error("offline")),
    };
    const result = await createDispatcher(broken).dispatch({ type: "actions.open" });
    expect(result).toEqual({ ok: false, error: "offline" });
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  const ago = (ms: number): string => new Date(now - ms).toISOString();
  const H = 3_600_000, D = 24 * H;
  it.each([
    [0, "now"], [2 * H, "2 h"], [26 * H, "Yesterday"], [3 * D, "3 d"], [9 * D, "Last week"], [47 * D, "47 d"],
  ])("%i ms ago is %s", (ms, label) => {
    expect(relativeTime(ago(ms), now)).toBe(label);
  });
});
