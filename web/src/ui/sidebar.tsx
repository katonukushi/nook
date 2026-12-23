/**
 * Figma: Sidebar (nook 1.0): the workspace, search and Context on top, the sessions in between, Settings at the bottom.
 * A row has a dot and a coloured word only when it needs a look.
 */
import type { JSX, RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { SessionId, SessionState, SessionSummary, Workspace } from "@nook/contract";
import { plural } from "../core/numbers";
import type { Preferences } from "../core/preference";
import { arrange, neighbour, SESSION_STATES_IN_ORDER } from "../core/sessionList";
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
}): JSX.Element {
  const { session, open, now, onOpen } = props;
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

const GROUPS: Readonly<Record<SessionState, string>> = { running: "Running", ended: "Earlier", archived: "Archived from backup" };

/** ↑ and ↓ go to the next session, from the list or while no control has the focus. */
function useArrows(visible: readonly SessionSummary[], openId: SessionId | null, onOpen: (id: SessionId) => void): RefObject<HTMLElement> {
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const inList = e.target instanceof Node && list.current?.contains(e.target) === true;
      if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || (!inList && e.target !== document.body)) return;
      e.preventDefault();
      const next = neighbour(visible, openId, e.key === "ArrowDown" ? 1 : -1);
      if (next === undefined) return;
      onOpen(next.id);
      requestAnimationFrame(() => {
        const row = list.current?.querySelector<HTMLElement>(".row--open");
        if (inList) row?.focus(); else row?.scrollIntoView({ block: "nearest" });
      });
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); };
  }, [visible, openId, onOpen]);
  return list;
}

export function Sidebar(props: {
  /** Over the page, in a narrow window. A wide one always shows it. */
  readonly shown: boolean;
  readonly workspace: Workspace;
  readonly sessions: readonly SessionSummary[];
  readonly openId: SessionId | null;
  readonly contextOpen: boolean;
  readonly now: number;
  /** How many hints Context has; null while nook does not know. */
  readonly hints: number | null;
  readonly onOpen: (id: SessionId) => void;
  /** ↑ and ↓: like `onOpen`, but the sidebar stays, so you can go on. */
  readonly onWalk: (id: SessionId) => void;
  readonly settingsOpen: boolean;
  readonly preferences: Preferences;
  readonly onPreference: (change: Partial<Preferences>) => void;
  readonly onSearch: () => void;
  readonly onContext: () => void;
  readonly onSettings: () => void;
}): JSX.Element {
  const { shown, workspace, sessions, openId, contextOpen, now, hints, settingsOpen, preferences, onPreference, onOpen, onWalk, onSearch, onContext, onSettings } = props;
  const { showHeadless, showSubfolders } = preferences;
  const { visible, hidden } = arrange(sessions, { query: "", showHeadless, showSubfolders, openId });
  const headless = sessions.some((s) => s.headless);
  const list = useArrows(visible, openId, onWalk);

  const root = useRef<HTMLElement>(null);
  // The page behind it cannot have the focus while it is open.
  useEffect(() => { if (shown) root.current?.querySelector<HTMLElement>(".search")?.focus(); }, [shown]);

  return (
    <aside class={`sidebar${shown ? " sidebar--shown" : ""}`} ref={root}>
      <WorkspaceHead workspace={workspace} />
      <button type="button" class="search type-interface" aria-keyshortcuts="Meta+K Control+K" onClick={onSearch}>
        <SearchIcon /><span class="search__label">Search</span><kbd class="key type-caption">⌘K</kbd>
      </button>
      <Place icon={<ContextIcon />} label="Context" open={contextOpen} onOpen={onContext} {...(hints === null || hints === 0 ? {} : { note: plural(hints, "hint") })} />
      <nav class="session-list" aria-label="Sessions" ref={list}>
        {SESSION_STATES_IN_ORDER.map((state) => {
          const rows = visible.filter((s) => s.state === state);
          if (rows.length === 0) return null;
          return (
            <section key={state}>
              <h2 class="group-label type-caption">{GROUPS[state]}</h2>
              {rows.map((s) => <SessionRow key={s.id} session={s} open={s.id === openId} now={now} onOpen={onOpen} />)}
            </section>
          );
        })}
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
