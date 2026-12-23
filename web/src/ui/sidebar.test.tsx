// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { describe, expect, it, vi } from "vitest";
import { parseSessionId, type SessionSummary } from "@nook/contract";
import { createMockApi } from "../api/mock";
import { letterOf, Sidebar } from "./sidebar";
import { testRoot } from "../testRoot";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const summary = (n: number, rest: Partial<SessionSummary>): SessionSummary => ({
  id: parseSessionId(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
  title: `Session ${String(n)}`, state: "ended", endedWithError: false, updatedAt: "2026-12-20T10:00:00Z", folder: null, headless: false, status: null, doing: null, ...rest,
});

function draw(sessions: readonly SessionSummary[], hints: number | null = null): HTMLElement {
  const root = testRoot();
  const none = (): void => undefined;
  void act(() => {
    render(
      <Sidebar
        api={createMockApi()} workspace={{ name: "traveling", path: "~/workspaces/traveling" }} sessions={sessions} openId={null} now={NOW} hints={hints}
        contextOpen={false} settingsOpen={false} preferences={{ showHeadless: false, showSubfolders: true, resumeFlags: "" }}
        onOpen={none} onPreference={none} onContext={none} onSettings={none}
      />, root);
  });
  return root;
}
/** Title, colour of the dot and second line of the only row. */
function row(rest: Partial<SessionSummary>): readonly (string | null | undefined)[] {
  const el = draw([summary(1, rest)]).querySelector(".row");
  const dot = [...el?.querySelector(".dot")?.classList ?? []].find((name) => name.startsWith("dot--"));
  return [dot, el?.querySelector(".row__second")?.textContent];
}

describe("session rows", () => {
  it("has a dot and a word only for what needs a look", () => {
    expect(row({ state: "running", status: "busy", doing: "Editing plans/lisbon.md" })).toEqual(["dot--running", "Editing plans/lisbon.md"]);
    expect(row({ state: "running", status: "busy" })).toEqual(["dot--running", "Working"]);
    expect(row({ state: "running", status: "unknown" })).toEqual(["dot--running", "Running"]);
    expect(row({ endedWithError: true })).toEqual(["dot--failed", "Ended with an error"]);
    expect(row({})).toEqual([undefined, undefined]);
    expect(row({ state: "archived" })).toEqual([undefined, undefined]);
  });
  it("waits for you when Claude is done as well as when it asks", () => {
    expect(row({ state: "running", status: "idle", doing: null })).toEqual(["dot--waiting", "Waits for you"]);
    expect(row({ state: "running", status: "waiting" })).toEqual(["dot--waiting", "Waits for you"]);
  });
  it("names the subfolder on the second line, after the state", () => {
    expect(row({ folder: "plans" })).toEqual([undefined, "in plans/"]);
    expect(row({ folder: "plans", endedWithError: true })).toEqual(["dot--failed", "Ended with an error · in plans/"]);
  });
});

describe("places", () => {
  it("starts with the workspace, its letter and its path, which a click copies", () => {
    const written = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText: written }, configurable: true });
    const head = draw([]).querySelector<HTMLButtonElement>(".workspace");
    expect(head?.textContent).toBe("ttraveling~/workspaces/traveling");
    head?.click();
    expect(written).toHaveBeenCalledWith("~/workspaces/traveling");
  });
  it("takes the first letter of a name that starts with a dot", () => {
    expect(letterOf(".claude")).toBe("c");
    expect(letterOf("Über uns")).toBe("Ü");
    expect(letterOf("...")).toBe(".");
  });
  it("counts the hints next to Context", () => {
    const places = (hints: number | null): (string | null)[] => [...draw([], hints).querySelectorAll(".place")].map((el) => el.textContent);
    expect(places(3)).toEqual(["Context3 hints", "Settings"]);
    expect(places(1)).toEqual(["Context1 hint", "Settings"]);
    expect(places(0)).toEqual(["Context", "Settings"]);
    expect(places(null)).toEqual(["Context", "Settings"]);
  });
});
