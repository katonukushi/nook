/**
 * Wires the screens together. Holds only what the back end told it plus which screen is
 * showing. Events say what changed; the app then reads it again (docs/api.md).
 */
import type { JSX } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { AllWorkspaces, NookApi, NookSettings, SessionDetail, SessionSummary, Workspace, WorkspaceContext } from "@nook/contract";
import { findScenario, type MockApi, type ScenarioId } from "../api/mock";
import { createRefresher, type Refresher } from "../core/refresher";
import { usePreferences } from "../core/preference";
import { arrange, firstToOpen } from "../core/sessionList";
import { hashOf, viewFromHash, type View } from "../core/view";
import { DevPanel } from "../dev/devPanel";
import { ContextView } from "../ui/contextView";
import { useTabTitle } from "../core/waiting";
import { SessionView } from "../ui/sessionView";
import { Settings } from "../ui/settings";
import { Sidebar } from "../ui/sidebar";
import { OpenSidebar, Toolbar } from "../ui/toolbar";
import { Palette, type Command } from "../ui/palette";
import { ContextIcon, DetailsIcon, SettingsIcon, TerminalIcon } from "../ui/icons";
import { commandOf } from "../core/sessionFacts";

export interface AppProps {
  readonly api: NookApi;
  /** Present only with the mock back end. */
  readonly mock?: MockApi;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => { setNow(Date.now()); }, 30_000);
    return () => { clearInterval(timer); };
  }, []);
  return now;
}

/** The view in the URL. Null: nothing chosen yet, so the newest session opens. */
function useView(): readonly [View | null, (view: View) => void] {
  const [view, setView] = useState(() => viewFromHash(window.location.hash));
  useEffect(() => {
    const read = (): void => { setView(viewFromHash(window.location.hash)); };
    window.addEventListener("hashchange", read);
    return () => { window.removeEventListener("hashchange", read); };
  }, []);
  const open = useCallback((next: View) => { window.location.hash = hashOf(next); setView(next); }, []);
  return [view, open];
}

