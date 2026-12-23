/** Choices about what this browser shows. They never leave the browser: nook has no writable API. */
import { useCallback, useState } from "preact/hooks";

export interface Preferences {
  readonly showSubfolders: boolean;
  readonly showHeadless: boolean;
  /** Flags added to every `claude --resume`. */
  readonly resumeFlags: string;
}

const DEFAULTS: Preferences = { showSubfolders: true, showHeadless: false, resumeFlags: "" };
const KEY = "nook.preferences";

export function readPreferences(raw: string | null): Preferences {
  let value: unknown;
  try { value = JSON.parse(raw ?? "null"); } catch { return DEFAULTS; }
  if (typeof value !== "object" || value === null) return DEFAULTS;
  const pick = (key: string): unknown => new Map<string, unknown>(Object.entries(value)).get(key);
  const [subfolders, headless, flags] = [pick("showSubfolders"), pick("showHeadless"), pick("resumeFlags")];
  return {
    showSubfolders: typeof subfolders === "boolean" ? subfolders : DEFAULTS.showSubfolders,
    showHeadless: typeof headless === "boolean" ? headless : DEFAULTS.showHeadless,
    resumeFlags: typeof flags === "string" ? flags : DEFAULTS.resumeFlags,
  };
}

/** The resume command with the flags you always start with, on one line. */
export function withFlags(command: string, flags: string): string {
  return `${command} ${flags.replace(/\s+/g, " ").trim()}`.trimEnd();
}

function stored(): string | null {
  try { return window.localStorage.getItem(KEY); } catch { return null; }
}

export function usePreferences(): readonly [Preferences, (change: Partial<Preferences>) => void] {
  const [preferences, set] = useState(() => readPreferences(stored()));
  const change = useCallback((part: Partial<Preferences>) => {
    set((old) => {
      const next = { ...old, ...part };
      try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Private mode: it lasts until the tab closes. */ }
      return next;
    });
  }, []);
  return [preferences, change];
}
