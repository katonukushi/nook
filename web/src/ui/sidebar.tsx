/**
 * Figma: Status marker, Session row, Sidebar controls (workspace chip, search), Sidebar footer.
 * The chip opens what Claude reads and uses in this workspace.
 */
import type { JSX } from "preact";
import { useMemo, useState } from "preact/hooks";
import type { NookApi, SearchHit, SessionId, SessionState, SessionSummary, Workspace } from "@nook/contract";
import { plural } from "../core/numbers";
import type { Preferences } from "../core/preference";
import { useSearch } from "../core/search";
import { arrange } from "../core/sessionList";
import { relativeTime } from "../core/time";
import { useCopy } from "./copyButton";
import { SettingsIcon } from "./icons";
import "./sidebar.css";

/** The three states, plus the marker for "ended with an error". */
export type Marker = SessionState | "failed";
const STATE_LABEL: Readonly<Record<Marker, string>> = { running: "Running", ended: "Ended", archived: "Archived", failed: "Ended with an error" };
export const STATE_TAG: Readonly<Record<Marker, string>> = { running: "running", ended: "ended", archived: "archived", failed: "failed" };

export function markerOf(session: SessionSummary): Marker {
  return session.endedWithError ? "failed" : session.state;
}

export function StatusMarker({ state }: { readonly state: Marker }): JSX.Element {
  return <span class={`marker marker--${state}`} role="img" aria-label={STATE_LABEL[state]} />;
}

function SessionRow(props: {
  readonly session: SessionSummary;
  readonly open: boolean;
  readonly now: number;
  readonly onOpen: (id: SessionId) => void;
  /** Where the search found it, when that is not the title. */
  readonly snippet?: SearchHit["snippet"];
}): JSX.Element {
  const { session, open, now, onOpen, snippet } = props;
  const marker = markerOf(session);
  return (
    <button
      type="button"
      class={`row row--${marker}${open ? " row--open" : ""}${snippet === undefined ? "" : " row--found"}`}
      aria-current={open ? "page" : undefined}
      title={session.folder === null ? session.title : `${session.title} (started in ${session.folder}/)`}
      onClick={() => { onOpen(session.id); }}
    >
      <StatusMarker state={marker} />
      <span class="row__title type-interface">
        {session.folder !== null && <span class="row__folder type-caption">{session.folder}/ </span>}
        {session.title}
      </span>
      <span class="row__time type-caption">{relativeTime(session.updatedAt, now)}</span>
      {snippet !== undefined && <span class="row__snippet type-caption">{snippet.map((part, i) => (part.hit ? <mark key={i}>{part.text}</mark> : part.text))}</span>}
    </button>
  );
}

function CopyPath({ path }: { readonly path: string }): JSX.Element {
  const [state, copy] = useCopy(path);
  return (
    <button type="button" class={`footer__path type-caption${state === "copied" ? " footer__path--copied" : ""}`} title={`Copy ${path}`} onClick={copy}>
      {state === "copied" ? "Copied" : state === "failed" ? "Not copied" : path}
    </button>
  );
}

const GROUPS: readonly { readonly label: string; readonly state: SessionState }[] = [
  { label: "Running", state: "running" },
  { label: "Earlier", state: "ended" },
  { label: "Archived from backup", state: "archived" },
];

export function Sidebar(props: {
  readonly api: NookApi;
  readonly workspace: Workspace;
  readonly sessions: readonly SessionSummary[];
  readonly openId: SessionId | null;
  readonly contextOpen: boolean;
  readonly now: number;
  readonly onOpen: (id: SessionId) => void;
  readonly settingsOpen: boolean;
  readonly preferences: Preferences;
  readonly onPreference: (change: Partial<Preferences>) => void;
  readonly onContext: () => void;
  readonly onSettings: () => void;
}): JSX.Element {
  const { api, workspace, sessions, openId, contextOpen, now, settingsOpen, preferences, onPreference, onOpen, onContext, onSettings } = props;
  const [query, setQuery] = useState("");
  const { showHeadless, showSubfolders } = preferences;
  // The clock is part of it: a running session is copied, and so searchable, every 30 seconds.
  const changed = useMemo(() => [sessions, now], [sessions, now]);
  const { hits, state: searchState } = useSearch(api, query, changed);
  const { visible, found, hidden } = arrange(sessions, { query, showHeadless, showSubfolders, openId, hits });
  const headless = sessions.some((s) => s.headless);

  return (
    <aside class="sidebar">
      <button
        type="button"
        class={`chip${contextOpen ? " chip--open" : ""}`}
        aria-current={contextOpen ? "page" : undefined}
        title={`What Claude reads and uses in ${workspace.name}`}
        onClick={onContext}
      >
        <span class="chip__dot" style={{ background: workspace.color }} />
        <span class="chip__name type-title">{workspace.name}</span>
      </button>
      <input
        class="search type-interface"
        type="search"
        placeholder="Search this workspace"
        aria-label="Search this workspace"
        value={query}
        onInput={(e) => { setQuery(e.currentTarget.value); }}
      />
      <nav class="session-list" aria-label="Sessions">
        {GROUPS.map((group) => {
          const rows = visible.filter((s) => s.state === group.state);
          if (rows.length === 0) return null;
          return (
            <section key={group.state}>
              <h2 class="group-label type-caption">{group.label}</h2>
              {rows.map((s) => <SessionRow key={s.id} session={s} open={s.id === openId} now={now} onOpen={onOpen} />)}
            </section>
          );
        })}
        {found.length > 0 && (
          <section>
            <h2 class="group-label type-caption">In conversations</h2>
            {found.map(({ session, snippet }) => <SessionRow key={session.id} session={session} snippet={snippet} open={session.id === openId} now={now} onOpen={onOpen} />)}
          </section>
        )}
        {searchState === "failed" && <p class="empty-search type-interface" role="status">Could not search the conversations. Only titles are filtered.</p>}
        {visible.length === 0 && hidden === 0 && searchState === "done" && found.length === 0 && query.trim() !== "" && <p class="empty-search type-interface">No sessions match.</p>}
        {headless && (hidden > 0 || showHeadless) && (
          <button type="button" class="headless type-caption" title="Sessions of claude -p, started by scripts" onClick={() => { onPreference({ showHeadless: !showHeadless }); }}>
            {showHeadless ? "Hide headless sessions" : `Show ${plural(hidden, "headless session")}`}
          </button>
        )}
      </nav>
      <div class="footer">
        <span class="footer__mark type-title" style={{ background: workspace.color }}>n</span>
        <span class="footer__text">
          <span class="type-interface-strong">nook</span>
          <CopyPath path={workspace.path} />
        </span>
        <button type="button" class={`gear${settingsOpen ? " gear--open" : ""}`} aria-label="Settings" title="Settings" aria-current={settingsOpen ? "page" : undefined} onClick={onSettings}>
          <SettingsIcon />
        </button>
      </div>
    </aside>
  );
}
