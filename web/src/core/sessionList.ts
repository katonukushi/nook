/** Which sessions the sidebar shows. Headless ones (`claude -p`) step back, so scripts do not bury your own work. */
import type { SearchHit, SessionId, SessionState, SessionSummary } from "@nook/contract";

/** The groups of the sidebar. */
export const SESSION_STATES_IN_ORDER: readonly SessionState[] = ["running", "ended", "archived"];

export interface Arranged {
  readonly visible: readonly SessionSummary[];
  /** Those with the words only inside the conversation. */
  readonly found: readonly { readonly session: SessionSummary; readonly snippet: SearchHit["snippet"] }[];
  /** Headless sessions that match the search but are not shown. */
  readonly hidden: number;
  /** The same for sessions from subfolders. */
  readonly hiddenSubfolders: number;
}

export interface Arrangement {
  readonly query: string;
  readonly showHeadless: boolean;
  readonly showSubfolders: boolean;
  readonly openId: SessionId | null;
  /** What the search found inside conversations. */
  readonly hits?: readonly SearchHit[];
}

export function arrange(sessions: readonly SessionSummary[], { query, showHeadless, showSubfolders, openId, hits = [] }: Arrangement): Arranged {
  const q = query.trim().toLowerCase();
  const matches = (s: SessionSummary): boolean =>
    q === "" || s.title.toLowerCase().includes(q) || (s.folder !== null && `${s.folder}/`.toLowerCase().includes(q));
  const snippets = new Map(hits.map((hit) => [hit.id, hit.snippet]));
  const listed = (s: SessionSummary): boolean => showSubfolders || s.folder === null || s.id === openId;
  const inScope = sessions.filter(listed);
  // What runs right now is always worth seeing, and the open session must not vanish from the list.
  const shown = (s: SessionSummary): boolean => showHeadless || !s.headless || s.state === "running" || s.id === openId;
  const visible = inScope.filter((s) => matches(s) && shown(s));
  const found = inScope.flatMap((session) => {
    const snippet = snippets.get(session.id);
    return snippet === undefined || matches(session) || !shown(session) ? [] : [{ session, snippet }];
  });
  const wanted = (s: SessionSummary): boolean => matches(s) || snippets.has(s.id);
  return {
    visible, found,
    hidden: inScope.filter((s) => !shown(s) && wanted(s)).length,
    hiddenSubfolders: sessions.filter((s) => !listed(s) && wanted(s)).length,
  };
}

/** The one above or below in the sidebar, where the running sessions come first and the archived ones last. */
export function neighbour(visible: readonly SessionSummary[], openId: SessionId | null, by: 1 | -1): SessionSummary | undefined {
  const order = SESSION_STATES_IN_ORDER.flatMap((state) => visible.filter((s) => s.state === state));
  const at = order.findIndex((s) => s.id === openId);
  return at === -1 ? order[0] : order[at + by];
}

/** The session to open when none is chosen: `sessions` are newest first. */
export function firstToOpen(sessions: readonly SessionSummary[]): SessionSummary | undefined {
  const mine = sessions.filter((s) => !s.headless);
  return mine.find((s) => s.state === "running") ?? mine[0] ?? sessions[0];
}
