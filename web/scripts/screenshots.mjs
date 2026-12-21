// Screenshots of every mock scenario from the built preview (web/dist), for
// reviewing UI changes without running anything. Run `npm run build:preview` first.
// CI uploads web/screenshots/ as the `ui-screenshots` artifact (frontend.yml).
import { access, mkdir } from "node:fs/promises";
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
await mkdir(out, { recursive: true });

const server = await preview({ preview: { port: 4173, strictPort: true }, logLevel: "warn" });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const base = server.resolvedUrls?.local[0] ?? "http://localhost:4173/";
  for (const { id } of SCENARIOS) {
    await page.goto(`${base}?scenario=${id}`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${out}/${id}.png` });
    console.log(`${out}/${id}.png`);
  }
} finally {
  await browser.close();
  await server.close();
}
