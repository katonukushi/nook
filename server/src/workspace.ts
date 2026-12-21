import { homedir } from "node:os";
import { basename } from "node:path";
import type { ModelChoice, Workspace } from "@nook/contract";

/** The Figma default accent (`--workspace-default-accent`); colours per workspace come with M3. */
const DEFAULT_COLOR = "#3f8a5f";

/** Asking before tools run is the safe default until approvals are decided (#9). */
export const DEFAULT_MODEL: ModelChoice = { model: "opus-5.5", effort: "high", approval: "ask" };

export function displayPath(folder: string, home = homedir()): string {
  if (folder === home) return "~";
  return folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder;
}

export function describeWorkspace(folder: string, model: ModelChoice): Workspace {
  return { name: basename(folder) || folder, path: displayPath(folder), color: DEFAULT_COLOR, model };
}
