import { readFileSync } from "node:fs";
import { isRecord, parseJson, text } from "./json.ts";

/** The only place that has it is server/package.json; the Nix package reads it there too. */
function read(): string {
  const parsed = parseJson(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  return (isRecord(parsed) ? text(parsed, "version") : undefined) ?? "unknown";
}

export const VERSION = read();
