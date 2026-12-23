// @vitest-environment jsdom
import { h, render } from "preact";
import { expect, it, vi } from "vitest";
import { readPreferences, usePreferences, withFlags, type Preferences } from "./preference";

it("falls back to the defaults for anything it does not understand", () => {
  const defaults = { showSubfolders: true, showHeadless: false, resumeFlags: "" };
  for (const raw of [null, "", "{broken", "3", "null", "[]", '{"showHeadless":"yes","resumeFlags":3}']) expect(readPreferences(raw)).toEqual(defaults);
  expect(readPreferences('{"showSubfolders":false,"resumeFlags":"--verbose"}')).toEqual({ showSubfolders: false, showHeadless: false, resumeFlags: "--verbose" });
});
it("adds your flags to the resume command on one line", () => {
  expect(withFlags("claude --resume x", "")).toBe("claude --resume x");
  expect(withFlags("claude --resume x", "  --permission-mode\n plan ")).toBe("claude --resume x --permission-mode  plan");
  expect(withFlags("claude --resume x", '--name "a   b"')).toBe('claude --resume x --name "a   b"');
});

it("keeps what another tab changed in the meantime", async () => {
  window.localStorage.clear();
  type Change = (part: Partial<Preferences>) => void;
  const open = async (): Promise<{ now: () => Preferences; change: Change }> => {
    let latest: readonly [Preferences, Change] | null = null;
    render(h(function Tab() { latest = usePreferences(); return null; }, null), document.createElement("div"));
    await new Promise((resolve) => { setTimeout(resolve, 30); }); // Effects run after the first paint.
    const get = (): readonly [Preferences, Change] => { if (latest === null) throw new Error("not rendered"); return latest; };
    return { now: () => get()[0], change: (part) => { get()[1](part); } };
  };
  const [one, two] = [await open(), await open()];
  one.change({ resumeFlags: "--verbose" });
  two.change({ showHeadless: true });
  expect(readPreferences(window.localStorage.getItem("nook.preferences"))).toEqual({ showSubfolders: true, showHeadless: true, resumeFlags: "--verbose" });
  window.dispatchEvent(new StorageEvent("storage", { key: "nook.preferences" })); // What the browser sends to the other tabs.
  await vi.waitFor(() => { expect(one.now().showHeadless).toBe(true); });
});
