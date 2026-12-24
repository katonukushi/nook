// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { expect, it, vi } from "vitest";
import type { WorkspaceContext } from "@nook/contract";
import { createMockApi } from "../api/mock";
import { CONTEXT_TABS, type ContextTab } from "../core/view";
import { healthReport } from "./settings";
import { testRoot } from "../testRoot";
import { ContextView } from "./contextView";

const texts = (root: HTMLElement, selector: string): string[] => [...root.querySelectorAll(selector)].map((el) => el.textContent);
async function show(tab: ContextTab, change: (context: WorkspaceContext) => Partial<WorkspaceContext> = () => ({}), onSession: (id: string) => void = () => undefined): Promise<HTMLElement> {
  const api = createMockApi("running", 0);
  const [context, all] = [await api.getContext(), await api.getAllWorkspaces()];
  const root = testRoot();
  void act(() => { render(<ContextView context={{ ...context, ...change(context) }} all={all} error={null} now={Date.now()} tab={tab} onTab={() => undefined} onSession={onSession} />, root); });
  return root;
}

it("groups the files by when Claude reads them and opens the one it skips", async () => {
  const root = await show("instructions");
  expect(texts(root, ".files__label")).toEqual(["Read at every start, in this order", "Not read", "Read later, when Claude works there", "Memories, opened when needed"]);
  expect(texts(root, ".file__number").filter((n) => n !== "")).toEqual(["1", "2", "3", "4", "5"]);
  expect(texts(root, ".file--open .file__path")).toEqual(["AGENTS.md"]);
  expect(texts(root, ".notice__title")).toEqual(["Claude does not read this file here"]);
  expect(texts(root, ".snippet code")).toEqual(["@AGENTS.md", "claude-md-and-agents-md"]);
  expect(texts(root, ".toolbar__note")[0]).toMatch(/^About \d+ tokens at every start$/);
});
it("shows at most two notices, only about tools", async () => {
  expect(texts(await show("tools"), ".notice__title")).toEqual(["github is in every session here, but never used"]);
});
it("shows the setting of the row you choose", async () => {
  const root = await show("permissions");
  const setting = (): string | undefined => texts(root, ".section:first-child .snippet code")[0];
  expect(setting()).toContain("api.example-rail.eu");
  expect(texts(root, ".section:first-child .snippet__label")[0]).toContain('keep what "sandbox" already has');
  void act(() => { root.querySelectorAll<HTMLButtonElement>(".wanted")[1]?.click(); });
  expect(setting()).toContain("rates.csv");
  expect(texts(root, '.wanted[aria-pressed="true"]')).toEqual(["~/workspaces/shared/rates.csv"]);
});
it("opens the newest session of an interruption", async () => {
  const onSession = vi.fn();
  const root = await show("permissions", undefined, onSession);
  void act(() => { root.querySelector<HTMLButtonElement>(".link")?.click(); });
  expect(onSession).toHaveBeenCalledOnce();
});
it("folds long tables", async () => {
  const root = await show("tools", ({ capabilities }) => {
    const skill = capabilities.find((c) => c.kind === "skill");
    return { capabilities: skill === undefined ? [] : Array.from({ length: 12 }, (_, i) => ({ ...skill, name: `s${String(i)}` })) };
  });
  expect(texts(root, "tbody tr")).toHaveLength(8);
  void act(() => { root.querySelector<HTMLButtonElement>(".table__more")?.click(); });
  expect(texts(root, "tbody tr")).toHaveLength(12);
});

it("says where each skill and server is used, across workspaces", async () => {
  const root = await show("workspaces");
  expect(texts(root, ".toolbar__note")).toEqual(["From 41 sessions in 6 workspaces"]);
  expect(texts(root, ".notice__title")).toEqual(["github is in context in 5 workspaces, but used in none"]);
  const rows = [...root.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent));
  expect(rows[0]).toEqual(["github", "Nowhere", "930", "5 of 6", "Never"]);
  expect(rows[2]).toEqual(["rail-apiin traveling, budget", "traveling, budget", "140", "2 of 6", "14 calls, 5 d ago"]);
  expect(root.querySelectorAll("tbody tr")[2]?.querySelector(".col-wide span")?.getAttribute("title")).toBe("~/workspaces/traveling\n~/workspaces/budget");
});
it("says that reading every workspace takes a moment, and when it failed", async () => {
  const context = await createMockApi("running", 0).getContext();
  for (const [error, text] of [[null, "The first time takes a few seconds."], ["HTTP 500", "Could not load this: HTTP 500"]] as const) {
    const root = testRoot();
    void act(() => { render(<ContextView context={context} all={null} error={error} now={0} tab="workspaces" onTab={() => undefined} onSession={() => undefined} />, root); });
    expect(root.querySelector(".empty-page")?.textContent).toContain(text);
    expect(texts(root, '[aria-selected="true"], [aria-current], .tab--open')).toContain("All workspaces");
  }
});
it("keeps an old answer, but says so when it could not be read again", async () => {
  const api = createMockApi("running", 0);
  const [context, all] = [await api.getContext(), await api.getAllWorkspaces()];
  const root = testRoot();
  for (const tab of CONTEXT_TABS) {
    void act(() => { render(<ContextView context={context} all={all} error="HTTP 500" now={0} tab={tab} onTab={() => undefined} onSession={() => undefined} />, root); });
    expect(texts(root, ".notice__title")[0]).toBe("This may be out of date");
  }
  expect(root.querySelectorAll("tbody tr")).toHaveLength(6);
});

it("puts only plain names into the summary for a public issue", () => {
  const health = {
    claudeVersion: "2.1.0\nprivate", lines: 6, sessions: 1,
    kinds: [{ kind: "queue-operation", count: 3 }, { kind: "odd kind\nwith my text", count: 2 }, { kind: "/Users/me", count: 1 }, { kind: "not JSON", count: 4 }, { kind: "no type", count: 5 }],
  };
  expect(healthReport({ version: "0.1.0", health })).toBe("nook 0.1.0\nClaude Code unknown\nqueue-operation: 3\nnot JSON: 4\nno type: 5\nother: 3");
});
