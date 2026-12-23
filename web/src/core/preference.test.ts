import { expect, it } from "vitest";
import { readPreferences, withFlags } from "./preference";

it("falls back to the defaults for anything it does not understand", () => {
  const defaults = { showSubfolders: true, showHeadless: false, resumeFlags: "" };
  for (const raw of [null, "", "{broken", "3", "null", "[]", '{"showHeadless":"yes","resumeFlags":3}']) expect(readPreferences(raw)).toEqual(defaults);
  expect(readPreferences('{"showSubfolders":false,"resumeFlags":"--verbose"}')).toEqual({ showSubfolders: false, showHeadless: false, resumeFlags: "--verbose" });
});
it("adds your flags to the resume command on one line", () => {
  expect(withFlags("claude --resume x", "")).toBe("claude --resume x");
  expect(withFlags("claude --resume x", "  --permission-mode\n plan ")).toBe("claude --resume x --permission-mode plan");
});
