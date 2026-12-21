import { describe, expect, it } from "vitest";
import { displayPath } from "./workspace.ts";

describe("displayPath", () => {
  it("shortens the home folder to ~", () => {
    expect(displayPath("/Users/a/workspaces/traveling", "/Users/a")).toBe("~/workspaces/traveling");
    expect(displayPath("/Users/a", "/Users/a")).toBe("~");
  });
  it("leaves other paths and look-alike prefixes alone", () => {
    expect(displayPath("/Users/ab/x", "/Users/a")).toBe("/Users/ab/x");
    expect(displayPath("/srv/x", "/Users/a")).toBe("/srv/x");
  });
});
