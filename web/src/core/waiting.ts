/**
 * The browser tab says when Claude stopped working while you looked elsewhere (#57): `(1) traveling · nook`.
 * A session you simply left open is idle too, so only one that was busy counts, until it works again.
 */
import { useEffect, useRef, useState } from "preact/hooks";
import type { ProcessStatus, SessionId, SessionSummary } from "@nook/contract";

const NONE: ReadonlySet<SessionId> = new Set();

export function useTabTitle(workspace: string | null, sessions: readonly SessionSummary[] | null): void {
  const [waiting, setWaiting] = useState(NONE);
  const before = useRef<ReadonlyMap<SessionId, ProcessStatus | null>>(new Map());

  useEffect(() => {
    if (sessions === null) return;
    const old = before.current;
    before.current = new Map(sessions.map((s) => [s.id, s.status]));
    setWaiting((was) => new Set(sessions.filter((s) =>
      (s.status === "idle" || s.status === "waiting") && !s.headless && (was.has(s.id) || (document.hidden && old.get(s.id) === "busy"))).map((s) => s.id)));
  }, [sessions]);

  useEffect(() => {
    const looked = (): void => { if (!document.hidden) setWaiting(NONE); };
    document.addEventListener("visibilitychange", looked);
    return () => { document.removeEventListener("visibilitychange", looked); };
  }, []);

  useEffect(() => {
    const name = workspace === null ? "nook" : `${workspace} · nook`;
    document.title = waiting.size === 0 ? name : `(${String(waiting.size)}) ${name}`;
  }, [workspace, waiting]);
}
