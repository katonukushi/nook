/**
 * What the settings screen shows (#48): where nook reads, what it keeps, when Claude Code cleans up,
 * and what nook did not understand. It only reports; choices about the view stay in the browser.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CleanupSetting, LeavingSession, NookSettings, ReadingHealth } from "@nook/contract";
import { backedUpFolders } from "./backup/backup.ts";
import { repositoryRoot } from "./context/files.ts";
import { isRecord, parseJson } from "./json.ts";
import { encodeProjectFolder, type SessionRecord } from "./sessions/store.ts";
import type { WorkspaceStore } from "./sessions/workspaceStore.ts";
import { VERSION } from "./version.ts";

export interface SettingsOptions {
  readonly folder: string;
  readonly configFolder: string;
  /** `CLAUDE_CONFIG_DIR` is set. */
  readonly configured: boolean;
  readonly dataFolder: string | null;
  readonly store: WorkspaceStore;
  readonly display: (path: string) => string;
  /** Settings an organisation sets for this machine. */
  readonly managedFile?: string;
}

const MANAGED_FILE = process.platform === "darwin" ? "/Library/Application Support/ClaudeCode/managed-settings.json" : "/etc/claude-code/managed-settings.json";
/** Claude Code's default for `cleanupPeriodDays`. */
const DEFAULT_DAYS = 30;

/** Claude Code's `cleanupPeriodDays` for a folder, and the file that sets it. */
export async function cleanup(options: Pick<SettingsOptions, "folder" | "configFolder" | "display" | "managedFile">): Promise<CleanupSetting> {
  const { folder, configFolder, display, managedFile = MANAGED_FILE } = options;
  // Local settings live at the root of the repository, unless that is the home folder; older versions left them in the start folder.
  const root = await repositoryRoot(folder);
  const local = [root === homedir() ? folder : root, folder].map((at) => join(at, ".claude", "settings.local.json"));
  // Claude Code's order: the first file that has the setting wins.
  for (const file of [managedFile, ...local, join(folder, ".claude", "settings.json"), join(configFolder, "settings.json")]) {
    let parsed: unknown;
    try { parsed = parseJson(await readFile(file, "utf8")); } catch { continue; }
    const days = isRecord(parsed) ? parsed["cleanupPeriodDays"] : undefined;
    if (typeof days === "number" && Number.isInteger(days) && days >= 1) return { days, source: display(file) };
  }
  return { days: DEFAULT_DAYS, source: null };
}

async function sizeOf(folder: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    try { total += (await stat(join(entry.parentPath, entry.name))).size; } catch { /* Gone while nook looked. */ }
  }
  return total;
}

/** `records`: newest first. */
function health(records: readonly SessionRecord[]): ReadingHealth {
  const kinds = new Map<string, number>();
  let sessions = 0;
  for (const { facts } of records) {
    if (facts.unknown.size > 0) sessions += 1;
    for (const [kind, count] of facts.unknown) kinds.set(kind, (kinds.get(kind) ?? 0) + count);
  }
  const sorted = [...kinds].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count);
  return {
    claudeVersion: records.find((r) => r.facts.claudeVersion !== null)?.facts.claudeVersion ?? null,
    lines: sorted.reduce((total, { count }) => total + count, 0), sessions, kinds: sorted,
  };
}

/** Seven days: enough to notice it in time, also after a week away. */
const SOON_MS = 7 * 24 * 60 * 60 * 1000;

function leavingSoon(records: readonly SessionRecord[]): readonly LeavingSession[] {
  return records.flatMap(({ summary: { id, title, state }, kept }): readonly LeavingSession[] =>
    kept.transcriptUntil === null || state === "running" || Date.parse(kept.transcriptUntil) - Date.now() > SOON_MS
      ? []
      : [{ id, title, until: kept.transcriptUntil, copied: kept.copy === "current" }],
  ).sort((a, b) => Number(a.copied) - Number(b.copied) || a.until.localeCompare(b.until));
}

export async function describeSettings(options: SettingsOptions): Promise<NookSettings> {
  const { folder, configFolder, configured, dataFolder, store, display } = options;
  const records = await store.allRecords();
  return {
    version: VERSION, configFolder: display(configFolder), configured,
    projectFolder: display(join(configFolder, "projects", encodeProjectFolder(folder))),
    transcripts: records.filter((r) => r.summary.folder === null).length,
    registryFolder: display(join(configFolder, "sessions")),
    backup: dataFolder === null ? null : {
      folder: display(dataFolder), bytes: await sizeOf(dataFolder), workspaces: backedUpFolders(dataFolder).length, ...store.backedUp(),
    },
    cleanup: await cleanup(options),
    leaving: leavingSoon(records),
    health: health(records),
  };
}
