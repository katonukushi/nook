import { homedir } from "node:os";
import { basename } from "node:path";
import type { Workspace } from "@nook/contract";

/** The Figma default accent (`--workspace-default-accent`); colours per workspace come with M3. */
const DEFAULT_COLOR = "#3f8a5f";

export function displayPath(folder: string, home = homedir()): string {
  if (folder === home) return "~";
  return folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder;
}

export function describeWorkspace(folder: string): Workspace {
  return { name: basename(folder) || folder, path: displayPath(folder), color: DEFAULT_COLOR };
}
