// Screenshots of every mock scenario from the built preview (web/dist), for
// reviewing UI changes without running anything. Run `npm run build:preview` first.
// CI uploads web/screenshots/ as the `ui-screenshots` artifact (frontend.yml).
import { access, mkdir, rm } from "node:fs/promises";
import { chromium } from "playwright";
import { preview } from "vite";
import { SCENARIOS } from "../src/api/mock.ts";

const out = "screenshots";
try {
  await access("dist/index.html");
} catch {
  console.error("dist/index.html is missing: run `npm run build:preview` first.");
  process.exit(1);
}
await rm(out, { recursive: true, force: true }); // no pictures of scenarios that are gone
await mkdir(out, { recursive: true });

const server = await preview({ preview: { port: 4173, strictPort: true }, logLevel: "warn" });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  const base = server.resolvedUrls?.local[0] ?? "http://localhost:4173/";
  for (const { id } of SCENARIOS) {
    await page.goto(`${base}?scenario=${id}`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.locator(".toolbar__title, .empty-state").first().waitFor();
    await page.screenshot({ path: `${out}/${id}.png` });
    console.log(`${out}/${id}.png`);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: `${out}/${id}-dark.png` });
    await page.emulateMedia({ colorScheme: "light" });
    // Next to a terminal.
    await page.setViewportSize({ width: 720, height: 900 });
    await page.screenshot({ path: `${out}/${id}-720.png` });
    if (id === "running") {
      await page.locator(".toolbar__sidebar").click();
      await page.screenshot({ path: `${out}/sidebar-720.png` });
      await page.keyboard.press("Escape");
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    if (id === "ended") {
      await page.keyboard.press("Meta+i");
      await page.locator(".details").waitFor();
      await page.screenshot({ path: `${out}/details.png` });
      await page.emulateMedia({ colorScheme: "dark" });
      await page.screenshot({ path: `${out}/details-dark.png` });
      await page.emulateMedia({ colorScheme: "light" });
      await page.keyboard.press("Escape");
      console.log(`${out}/details.png`);
      await page.locator(".search").click();
      await page.locator(".palette__field").fill("notes");
      await page.locator(".option__note mark").first().waitFor();
      await page.screenshot({ path: `${out}/palette.png` });
      await page.emulateMedia({ colorScheme: "dark" });
      await page.screenshot({ path: `${out}/palette-dark.png` });
      await page.emulateMedia({ colorScheme: "light" });
      await page.keyboard.press("Escape");
      console.log(`${out}/palette.png`);
    }
    if (id === "running") {
      // The states behind a click: background activity with a diff and output.
      await page.locator(".activity__summary").click();
      for (const row of await page.locator(".step--button").all()) await row.click();
      await page.locator(".conversation").evaluate((el) => { el.scrollTop = 0; });
      await page.screenshot({ path: `${out}/activity.png` });
      await page.emulateMedia({ colorScheme: "dark" });
      await page.screenshot({ path: `${out}/activity-dark.png` });
      await page.emulateMedia({ colorScheme: "light" });
      console.log(`${out}/activity.png`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
