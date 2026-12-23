/**
 * `nook restore <ID>` (#17): puts an archived transcript back where `claude --resume` looks for it.
 * The only thing in nook that writes into Claude Code's folder, and only ever a file that is not there or empty.
 */
import { constants } from "node:fs";
import { copyFile, mkdir, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { SessionId } from "@nook/contract";
import { isRecord, parseJson, text } from "./json.ts";
import { encodeProjectFolder } from "./sessions/store.ts";

export type Restored =
  | { readonly ok: true; readonly workspace: string }
  | { readonly ok: false; readonly error: string };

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
    try {
      const empty = await stat(file).then((s) => s.size === 0, () => false);
      await copyFile(copy, file, empty ? 0 : constants.COPYFILE_EXCL);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EEXIST") {
        return { ok: false, error: `Claude Code still has session ${id}: nothing to restore` };
      }
      throw error;
    }
    return { ok: true, workspace };
  }
  return { ok: false, error: `session ${id} is not in nook's backup` };
}
