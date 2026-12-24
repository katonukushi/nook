// The front end in real browsers, on the mock back end: what jsdom cannot see.
// Every scenario at three widths, light and dark: no error, nothing too wide, no accessibility violation (axe).
// Then what a person does: palette, details, arrows, copy, sidebar, reload.
// `just browsers [names]`; CI runs all three (fullstack.yml).
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import * as playwright from "playwright";
import { preview } from "vite";
import { SCENARIOS } from "../src/api/mock.ts";

const names = process.argv.slice(2);
if (names.length === 0) { console.error("usage: node scripts/browsers.mjs chromium webkit firefox"); process.exit(2); }
const axe = await readFile(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const server = await preview({ preview: { port: 4174, strictPort: true }, logLevel: "warn" });
const base = server.resolvedUrls?.local[0] ?? "http://localhost:4174/";

async function check(name) {
  const problems = [];
  const expect = (ok, what) => { if (!ok) problems.push(what); };
  const browser = await playwright[name].launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
    if (name === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    let at = "";
    page.on("pageerror", (e) => problems.push(`${at}: ${e.message}`));
    // Firefox comments on a glyph of Roboto Mono that nook never shows.
    page.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !m.text().includes("downloadable font: glyf")) problems.push(`${at}: ${m.text()}`); });
    const open = async (id) => {
      at = id;
      await page.goto(`${base}?scenario=${id}`);
      await page.locator(".toolbar__title, .empty-state").first().waitFor({ state: "attached" });
      await page.evaluate(() => document.fonts.ready);
    };
    const audit = async (where) => {
      // The dev menu is not part of nook.
      const found = await page.evaluate(() => globalThis.axe.run({ exclude: [[".dev"]] }, { resultTypes: ["violations"] }));
      for (const { id, nodes } of found.violations) problems.push(`${where}: ${id} (${nodes.length}) ${nodes[0].target.join(" ")} ${nodes[0].any[0]?.message ?? ""}`);
    };

    for (const { id } of SCENARIOS) {
      await open(id);
      await page.evaluate(axe);
      for (const width of [1280, 720, 340]) {
        await page.setViewportSize({ width, height: 800 });
        const wide = await page.evaluate(() => {
          const out = [];
          if (document.documentElement.scrollWidth > innerWidth) out.push("page");
          for (const el of document.querySelectorAll(".main, .page, .conversation, .toolbar")) if (el.scrollWidth > el.clientWidth + 1) out.push(el.className);
          return out;
        });
        expect(wide.length === 0, `${id} at ${width}: too wide: ${wide.join(", ")}`);
        for (const colorScheme of ["light", "dark"]) {
          await page.emulateMedia({ colorScheme });
          await audit(`${id} at ${width}, ${colorScheme}`);
        }
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.emulateMedia({ colorScheme: "light" });
    }

    await open("running");
    await page.locator(".activity__summary").click();
    for (const step of await page.locator(".step--button").all()) await step.click();
    for (const more of await page.locator(".output__more").all()) await more.click();
    await page.evaluate(axe);
    await audit("activity");

    const title = () => page.locator(".toolbar__title").first().textContent();
    await open("ended");
    const first = await title();
    await page.keyboard.press("Meta+k");
    await page.locator(".palette__field").waitFor();
    await page.evaluate(axe);
    await audit("palette");
    await page.keyboard.type("notes");
    await page.locator(".option__note mark").first().waitFor();
    await page.keyboard.press("Enter");
    await page.locator(".palette").waitFor({ state: "detached" });
    await page.waitForFunction((t) => document.querySelector(".toolbar__title")?.textContent !== t, first);
    const second = await title();
    await page.reload();
    await page.locator(".turn").first().waitFor();
    expect(await title() === second, "a reload opens another session");
    await page.goBack();
    await page.waitForFunction((t) => document.querySelector(".toolbar__title")?.textContent === t, first);
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction((t) => document.querySelector(".toolbar__title")?.textContent !== t, first);

    await open("ended");
    await page.locator(".turn").first().waitFor();
    await page.keyboard.press("Enter");
    await page.locator(".dock .copy").filter({ hasText: "opied" }).waitFor();
    expect(await page.locator(".dock .copy").textContent().then((t) => t.trim()) === "Copied", "Enter does not copy the command");
    await page.keyboard.press("Meta+i");
    await page.locator(".details").waitFor();
    await page.evaluate(axe);
    await audit("details");
    await page.keyboard.press("Escape");
    await page.locator(".details").waitFor({ state: "detached" });

    await page.setViewportSize({ width: 720, height: 800 });
    await page.locator(".toolbar__sidebar").click();
    await page.locator(".sidebar--shown").waitFor();
    await audit("sidebar at 720");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.activeElement?.matches(".toolbar__sidebar"), undefined, { timeout: 1000 })
      .catch(() => { problems.push("the focus does not go back to the sidebar button"); });

    // A click into a code block leaves Enter and the arrows alone; Tab reaches it.
    await open("ended");
    await page.locator("pre").first().click();
    expect(await page.evaluate(() => document.activeElement === document.body), "a click into a code block takes the focus");
    const drag = async (selector) => {
      const box = await page.locator(selector).first().boundingBox();
      await page.mouse.move(box.x + 14, box.y + Math.min(16, box.height / 2));
      await page.mouse.down();
      await page.mouse.move(box.x + 120, box.y + Math.min(18, box.height / 2), { steps: 5 });
      await page.mouse.up();
      expect(await page.evaluate(() => getSelection().toString().length > 3), `text in ${selector} cannot be selected with the mouse`);
      expect(await page.evaluate(() => document.activeElement === document.body), `selecting text in ${selector} takes the focus`);
    };
    await drag("pre");
    await page.locator("pre").first().evaluate((el) => { el.focus(); });
    expect(await page.evaluate(() => document.activeElement?.tagName === "PRE"), "a code block cannot have the focus after a click");
    await open("settings");
    await drag("div.setting .setting__note");
  } catch (e) {
    problems.push(e.message.split("\n").slice(0, 3).join(" "));
  } finally { await browser.close(); }
  return problems;
}

try {
  const results = await Promise.allSettled(names.map(check));
  for (const [i, result] of results.entries()) {
    const problems = result.status === "fulfilled" ? result.value : [`did not start: ${String(result.reason.message).split("\n").map((l) => l.replace(/[║╔╗╚╝═]/g, "").trim()).filter((l) => l !== "").slice(0, 12).join(" / ")}`];
    if (problems.length === 0) console.log(`ok: ${names[i]}`);
    else { process.exitCode = 1; console.log(`${names[i]}: ${problems.length} problems`); for (const p of [...new Set(problems)].slice(0, 25)) console.log(`  ${p}`); }
  }
} finally { await server.close(); }
