/**
 * `nook restore <ID>` (#17): puts an archived transcript and those of its subagents back where `claude --resume` looks for it.
 * The only thing in nook that writes into Claude Code's folder, and only ever a file that is not there or empty.
 */
import { constants } from "node:fs";
import { copyFile, mkdir, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { SessionId } from "@nook/contract";
import { isSubagentFile } from "./backup/backup.ts";
import { isRecord, parseJson, text } from "./json.ts";
import { encodeProjectFolder } from "./sessions/store.ts";

export type Restored =
  | { readonly ok: true; readonly workspace: string }
  | { readonly ok: false; readonly error: string };

/** False when the target is there already. */
async function copyNew(from: string, to: string, overEmpty = false): Promise<boolean> {
  try {
    await copyFile(from, to, overEmpty ? 0 : constants.COPYFILE_EXCL);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") return false;
    throw error;
  }
}

async function restoreSubagents(from: string, to: string): Promise<void> {
  let names: string[];
  try { names = await readdir(from); } catch { return; }
  await mkdir(to, { recursive: true, mode: 0o700 });
  for (const name of names.filter(isSubagentFile)) await copyNew(join(from, name), join(to, name));
}

export async function restoreSession(id: SessionId, dataFolder: string, configFolder: string): Promise<Restored> {
  const root = join(dataFolder, "backup");
  let folders: string[];
  try { folders = await readdir(root); } catch { folders = []; }
  for (const folder of folders) {
    const copy = join(root, folder, `${id}.jsonl`);
    try { await stat(copy); } catch { continue; }
    const marker = parseJson(await readFile(join(root, folder, "workspace.json"), "utf8"));
    const workspace = isRecord(marker) ? text(marker, "path") : undefined;
    if (workspace === undefined) return { ok: false, error: `the backup does not say which folder ${id} belongs to` };
    const target = join(configFolder, "projects", encodeProjectFolder(workspace));
    await mkdir(target, { recursive: true, mode: 0o700 });
    const file = join(target, `${id}.jsonl`);
    const size = await stat(file).then((s) => s.size, () => null);
    const nothingToDo = { ok: false, error: `Claude Code still has session ${id}: nothing to restore` } as const;
    if (size !== null && size > 0) return nothingToDo;
    // The transcript comes last: when something fails before it, the command can simply run again.
    await restoreSubagents(join(root, folder, id, "subagents"), join(target, id, "subagents"));
    return await copyNew(copy, file, size === 0) ? { ok: true, workspace } : nothingToDo;
  }
  return { ok: false, error: `session ${id} is not in nook's backup` };
}
