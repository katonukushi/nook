// Builds the static site that Cloudflare serves, into dist/.
// Today: the HTML prototype. Later: the web UI from web/ (issue #7),
// which replaces the prototype at / once it exists.
import { cp, mkdir, rm, writeFile, access } from "node:fs/promises";

const out = "dist";
const exists = (p) => access(p).then(() => true, () => false);

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const hasWeb = await exists("web/index.html");
await cp(hasWeb ? "web" : "prototype", out, { recursive: true });
if (hasWeb) await cp("prototype", `${out}/prototype`, { recursive: true });

// Keep the preview out of search engines and framed pages.
await writeFile(`${out}/_headers`, [
  "/*",
  "  X-Robots-Tag: noindex",
  "  X-Frame-Options: DENY",
  "  Referrer-Policy: no-referrer",
  "",
].join("\n"));

await writeFile(`${out}/404.html`,
  '<!DOCTYPE html><meta charset="utf-8"><title>Not found</title>' +
  '<p style="font:16px system-ui;padding:2rem">Not found. <a href="/">Back to nook</a></p>\n');

console.log(`built ${out}/ from ${hasWeb ? "web/" : "prototype/"}`);
