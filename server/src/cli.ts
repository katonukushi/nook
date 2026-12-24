#!/usr/bin/env node
/**
 * `nook [folder] [--port <n>]`: one nook server for one workspace folder, the current one by default,
 * bound to 127.0.0.1. Prints the link to open; the link carries the token (#8).
 * `nook restore <ID>`: puts an archived session back for `claude --resume` (#17).
 */
import { access, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isSessionId } from "@nook/contract";
import { startNook } from "./app.ts";
import { nookDataFolder } from "./backup/backup.ts";
import { restoreSession } from "./restore.ts";
import { newToken } from "./security.ts";
import { claudeConfigFolder, shellPath } from "./sessions/store.ts";
import { VERSION } from "./version.ts";
import { describeWorkspace, displayPath } from "./workspace.ts";

const USAGE = `usage: nook [folder] [--port <n>]   show the sessions of a folder (default: this one, port 4317; 0 picks a free port)
       nook restore <session id>    put an archived session back, so claude --resume finds it again
       nook --version
  NOOK_DATA_DIR   where nook keeps its session backup and index (default: ${nookDataFolder()})`;
const DEFAULT_PORT = 4317;
const WEB_ROOT = fileURLToPath(new URL("../../web/dist-server/", import.meta.url));

function fail(message: string): never {
  console.error(`nook: ${message}`);
  process.exit(2);
}

function parsePort(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PORT;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port > 65_535) fail(`not a port: ${value}\n${USAGE}`);
  return port;
}

async function main(): Promise<void> {
  let parsed;
  try {
    parsed = parseArgs({ allowPositionals: true, options: { port: { type: "string" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" } } });
  } catch (error) {
    fail(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`);
  }
  if (parsed.values.help === true) { console.log(USAGE); return; }
  if (parsed.values.version === true) { console.log(VERSION); return; }
  const [given = ".", ...extra] = parsed.positionals;
  if (given === "restore") {
    const [id, ...rest] = extra;
    if (id === undefined || rest.length > 0) fail(USAGE);
    if (!isSessionId(id)) fail(`not a session id: ${id}`);
    const restored = await restoreSession(id, nookDataFolder(), claudeConfigFolder());
    if (!restored.ok) fail(restored.error);
    console.log(`restored. Continue it with:\n  cd ${shellPath(displayPath(restored.workspace))} && claude --resume ${id}`);
    return;
  }
  if (extra.length > 0) fail(USAGE);

  let folder: string;
  try {
    folder = await realpath(given);
    if (!(await stat(folder)).isDirectory()) fail(`not a folder: ${given}`);
  } catch {
    fail(`no such folder: ${given}`);
  }

  const port = parsePort(parsed.values.port);
  let nook;
  try {
    nook = await startNook({ folder, port, token: newToken(), webRoot: WEB_ROOT, configFolder: claudeConfigFolder(), dataFolder: nookDataFolder() });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EADDRINUSE") {
      fail(`port ${String(port)} is busy (another nook?): pass --port <n>, or --port 0 for a free one`);
    }
    throw error;
  }

  const workspace = describeWorkspace(folder);
  console.log(`nook · ${workspace.name} (${workspace.path})`);
  console.log(`  ${nook.url}`);
  console.log(`  backup: ${nookDataFolder()}`);
  const configFolder = claudeConfigFolder();
  try { await access(configFolder); } catch {
    console.log(`  no Claude Code folder at ${displayPath(configFolder)} yet. If yours is somewhere else, set CLAUDE_CONFIG_DIR.`);
  }
  if (folder === homedir() || folder === "/") console.log("  this is no project: nook shows and copies the sessions of every folder in here that is not a git repository of its own.");
  console.log("  Ctrl+C stops it.");

  const stop = (): void => { nook.close().then(() => process.exit(0), () => process.exit(1)); };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

await main();
