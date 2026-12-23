/** Which sessions the sidebar shows. Headless ones (`claude -p`) step back, so scripts do not bury your own work. */
import type { SessionId, SessionSummary } from "@nook/contract";

export interface Arranged {
  readonly visible: readonly SessionSummary[];
  /** Headless sessions that match the search but are not shown. */
  readonly hidden: number;
}

export interface Arrangement {
  readonly query: string;
  readonly showHeadless: boolean;
  readonly showSubfolders: boolean;
  readonly openId: SessionId | null;
}

export function arrange(sessions: readonly SessionSummary[], { query, showHeadless, showSubfolders, openId }: Arrangement): Arranged {
  const q = query.trim().toLowerCase();
  const matches = (s: SessionSummary): boolean =>
    q === "" || s.title.toLowerCase().includes(q) || (s.folder !== null && `${s.folder}/`.toLowerCase().includes(q));
  const matching = sessions.filter((s) => (showSubfolders || s.folder === null || s.id === openId) && matches(s));
  // What runs right now is always worth seeing, and the open session must not vanish from the list.
  const visible = matching.filter((s) => showHeadless || !s.headless || s.state === "running" || s.id === openId);
  return { visible, hidden: matching.length - visible.length };
}

/** The session to open when none is chosen: `sessions` are newest first. */
export function firstToOpen(sessions: readonly SessionSummary[]): SessionSummary | undefined {
  const mine = sessions.filter((s) => !s.headless);
  return mine.find((s) => s.state === "running") ?? mine[0] ?? sessions[0];
}
