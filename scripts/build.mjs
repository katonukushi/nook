// Finishes the static site in dist/ after `vite build` has written the web app.
// Adds the first HTML prototype at /prototype/, security headers and a 404 page.
// If there is no web app yet, the prototype is served at / instead.
import { cp, mkdir, writeFile, access } from "node:fs/promises";

const out = "dist";
const exists = (p) => access(p).then(() => true, () => false);

await mkdir(out, { recursive: true });
const hasApp = await exists(`${out}/index.html`);
await cp("prototype", hasApp ? `${out}/prototype` : out, { recursive: true });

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

console.log(`dist/ ready: ${hasApp ? "web app at /, prototype at /prototype/" : "prototype at /"}`);
