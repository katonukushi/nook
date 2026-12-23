/**
 * Figma: Sidebar (nook 1.0): the workspace, search and Context on top, the sessions in between, Settings at the bottom.
 * A row has a dot and a coloured word only when it needs a look.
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
import { ContextIcon, SearchIcon, SettingsIcon } from "./icons";
import "./sidebar.css";

/** What a session looks like at a glance. Only the first three have a dot. */
export type Marker = "running" | "waiting" | "failed" | "ended" | "archived";

export function markerOf({ state, status, endedWithError }: SessionSummary): Marker {
  if (state === "running") return status === "waiting" || status === "idle" ? "waiting" : "running";
  return endedWithError ? "failed" : state;
}

/** Figma: State dot. The word next to it says the same, so it is silent. */
export function StateDot({ marker }: { readonly marker: Marker }): JSX.Element | null {
  return marker === "ended" || marker === "archived" ? null : <span class={`dot dot--${marker}`} aria-hidden="true" />;
}

function secondLine({ status, doing, folder }: SessionSummary, marker: Marker): string {
  const state = marker === "running" ? doing ?? (status === "busy" ? "Working" : "Running") : marker === "waiting" ? "Waits for you" : marker === "failed" ? "Ended with an error" : "";
  return [state, folder === null ? "" : `in ${folder}/`].filter((part) => part !== "").join(" · ");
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
  const second = secondLine(session, marker);
  return (
    <button
      type="button"
      class={`row row--${marker}${open ? " row--open" : ""}`}
      aria-current={open ? "page" : undefined}
      title={session.folder === null ? session.title : `${session.title}\nin ${session.folder}/`}
      onClick={() => { onOpen(session.id); }}
    >
      <span class="row__dot"><StateDot marker={marker} /></span>
      <span class="row__text">
        <span class="row__line">
          <span class={`row__title ${open ? "type-interface-strong" : "type-interface"}`}>{session.title}</span>
          <span class="row__time type-caption">{relativeTime(session.updatedAt, now)}</span>
        </span>
        {second !== "" && <span class="row__second type-caption">{second}</span>}
        {snippet !== undefined && <span class="row__snippet type-caption">{snippet.map((part, i) => (part.hit ? <mark key={i}>{part.text}</mark> : part.text))}</span>}
      </span>
    </button>
  );
}

/** The letter mark of a workspace. */
export function letterOf(name: string): string {
  return /[\p{L}\p{N}]/u.exec(name)?.[0] ?? name.slice(0, 1);
}

/** Figma: the top of the Sidebar. A click copies the path. */
function WorkspaceHead({ workspace }: { readonly workspace: Workspace }): JSX.Element {
  const [state, copy] = useCopy(workspace.path);
  return (
    <button type="button" class="workspace" title={`Copy ${workspace.path}`} onClick={copy}>
      <span class="workspace__mark type-title" aria-hidden="true">{letterOf(workspace.name)}</span>
      <span class="workspace__text">
        <span class="workspace__name type-title">{workspace.name}</span>
        <span class={`workspace__path type-caption${state === "copied" ? " workspace__path--copied" : ""}`} aria-live="polite">
          {state === "copied" ? "Copied" : state === "failed" ? "Not copied" : workspace.path}
        </span>
      </span>
    </button>
  );
}

/** Figma: Place row. */
function Place(props: { readonly icon: JSX.Element; readonly label: string; readonly note?: string; readonly open: boolean; readonly onOpen: () => void }): JSX.Element {
  const { icon, label, note, open, onOpen } = props;
  return (
    <button type="button" class={`place${open ? " place--open" : ""}`} aria-current={open ? "page" : undefined} onClick={onOpen}>
      {icon}
      <span class={`place__label ${open ? "type-interface-strong" : "type-interface"}`}>{label}</span>
      {note !== undefined && <span class="place__note type-caption">{note}</span>}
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
  /** How many hints Context has; null while nook does not know. */
  readonly hints: number | null;
  readonly onOpen: (id: SessionId) => void;
  readonly settingsOpen: boolean;
  readonly preferences: Preferences;
  readonly onPreference: (change: Partial<Preferences>) => void;
  readonly onContext: () => void;
  readonly onSettings: () => void;
}): JSX.Element {
  const { api, workspace, sessions, openId, contextOpen, now, hints, settingsOpen, preferences, onPreference, onOpen, onContext, onSettings } = props;
  const [query, setQuery] = useState("");
  const { showHeadless, showSubfolders } = preferences;
  // The clock is part of it: a running session is copied, and so searchable, every 30 seconds.
  const changed = useMemo(() => [sessions, now], [sessions, now]);
  const { hits, state: searchState } = useSearch(api, query, changed);
  const { visible, found, hidden } = arrange(sessions, { query, showHeadless, showSubfolders, openId, hits });
  const headless = sessions.some((s) => s.headless);

  return (
    <aside class="sidebar">
      <WorkspaceHead workspace={workspace} />
      <label class="search">
        <SearchIcon />
        <input
          class="search__field type-interface"
          type="search"
          placeholder="Search"
          aria-label="Search this workspace"
          value={query}
          onInput={(e) => { setQuery(e.currentTarget.value); }}
        />
      </label>
      <Place icon={<ContextIcon />} label="Context" open={contextOpen} onOpen={onContext} {...(hints === null || hints === 0 ? {} : { note: plural(hints, "hint") })} />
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
      <Place icon={<SettingsIcon />} label="Settings" open={settingsOpen} onOpen={onSettings} />
    </aside>
  );
}
