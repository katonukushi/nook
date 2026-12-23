/** What the toolbar and the details panel say about a session, from its messages and facts. */
import type { Message, SessionDetail } from "@nook/contract";
import { plural } from "./numbers";
import { withFlags } from "./preference";
import { relativeTime, timeOfDay } from "./time";
import type { Prompt } from "./turns";

/** What to run to carry on in a terminal, or null while it runs there: a second `claude` would make two writers. */
export function commandOf({ summary, resumeCommand, restoreCommand }: SessionDetail, resumeFlags: string): string | null {
  if (summary.state === "running") return null;
  const resume = withFlags(resumeCommand, resumeFlags);
  return restoreCommand === null ? resume : `${restoreCommand} && ${resume}`;
}

export function promptsOf(messages: readonly Message[]): readonly Prompt[] {
  return messages.filter((m) => m.kind === "user");
}

export interface ChangedFile { readonly path: string; readonly added: number; readonly removed: number }

/** Files Claude changed with Edit or Write. An edit without a diff was stopped, failed, or is still running. */
export function changedFiles(messages: readonly Message[]): readonly ChangedFile[] {
  const files = new Map<string, ChangedFile>();
  for (const message of messages) {
    for (const step of message.kind === "activity" ? message.steps : []) {
      if (step.kind !== "edit" || step.blocked !== null || step.diff.length === 0) continue;
      const before = files.get(step.path);
      const lines = (kind: "add" | "remove"): number => step.diff.filter((l) => l.kind === kind).length;
      files.set(step.path, { path: step.path, added: (before?.added ?? 0) + lines("add"), removed: (before?.removed ?? 0) + lines("remove") });
    }
  }
  return [...files.values()];
}

/** "27 October", with the year when it is another one. */
export function longDay(iso: string, now: number): string {
  const at = new Date(iso);
  const year = at.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" } as const;
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "long", ...year });
}

/** "at 18:40", "yesterday at 18:40", "20 December at 18:40": what follows "Ended". */
export function whenEnded(iso: string, now: number): string {
  const day = new Date(iso).toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const at = `at ${timeOfDay(iso)}`;
  if (day === new Date(now).toDateString()) return at;
  return `${day === yesterday.toDateString() ? "yesterday" : longDay(iso, now)} ${at}`;
}

/** "since 14:02", "since 20 December at 14:02" */
export function since(iso: string, now: number): string {
  return `since ${whenEnded(iso, now).replace(/^at /, "")}`;
}

/** "for 4 min", or "" in the first minute. */
export function waitingFor(iso: string, now: number): string {
  const label = relativeTime(iso, now);
  return label === "now" ? "" : `for ${label}`;
}

/** The facts next to the title, the most important one first. */
export function factsOf({ summary, process, facts, messages }: SessionDetail, now: number): readonly string[] {
  const prompts = promptsOf(messages).length;
  const files = changedFiles(messages).length;
  const parts = [prompts > 0 ? plural(prompts, "prompt") : ""];
  if (summary.state === "archived") parts.unshift("Only in nook's backup", longDay(summary.updatedAt, now));
  else if (summary.state === "ended") {
    const ran = facts.startedAt === null ? "now" : relativeTime(facts.startedAt, Date.parse(summary.updatedAt));
    parts.unshift(`Ended ${summary.endedWithError ? "with an error " : ""}${whenEnded(summary.updatedAt, now)}`, ran === "now" ? "" : ran);
  } else {
    const waits = summary.status === "waiting" || summary.status === "idle";
    parts.unshift(waits ? `Waits for you ${waitingFor(summary.updatedAt, now)}`.trim() : `Running ${process === null ? "" : since(process.startedAt, now)}`.trim());
    parts.push(files > 0 ? `${plural(files, "file")} changed` : "");
  }
  return parts.filter((part) => part !== "");
}
