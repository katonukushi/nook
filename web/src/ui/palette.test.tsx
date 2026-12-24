// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { beforeEach, expect, it, vi } from "vitest";
import type { SearchHit, SessionSummary } from "@nook/contract";
import { createMockApi } from "../api/mock";
import type { Preferences } from "../core/preference";
import { testRoot } from "../testRoot";
import { Palette, type Command } from "./palette";

// jsdom has no modal dialogs.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function open() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
  Element.prototype.scrollIntoView = () => undefined;
});

const onOpen = vi.fn(), onClose = vi.fn(), onPreference = vi.fn(), goTo = vi.fn();
const commands: readonly Command[] = [
  { group: "Places", label: "Context", note: "What Claude reads", icon: <i />, action: { run: goTo } },
  { group: "Commands", label: "Copy the path", icon: <i />, action: { copy: "~/x" } },
];
async function show(options: { search?: () => Promise<readonly SearchHit[]>; change?: (s: SessionSummary) => SessionSummary; preferences?: Partial<Preferences> } = {}): Promise<{ root: HTMLElement; type: (text: string) => void; press: (key: string) => void; texts: (selector: string) => string[] }> {
  vi.clearAllMocks();
  const api = createMockApi("running", 0);
  const sessions = (await api.listSessions()).map(options.change ?? ((s) => s));
  const root = testRoot();
  void act(() => {
    render(
      <Palette
        api={options.search === undefined ? api : { search: options.search }} sessions={sessions} commands={commands} now={Date.now()}
        preferences={{ showHeadless: false, showSubfolders: true, resumeFlags: "", ...options.preferences }} onOpen={onOpen} onClose={onClose} onPreference={onPreference}
      />, root);
  });
  const field = root.querySelector("input");
  return {
    root,
    type: (text) => { void act(() => { if (field !== null) field.value = text; field?.dispatchEvent(new Event("input", { bubbles: true })); }); },
    press: (key) => { void act(() => { field?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); }); },
    texts: (selector) => [...root.querySelectorAll(selector)].map((el) => el.textContent),
  };
}

it("starts with recent sessions, places and commands", async () => {
  const { texts } = await show();
  expect(texts(".palette__group")).toEqual(["Sessions", "Places", "Commands"]);
  expect(texts(".option")).toHaveLength(5 + 2);
  expect(texts(".option--open .option__label")).toEqual(["Lisbon in March: 5-day plan"]);
});
it("finds titles first, then words inside conversations", async () => {
  const { texts, type } = await show();
  type("notes");
  expect(texts(".option__label")).toEqual(["Barcelona trip notes (Oct)"]);
  await vi.waitFor(() => { expect(texts(".palette__group")).toEqual(["Sessions", "In conversations"]); });
  expect(texts(".option__note mark")).toEqual(["notes", "notes", "notes"]);
});
it("goes with the arrows, around the ends, and opens with Enter", async () => {
  const { press, texts } = await show();
  press("ArrowUp");
  expect(texts(".option--open .option__label")).toEqual(["Copy the path"]);
  press("ArrowUp");
  press("Enter");
  expect(goTo).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
  press("ArrowDown"); press("ArrowDown"); press("ArrowDown");
  press("Enter");
  expect(onOpen).toHaveBeenCalledOnce();
});
it("says that it copied before it closes", async () => {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const { type, press, texts } = await show();
  type("path"); press("Enter");
  await vi.waitFor(() => { expect(texts(".option--open .option__label")).toEqual(["Copied"]); });
  expect(writeText).toHaveBeenCalledExactlyOnceWith("~/x");
  expect(onClose).not.toHaveBeenCalled();
  await vi.waitFor(() => { expect(onClose).toHaveBeenCalled(); }, 3000);
});
it("tells a failed search from one that finds nothing", async () => {
  const failed = await show({ search: () => Promise.reject(new Error("500")) });
  failed.type("zanzibar");
  await vi.waitFor(() => { expect(failed.texts(".palette__status")).toEqual(["Could not search the conversations. Only titles are searched."]); });
  const empty = await show();
  empty.type("zanzibar");
  await vi.waitFor(() => { expect(empty.texts(".palette__status")).toEqual(["No sessions match."]); });
});
it("offers the headless sessions that match, and stays open", async () => {
  const { type, press, texts } = await show({ change: (s) => ({ ...s, headless: s.state === "archived" }) });
  type("barcelona");
  expect(texts(".option__label")).toEqual(["Show 1 headless session"]);
  press("Enter");
  expect(onPreference).toHaveBeenCalledWith({ showHeadless: true });
  expect(onClose).not.toHaveBeenCalled();
});
it("tries again after a refused copy", async () => {
  const writeText = vi.fn<() => Promise<void>>(() => Promise.reject(new Error("denied")));
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const { type, press, texts } = await show();
  type("path"); press("Enter");
  await vi.waitFor(() => { expect(texts(".option__label")).toEqual(["Not copied"]); });
  writeText.mockImplementation(() => Promise.resolve());
  press("Enter");
  await vi.waitFor(() => { expect(texts(".option__label")).toEqual(["Copied"]); });
});
it("closes only for a click that began outside, and ignores a held Enter", async () => {
  const { root } = await show();
  const dialog = root.querySelector("dialog");
  const mouse = (target: Element | null, type: string): void => { void act(() => { target?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })); }); };
  mouse(root.querySelector("input"), "mousedown"); mouse(dialog, "click");
  void act(() => { root.querySelector("input")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true })); });
  expect(onClose).not.toHaveBeenCalled();
  mouse(dialog, "mousedown"); mouse(dialog, "click");
  expect(onClose).toHaveBeenCalledOnce();
});
it("does not take the Enter that ends an input method's composition", async () => {
  const { root, press } = await show();
  // Safari ends the composition first, and then sends an Enter that looks like any other.
  void act(() => { root.querySelector("input")?.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })); });
  press("Enter");
  expect(onOpen).not.toHaveBeenCalled();
  await new Promise((resolve) => { setTimeout(resolve, 120); });
  press("Enter");
  expect(onOpen).toHaveBeenCalledOnce();
});
it("says when only a hidden subfolder session matches, and shows it (#67)", async () => {
  const { root, type, press, texts } = await show({ preferences: { showSubfolders: false } });
  type("daily budget");
  expect(texts(".option__label")).toEqual(["Show 1 session from subfolders"]);
  expect(root.textContent).not.toContain("No sessions match");
  press("Enter");
  expect(onPreference).toHaveBeenCalledWith({ showSubfolders: true });
  expect(onClose).not.toHaveBeenCalled();
});
