import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename } from "node:path";
import type { Workspace } from "@nook/contract";

/** The home folder as `realpath` names it, like the folders nook opens: `HOME` can be a link or end in a slash. */
export function homeFolder(home = homedir()): string {
  if (home === "") return home; // realpath would take the current folder.
  try { return realpathSync(home); } catch { return home; }
}

export function displayPath(folder: string, home = homeFolder()): string {
  if (home === "") return folder;
  if (folder === home) return "~";
  return folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder;
}

export function describeWorkspace(folder: string): Workspace {
  return { name: basename(folder) || folder, path: displayPath(folder) };
}
