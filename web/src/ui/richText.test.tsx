// @vitest-environment jsdom
import { render } from "preact";
import { describe, expect, it } from "vitest";
import { splitComments } from "./instructions";
import { RichText } from "./richText";
import { foldParts, settingLine } from "./contextView";
import { summarize } from "./conversation";
import { testRoot } from "../testRoot";

const html = (text: string): string => {
  const root = testRoot();
  render(<RichText text={text} />, root);
  return root.innerHTML;
};

describe("RichText (#32)", () => {
  it("draws paragraphs, emphasis, code and lists", () => {
    expect(html("I saved **Day 1** to `plans/a.md`.\n\n- one\n- two")).toBe(
      '<p>I saved <strong>Day 1</strong> to <code class="code">plans/a.md</code>.</p><ul><li>one</li><li>two</li></ul>',
    );
    expect(html("3. three\n4. four")).toBe('<ol start="3"><li>three</li><li>four</li></ol>');
  });
  it("draws headings, tables and code blocks", () => {
    expect(html("## Plan")).toContain('role="heading"');
    expect(html("| a | b |\n|---|--:|\n| 1 | 2 |")).toMatch(/<table>.*<th[^>]*>a<\/th>.*<td[^>]*right[^>]*>2<\/td>/);
    expect(html("```ts\nconst a = 1 < 2;\n```")).toContain("<code>const a = 1 &lt; 2;</code>");
  });
  it("never turns text into markup, loads nothing and links only to the web", () => {
    const out = html('<img src=x onerror=alert(1)>\n\n<script>x</script>\n\n![pic](https://evil.example/x.png) [a](javascript:alert(1)) [b](https://ok.example)');
    expect(out).not.toMatch(/<(img|script)/);
    expect(out).not.toContain('href="javascript');
    expect(out).toContain('<a href="https://ok.example" target="_blank" rel="noopener noreferrer">b</a>');
  });
  it("keeps single line breaks", () => {
    expect(html("one\ntwo")).toBe("<p>one<br>two</p>");
  });
  it("shows a reply it cannot draw as plain text instead of failing", () => {
    for (const text of [`${">".repeat(3000)} deep`, `${"- ".repeat(400)}deep`, "x ".repeat(300_000)]) {
      const root = testRoot();
      render(<RichText text={text} />, root);
      expect(root.querySelector(".md-plain")?.textContent).toBe(text);
    }
  });
  it("shows characters as they were written", () => {
    expect(html("a & b < c \"d\"")).toBe('<p>a &amp; b &lt; c "d"</p>');
  });
});

describe("summarize", () => {
  it("counts files once and names what was stopped", () => {
    expect(summarize([
      { kind: "read", path: "a", blocked: null }, { kind: "read", path: "a", blocked: null },
      { kind: "command", command: "x", blocked: "No", exitCode: 1, output: "", hiddenLines: 0 },
      { kind: "tool", name: "WebSearch", detail: "", blocked: null },
    ])).toBe("Read 1 file, ran 1 command, used 1 tool");
  });
});

describe("summarize as one sentence", () => {
  it("says file only once", () => {
    const [read, edit] = [{ kind: "read", path: "a", blocked: null }, { kind: "edit", path: "b", diff: [], blocked: null }] as const;
    expect(summarize([read, edit])).toBe("Read 1 file, edited 1");
    expect(summarize([edit])).toBe("Edited 1 file");
  });
});

describe("settingLine", () => {
  it("is a line to add inside the braces of a settings file", () => {
    const fix = { sandbox: { network: { allowedDomains: ["a.example", "b.example"] } } };
    const line = settingLine(JSON.stringify(fix));
    expect(line).toBe('"sandbox": { "network": { "allowedDomains": ["a.example", "b.example"] } }');
    expect(JSON.parse(`{${line}}`)).toEqual(fix);
    expect(settingLine('{"permissions":{"allow":["Bash(git push { x } *)"]}}')).toBe('"permissions": { "allow": ["Bash(git push { x } *)"] }');
  });
});

describe("foldParts", () => {
  it("adds up what is small, but never hides a single part behind a vague name", () => {
    const part = (label: string, chars: number): { label: string; count: number; chars: number } => ({ label, count: 1, chars });
    const five = [part("e", 1), part("a", 9), part("b", 8), part("c", 7), part("d", 6)];
    expect(foldParts(five).map((p) => p.label)).toEqual(["a", "b", "c", "d", "e"]);
    expect(foldParts([...five, part("f", 2)]).at(-1)).toEqual({ label: "Everything else", chars: 3, what: "f, e" });
  });
});

describe("splitComments", () => {
  it("marks HTML comments, also across lines", () => {
    expect(splitComments("a <!-- b\nc --> d\n")).toEqual([
      [{ text: "a ", hidden: false }, { text: "<!-- b", hidden: true }],
      [{ text: "c -->", hidden: true }, { text: " d", hidden: false }],
    ]);
  });
});
