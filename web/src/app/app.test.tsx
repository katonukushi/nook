// @vitest-environment jsdom
import { render } from "preact";
import { expect, it, vi } from "vitest";
import { parseSessionId, type NookApi } from "@nook/contract";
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
