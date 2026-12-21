/**
 * Serves the front end built with VITE_NOOK_BACKEND=server (`web/dist-server/`).
 * Only files inside that folder, never anything the path could climb out to.
 */
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json",
};

export interface StaticFile {
  readonly body: Buffer;
  readonly type: string;
  /** Vite fingerprints everything under assets/, so those never change. */
  readonly immutable: boolean;
}

export async function readStatic(root: string, pathname: string): Promise<StaticFile | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const relative = decoded === "/" ? "index.html" : normalize(decoded).replace(/^[/\\]+/, "");
  if (relative.startsWith("..") || relative.includes("\0")) return null;
  const file = join(root, relative);
  if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) return null;
  try {
    const body = await readFile(file);
    return {
      body,
      type: TYPES[extname(file)] ?? "application/octet-stream",
      immutable: relative.startsWith(`assets${sep}`),
    };
  } catch {
    return null;
  }
}