export function App({ api, mock }: AppProps): JSX.Element {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [sessions, setSessions] = useState<readonly SessionSummary[] | null>(null);
  const [chosen, go] = useView();
  /** Something was chosen while the sidebar or the palette lay over the page. */
  const picked = useRef(false);
  const open = (next: View): void => { picked.current = true; go(next); };
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [settings, setSettings] = useState<NookSettings | null>(null);
  const [preferences, setPreference] = usePreferences();
  const [context, setContext] = useState<WorkspaceContext | null>(null);
  const [allWorkspaces, setAllWorkspaces] = useState<AllWorkspaces | null>(null);
  /** Why the workspace could not be read, and why the open view could not: one must not clear the other. */
  const [error, setError] = useState<string | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);
  const [scenario, setScenario] = useState<ScenarioId | null>(mock === undefined ? null : mock.scenario());
  const [detailsOpen, setDetailsOpen] = useState(false);
  /** Only matters in a narrow window, where the sidebar lies over the page. */
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const showSidebar = useCallback(() => { setSidebarOpen(true); }, []);
  const now = useNow();
  useTabTitle(workspace?.name ?? null, sessions);

  const newest = sessions === null ? undefined
    : firstToOpen(arrange(sessions, { ...preferences, query: "", openId: null }).visible) ?? firstToOpen(sessions);
  /** The newest session at the first look; a newer one must not replace what you are reading. */
  const [first, setFirst] = useState<View | null>(null);
  if (first === null && newest !== undefined) setFirst({ kind: "session", id: newest.id });
  const view = sessions?.length === 0 && (chosen === null || chosen.kind === "session") ? null : chosen ?? first;
  const openId = view?.kind === "session" ? view.id : null;
  const contextOpen = view?.kind === "context";
  const allOpen = view?.kind === "context" && view.tab === "workspaces";
  const settingsOpen = view?.kind === "settings";

  /** Reads whatever is on screen again. */
  const refresher = useRef<Refresher | null>(null);
  const openRef = useRef(openId);
  openRef.current = openId;

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const [w, s] = await Promise.all([api.getWorkspace(), api.listSessions()]);
        setWorkspace(w);
        setSessions(s);
        setError(null);
        // For the number of hints next to Context. Not worth an error: opening Context shows what is wrong.
        api.getContext().then(setContext, () => undefined);
      } catch (e) { setError(messageOf(e)); }
    };
    void load();
    return api.subscribe((event) => {
      switch (event.type) {
        case "sessions.changed": setSessions(event.sessions); break;
        case "session.changed": if (openRef.current === null || openRef.current === event.id) refresher.current?.run(); break;
      }
    }, () => { void load(); refresher.current?.run(); });
  }, [api]);

  useEffect(() => {
    if (openId === null && !contextOpen && !settingsOpen) return undefined;
    let live = true;
    setViewError(null);
    const next = createRefresher(async () => {
      try {
        if (settingsOpen) {
          const s = await api.getSettings();
          if (live) setSettings(s);
        } else if (openId === null) {
          const c = await api.getContext();
          if (live) setContext(c);
          // Only for its own tab: it looks at every transcript on this computer.
          const all = allOpen ? await api.getAllWorkspaces() : null;
          if (live && all !== null) setAllWorkspaces(all);
        } else {
          const d = await api.getSession(openId);
          if (live) setDetail(d);
        }
        if (live) setViewError(null);
      } catch (e) { if (live) setViewError(messageOf(e)); }
    });
    refresher.current = next;
    next.run();
    return () => { live = false; next.stop(); refresher.current = null; };
  }, [api, openId, contextOpen, allOpen, settingsOpen, scenario]);

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      setSidebarOpen(false);
      setPaletteOpen((open) => !open);
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); };
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const key = (e: KeyboardEvent): void => { if (e.key === "Escape" && document.querySelector("dialog[open]") === null) { e.preventDefault(); setSidebarOpen(false); } };
    const wide = window.matchMedia("(min-width: 960px)");
    const widened = (): void => { setSidebarOpen(false); };
    // Before the details panel sees the key.
    document.addEventListener("keydown", key, { capture: true });
    wide.addEventListener("change", widened);
    return () => { document.removeEventListener("keydown", key, { capture: true }); wide.removeEventListener("change", widened); };
  }, [sidebarOpen]);

  // After the sidebar, what had the focus is hidden again, or about to be: `activeElement` may still name it. Closed without
  // a choice, the button that opened it gets the focus. After a choice nothing does, so Enter copies the command in the dock.
  // The palette alone needs none of this: the browser gives the focus back when a dialog closes.
  const covered = sidebarOpen || paletteOpen;
  const viaSidebar = useRef(false);
  useEffect(() => {
    if (covered) { viaSidebar.current = sidebarOpen; picked.current = false; return; }
    const active = document.activeElement;
    if (viaSidebar.current && active instanceof HTMLElement && (active === document.body || active.getClientRects().length === 0)) {
      if (picked.current) active.blur(); else document.querySelector<HTMLElement>(".toolbar__sidebar")?.focus();
    }
    viaSidebar.current = false;
  }, [covered]);

  // A backup copy can fail or recover without any session changing.
  useEffect(() => { if (settingsOpen) refresher.current?.run(); }, [now, settingsOpen]);

  const chooseScenario = (id: ScenarioId): void => {
    if (mock === undefined) return;
    const url = new URL(window.location.href);
    url.searchParams.set("scenario", id);
    window.history.replaceState(null, "", url);
    mock.applyScenario(id);
    setScenario(id);
    const next = findScenario(id)?.view ?? null;
    if (next !== null) open(next);
  };

  if (workspace === null || sessions === null) {
    return error === null ? <p class="loading">Loading…</p> : <p class="fatal">Could not reach the nook back end: {error}</p>;
  }

  const shownSession = detail?.summary.id === openId ? detail : null;
  const carryOn = shownSession === null ? null : commandOf(shownSession, preferences.resumeFlags);
  const commands: readonly Command[] = [
    { group: "Places", label: "Context", note: "What Claude reads and can use here", icon: <ContextIcon />, action: { run: () => { open({ kind: "context", tab: "instructions" }); } } },
    { group: "Places", label: "Skills and tools", note: "What fills the context, and what is never used", icon: <ContextIcon />, action: { run: () => { open({ kind: "context", tab: "tools" }); } } },
    { group: "Places", label: "Permissions", note: "What stopped Claude, and the setting that allows it", icon: <ContextIcon />, action: { run: () => { open({ kind: "context", tab: "permissions" }); } } },
    { group: "Places", label: "All workspaces", note: "Which skills and servers you use where, and which nowhere", icon: <ContextIcon />, action: { run: () => { open({ kind: "context", tab: "workspaces" }); } } },
    { group: "Places", label: "Settings", icon: <SettingsIcon />, action: { run: () => { open({ kind: "settings" }); } } },
    ...(carryOn === null ? [] : [{ group: "Commands", label: "Copy the command to resume this session", note: carryOn, icon: <TerminalIcon />, action: { copy: carryOn } } as const]),
    ...(shownSession === null ? [] : [{ group: "Commands", label: detailsOpen ? "Hide the session details" : "Show the session details", icon: <DetailsIcon />, action: { run: () => { setDetailsOpen(!detailsOpen); } } } as const]),
    { group: "Commands", label: "Copy the path of this workspace", note: workspace.path, icon: <TerminalIcon />, action: { copy: workspace.path } },
  ];

  const main = (): JSX.Element => {
    if (view === null) {
      return (
        <>
          <Toolbar />
          <div class="empty-state">
            <h1 class="type-title">No sessions yet</h1>
            <p class="empty-state__text type-interface">Run <code class="type-code">claude</code> in this folder. Its sessions appear here by themselves.</p>
          </div>
        </>
      );
    }
    const waiting = <><Toolbar />{viewError === null ? <p class="loading">Loading…</p> : <p class="fatal">Could not load this: {viewError}</p>}</>;
    if (view.kind === "context") {
      return context === null ? waiting : (
        <ContextView
          context={context} all={allWorkspaces} error={viewError} now={now} tab={view.tab}
          onTab={(tab) => { open({ kind: "context", tab }); }}
          onSession={(id) => { open({ kind: "session", id }); }}
        />
      );
    }
    if (view.kind === "settings") {
      return settings === null ? waiting : <Settings settings={settings} sessions={sessions} preferences={preferences} now={now} onPreference={setPreference} onSession={(id) => { open({ kind: "session", id }); }} />;
    }
    if (detail?.summary.id !== view.id) return waiting;
    return (
      <SessionView
        key={detail.summary.id} session={detail} workspace={workspace} now={now} resumeFlags={preferences.resumeFlags}
        detailsOpen={detailsOpen} onDetails={setDetailsOpen}
      />
    );
  };

  /** Whatever you choose in the sidebar is what you want to see next. */
  const fromSidebar = (act: () => void) => (): void => { setSidebarOpen(false); act(); };
  return (
    <div class="app">
      <Sidebar
        shown={sidebarOpen}
        workspace={workspace} sessions={sessions} openId={openId} contextOpen={contextOpen} settingsOpen={settingsOpen} now={now} hints={context === null ? null : context.hints.length}
        preferences={preferences} onPreference={setPreference}
        onSearch={fromSidebar(() => { setPaletteOpen(true); })}
        onSettings={fromSidebar(() => { open({ kind: "settings" }); })}
        onOpen={(id) => { fromSidebar(() => { open({ kind: "session", id }); })(); }}
        onWalk={(id) => { go({ kind: "session", id }); }}
        onContext={fromSidebar(() => { open({ kind: "context", tab: "instructions" }); })}
      />
      {sidebarOpen && <div class="scrim" onClick={() => { setSidebarOpen(false); }} />}
      <OpenSidebar.Provider value={showSidebar}><main class="main" inert={sidebarOpen}>{main()}</main></OpenSidebar.Provider>
      {paletteOpen && (
        <Palette
          api={api} sessions={sessions} commands={commands} preferences={preferences} now={now}
          onOpen={(id) => { open({ kind: "session", id }); }} onPreference={setPreference} onClose={() => { setPaletteOpen(false); }}
        />
      )}
      {scenario !== null && <DevPanel scenario={scenario} onScenario={chooseScenario} />}
    </div>
  );
}
