/**
 * Figma: Status marker, Session row, Sidebar controls (workspace chip, new chat,
 * search), Sidebar footer. Opening a session and starting a new chat are
 * navigation (handled by the app); the gear is a command for the back end.
 */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { SessionId, SessionState, SessionSummary, Workspace } from "@nook/contract";
import { useDispatch } from "../core/context";
import { relativeTime } from "../core/time";
import { GearIcon } from "./icons";
import "./sidebar.css";

const STATE_LABEL: Readonly<Record<SessionState, string>> = {
  active: "Running",
  inactive: "Saved",
  archived: "Archived",
  error: "Failed",
};

export function StatusMarker({ state }: { readonly state: SessionState }): JSX.Element {
  return <span class={`marker marker--${state}`} role="img" aria-label={STATE_LABEL[state]} />;
}

export function SessionRow(props: {
  readonly session: SessionSummary;
  readonly open: boolean;
  readonly now: number;
  readonly onOpen: (id: SessionId) => void;
}): JSX.Element {
  const { session, open, now, onOpen } = props;
  return (
    <button
      type="button"
      class={`row${open ? " row--open" : ""}${session.state === "error" ? " row--error" : ""}`}
      aria-current={open ? "page" : undefined}
      onClick={() => { onOpen(session.id); }}
    >
      <StatusMarker state={session.state} />
      <span class="row__title type-ui-body">{session.title}</span>
      <span class="row__time type-metadata">{relativeTime(session.updatedAt, now)}</span>
    </button>
  );
}

export function WorkspaceChip({ workspace }: { readonly workspace: Workspace }): JSX.Element {
  return (
    <div class="chip">
      <span class="chip__dot" style={{ background: workspace.color }} />
      <span class="chip__name">{workspace.name}</span>
    </div>
  );
}

export function SidebarFooter({ workspace }: { readonly workspace: Workspace }): JSX.Element {
  const dispatch = useDispatch();
  return (
    <div class="footer">
      <span class="footer__mark" style={{ background: workspace.color }}>n</span>
      <span class="footer__text">
        <span class="type-ui-emphasis">nook</span>
        <span class="footer__path type-metadata">{workspace.path}</span>
      </span>
      <button type="button" class="icon-button" aria-label="Settings" onClick={() => { void dispatch({ type: "settings.open" }); }}>
        <GearIcon />
      </button>
    </div>
  );
}

interface Group { readonly label: string; readonly states: readonly SessionState[] }
const GROUPS: readonly Group[] = [
  { label: "Active", states: ["active"] },
  { label: "Earlier", states: ["inactive", "error"] },
  { label: "Archived from backup", states: ["archived"] },
];

export function Sidebar(props: {
  readonly workspace: Workspace;
  readonly sessions: readonly SessionSummary[];
  readonly openId: SessionId | null;
  readonly now: number;
  readonly onOpen: (id: SessionId) => void;
  readonly onNewChat: () => void;
}): JSX.Element {
  const { workspace, sessions, openId, now, onOpen, onNewChat } = props;
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = [...sessions]
    .filter((s) => q === "" || s.title.toLowerCase().includes(q))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  return (
    <aside class="sidebar">
      <WorkspaceChip workspace={workspace} />
      <button type="button" class="new-chat" onClick={onNewChat}>+ New chat</button>
      <input
        class="search type-ui-body"
        type="search"
        placeholder="Search this workspace"
        aria-label="Search this workspace"
        value={query}
        onInput={(e) => { setQuery(e.currentTarget.value); }}
      />
      <nav class="session-list" aria-label="Sessions">
        {GROUPS.map((group) => {
          const rows = visible.filter((s) => group.states.includes(s.state));
          if (rows.length === 0) return null;
          return (
            <section key={group.label}>
              <h3 class="group-label type-compact-label">{group.label}</h3>
              {rows.map((s) => <SessionRow key={s.id} session={s} open={s.id === openId} now={now} onOpen={onOpen} />)}
            </section>
          );
        })}
        {visible.length === 0 && <p class="empty-search type-ui-body">{q === "" ? "No sessions yet." : "No sessions match."}</p>}
      </nav>
      <SidebarFooter workspace={workspace} />
    </aside>
  );
}
