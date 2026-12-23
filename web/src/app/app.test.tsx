// @vitest-environment jsdom
import { render } from "preact";
import { expect, it, vi, onTestFinished } from "vitest";
import { parseSessionId, type NookApi } from "@nook/contract";
import { createMockApi } from "../api/mock";
import { App } from "./app";
import { testRoot } from "../testRoot";

const ID = parseSessionId("3b9e2f1a-7c4d-4e8b-9a6f-1d2c3e4f5a6b");

it("says so when a linked session does not exist, even if the list arrives later", async () => {
  window.location.hash = `#/session/${ID}`;
  let arrive = (): void => undefined;
  const listed = new Promise<void>((resolve) => { arrive = resolve; });
  const api: NookApi = {
    getWorkspace: () => Promise.resolve({ name: "traveling", path: "~/traveling" }),
    listSessions: async () => {
      await listed;
      return [{ id: parseSessionId("9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"), title: "Other", state: "ended", endedWithError: false, updatedAt: "2026-12-20T00:00:00Z", folder: null, headless: false, status: null, doing: null }];
    },
    getSession: () => Promise.reject(new Error("unknown session")),
    getContext: () => Promise.reject(new Error("unused")),
    getAllWorkspaces: () => Promise.reject(new Error("unused")),
    getSettings: () => Promise.reject(new Error("unused")),
    search: () => Promise.resolve([]),
    subscribe: () => () => undefined,
  };
  const root = testRoot();
  render(<App api={api} />, root);
  await new Promise((resolve) => { setTimeout(resolve, 50); }); // The session fails first.
  arrive();
  await vi.waitFor(() => { expect(root.textContent).toContain("Could not load this: unknown session"); });
});

it("opens the sidebar over the page, and closes it with Esc or a choice", async () => {
  window.matchMedia = (media) => Object.assign(new EventTarget(), { media, matches: false, onchange: null, addListener: () => undefined, removeListener: () => undefined });
  window.location.hash = "";
  const root = testRoot();
  document.body.append(root);
  onTestFinished(() => { root.remove(); });
  render(<App api={createMockApi("running", 0)} />, root);
  const shown = (): boolean => root.querySelector(".sidebar--shown") !== null;
  const show = async (): Promise<void> => {
    await vi.waitFor(() => { expect(root.querySelector(".toolbar__title")).not.toBeNull(); });
    const button = root.querySelector<HTMLButtonElement>(".toolbar__sidebar");
    button?.style.setProperty("display", "grid"); // jsdom does not know that the window is narrow.
    button?.click();
    await vi.waitFor(() => { expect(shown()).toBe(true); });
    expect(root.querySelector("main")?.hasAttribute("inert")).toBe(true);
    await new Promise((resolve) => { setTimeout(resolve, 50); }); // The effect that listens to Esc.
  };
  await show();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
  await vi.waitFor(() => { expect(shown()).toBe(false); });
  await vi.waitFor(() => { expect(document.activeElement?.className).toContain("toolbar__sidebar"); });
  await show();
  root.querySelectorAll<HTMLButtonElement>(".row")[2]?.click();
  await vi.waitFor(() => { expect(shown()).toBe(false); });
  await vi.waitFor(() => { expect(root.querySelector(".toolbar__title")?.textContent).toBe("Rail passes Germany to Portugal"); });
  expect(document.activeElement).toBe(document.body); // Enter copies the command in the dock.
});
