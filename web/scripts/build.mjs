// Finishes the static site in dist/ after `vite build` has written the web app:
// adds security headers and a 404 page for Cloudflare.
import { access, writeFile } from "node:fs/promises";

const out = "dist";
try {
  await access(`${out}/index.html`);
} catch {
  console.error("dist/index.html is missing: run `vite build` first.");
  process.exit(1);
}

await writeFile(`${out}/_headers`, [
  "/*",
  "  X-Robots-Tag: noindex",
  "  X-Frame-Options: DENY",
  "  Referrer-Policy: no-referrer",
  "  X-Content-Type-Options: nosniff",
  "",
].join("\n"));

await writeFile(`${out}/404.html`,
  '<!DOCTYPE html><meta charset="utf-8"><title>Not found</title>' +
  '<p style="font:16px system-ui;padding:2rem">Not found. <a href="/">Back to nook</a></p>\n');

console.log("dist/ ready");
