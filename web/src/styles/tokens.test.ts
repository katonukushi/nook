import { describe, expect, it } from "vitest";

const doc = Object.values(import.meta.glob<string>("../../../docs/design-1.0.md", { query: "?raw", import: "default", eager: true })).join("");
const files = import.meta.glob<string>("../**/*.css", { query: "?raw", import: "default", eager: true });
const tokens = files["./tokens.css"] ?? "";
const others = Object.entries(files).filter(([path]) => path !== "./tokens.css");

function colours(css: string): ReadonlyMap<string, string> {
  return new Map([...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map(([, name = "", hex = ""]) => [name, hex]));
}
const [lightCss = "", darkCss = ""] = tokens.split("@media (prefers-color-scheme: dark)");
const light = colours(lightCss), dark = colours(darkCss);

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [dim = 0, bright = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dim + 0.05);
}

describe("tokens", () => {
  it("has the colours of docs/design-1.0.md, light and dark", () => {
    const rows = [...doc.toLowerCase().matchAll(/\| `--([\w-]+)` \| `(#[0-9a-f]{6})` \| `(#[0-9a-f]{6})` \|/g)];
    expect(rows).toHaveLength(19);
    expect([...light]).toEqual(rows.map(([, name, hex]) => [name, hex]));
    expect([...dark]).toEqual(rows.map(([, name, , hex]) => [name, hex]));
  });

  it("keeps the selected look under the pointer", () => {
    const css = Object.values(files).join("\n");
    const open = [...css.matchAll(/\.([\w-]+)--open\b[^{}]*\{[^}]*background/g)].map(([, name = ""]) => name);
    const hovered = open.filter((name) => css.includes(`.${name}:hover {`));
    expect(hovered.length).toBeGreaterThan(0);
    expect(hovered.filter((name) => !css.includes(`.${name}--open:hover`))).toEqual([]);
  });

  it("is the only place with colour values", () => {
    expect(others.filter(([, css]) => /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i.test(css.replace(/\/\*[\s\S]*?\*\//g, ""))).map(([path]) => path)).toEqual([]);
  });

  it("defines every variable the stylesheets use", () => {
    const defined = new Set([...tokens.matchAll(/(--[\w-]+):/g)].map(([, name]) => name));
    const used = Object.values(files).flatMap((css) => [...css.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name));
    expect(used.filter((name) => !defined.has(name))).toEqual([]);
  });

  it.each([["light", light], ["dark", dark]] as const)("keeps text readable in %s", (_, theme) => {
    const surfaces = ["surface-window", "surface-sidebar", "surface-inset", "surface-selected", "surface-hover", "surface-floating"];
    const pairs = [
      ...["text-primary", "text-secondary", "text-tertiary"].flatMap((text) => surfaces.map((surface) => [text, surface] as const)),
      ["action-text", "action-fill"],
      ...["running", "waiting", "problem"].flatMap((state) => [...surfaces, `state-${state}-tint`].map((surface) => [`state-${state}`, surface] as const)),
    ] as const;
    const unreadable = pairs.filter(([text, surface]) => contrast(theme.get(text) ?? "#000000", theme.get(surface) ?? "#000000") < 4.5);
    expect(unreadable).toEqual([]);
  });
});
