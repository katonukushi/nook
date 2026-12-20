import { describe, expect, it } from "vitest";
import { parseBlocks, parseInline } from "./richText";

describe("parseInline", () => {
  it("splits bold and code", () => {
    expect(parseInline("I saved **Day 1** to `plans/lisbon.md`.")).toEqual([
      { kind: "text", text: "I saved " },
      { kind: "bold", text: "Day 1" },
      { kind: "text", text: " to " },
      { kind: "code", text: "plans/lisbon.md" },
      { kind: "text", text: "." },
    ]);
  });
  it("keeps markup-looking text as text", () => {
    expect(parseInline("<b>hi</b>")).toEqual([{ kind: "text", text: "<b>hi</b>" }]);
  });
});

describe("parseBlocks", () => {
  it("groups paragraphs and bullet lists", () => {
    expect(parseBlocks("Plan:\n\n- one\n- two\n\nDone.")).toEqual([
      { kind: "paragraph", text: "Plan:" },
      { kind: "list", items: ["one", "two"] },
      { kind: "paragraph", text: "Done." },
    ]);
  });
});
