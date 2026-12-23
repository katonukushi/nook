// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { expect, it, vi } from "vitest";
import type { WorkspaceContext } from "@nook/contract";
import { createMockApi } from "../api/mock";
import type { ContextTab } from "../core/view";
import { testRoot } from "../testRoot";
import { ContextView } from "./contextView";

const texts = (root: HTMLElement, selector: string): string[] => [...root.querySelectorAll(selector)].map((el) => el.textContent);
async function show(tab: ContextTab, change: (context: WorkspaceContext) => Partial<WorkspaceContext> = () => ({}), onSession: (id: string) => void = () => undefined): Promise<HTMLElement> {
  const context = await createMockApi("running", 0).getContext();
  const root = testRoot();
  void act(() => { render(<ContextView context={{ ...context, ...change(context) }} now={Date.now()} tab={tab} onTab={() => undefined} onSession={onSession} />, root); });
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
