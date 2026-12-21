/**
 * Wires the screens together. Holds only what the back end told it (workspace,
 * sessions, the open session) plus which screen is showing. Reads go through the
 * API's queries; every action goes through dispatch().
 */
import type { JSX } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { NookApi, SessionDetail, SessionId, SessionSummary, Workspace } from "@nook/contract";
import type { MockApi, ScenarioId } from "../api/mock";
import { findScenario } from "../api/mock";
import { DispatchContext } from "../core/context";
import type { Dispatcher } from "../core/dispatch";
import { withReply } from "../core/reply";
import { DevPanel } from "../dev/devPanel";
import { Composer } from "../ui/composer";
import { Conversation, EmptyState, Header } from "../ui/conversation";
import { Sidebar } from "../ui/sidebar";

type View = { readonly kind: "new" } | { readonly kind: "session"; readonly id: SessionId };

export interface AppProps {
  readonly api: NookApi;
  readonly dispatcher: Dispatcher;
  /** Present only with the mock back end. */
  readonly mock?: MockApi;
}

function initialView(mock: MockApi | undefined): View | null {
  if (!mock) return null;
  const scenario = findScenario(mock.scenario());
  if (!scenario) return null;
  return scenario.open === null ? { kind: "new" } : { kind: "session", id: scenario.open };
}

export function App({ api, dispatcher, mock }: AppProps): JSX.Element {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [sessions, setSessions] = useState<readonly SessionSummary[]>([]);
  const [view, setView] = useState<View | null>(() => initialView(mock));
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scenario, setScenario] = useState<ScenarioId | null>(mock ? mock.scenario() : null);
  const [now] = useState(() => Date.now());
  /** A chat the composer asked to start: opened as soon as the back end lists it. */
  const [opening, setOpening] = useState<SessionId | null>(null);

  /**
   * The open chat and how many events changed it. An event can overtake the
   * request that loads the chat; the loaded copy is then older and is dropped.
   */
  const openId = useRef<SessionId | null>(null);
  const updates = useRef(0);
  openId.current = view?.kind === "session" ? view.id : null;

  const fail = useCallback((e: unknown) => { setError(e instanceof Error ? e.message : String(e)); }, []);

  useEffect(() => {
    Promise.all([api.getWorkspace(), api.listSessions()])
      .then(([w, s]) => {
        setWorkspace(w);
        setSessions(s);
        setView((current) => current ?? (s[0] ? { kind: "session", id: s[0].id } : { kind: "new" }));
      })
      .catch(fail);
    return api.subscribe((event) => {
      switch (event.type) {
        case "workspace.changed": setWorkspace(event.workspace); break;
        case "sessions.changed": setSessions(event.sessions); break;
        case "session.changed":
          if (event.session.summary.id !== openId.current) break;
          updates.current += 1;
          setDetail(event.session);
          break;
        case "session.reply": setDetail((d) => (d?.summary.id === event.sessionId ? withReply(d, event.message) : d)); break;
      }
    });
  }, [api, fail]);

  useEffect(() => {
    if (opening === null || !sessions.some((s) => s.id === opening)) return;
    setView({ kind: "session", id: opening });
    setOpening(null);
  }, [opening, sessions]);

  useEffect(() => {
    if (view?.kind !== "session") { setDetail(null); return; }
    let live = true;
    const before = updates.current;
    api.getSession(view.id).then((d) => { if (live && updates.current === before) setDetail(d); }).catch(fail);
    return () => { live = false; };
  }, [api, view, fail]);

  const chooseScenario = (id: ScenarioId): void => {
    if (!mock) return;
    mock.applyScenario(id);
    setScenario(id);
    const s = findScenario(id);
    if (s) setView(s.open === null ? { kind: "new" } : { kind: "session", id: s.open });
    const url = new URL(window.location.href);
    url.searchParams.set("scenario", id);
    window.history.replaceState(null, "", url);
  };

  if (error !== null) return <p class="fatal">Could not reach the nook back end: {error}</p>;
  if (workspace === null || view === null) return <p class="loading">Loading…</p>;

  return (
    <DispatchContext.Provider value={dispatcher.dispatch}>
      <div class="app">
        <Sidebar
          workspace={workspace}
          sessions={sessions}
          openId={view.kind === "session" ? view.id : null}
          now={now}
          onOpen={(id) => { setView({ kind: "session", id }); }}
          onNewChat={() => { setView({ kind: "new" }); }}
        />
        <main class="main">
          {view.kind === "new" ? (
            <>
              <Header title="New chat" />
              <EmptyState workspace={workspace} />
              <Composer key="new" target={{ kind: "new" }} model={workspace.model} onCreate={setOpening} />
            </>
          ) : detail?.summary.id !== view.id ? (
            <p class="loading">Loading…</p>
          ) : (
            <>
              <Header title={detail.summary.title} state={detail.summary.state} resumeCommand={detail.resumeCommand} />
              <Conversation key={detail.summary.id} messages={detail.messages} sessionId={detail.summary.id} />
              <Composer key={detail.summary.id} target={{ kind: "session", session: detail }} model={workspace.model} />
            </>
          )}
        </main>
        {mock && scenario !== null && <DevPanel dispatcher={dispatcher} scenario={scenario} onScenario={chooseScenario} />}
      </div>
    </DispatchContext.Provider>
  );
}
