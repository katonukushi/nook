/**
 * "New since you last looked": the newest message you had on screen, per session.
 * It stays in the browser, like every choice about the view (preference.ts).
 */
import { useEffect, useRef, useState } from "preact/hooks";
import type { Message, MessageId, SessionId } from "@nook/contract";

const KEY = "nook.seen";
/** Sessions to remember; the ones you looked at longest ago go first. */
const KEEP = 500;

function read(): ReadonlyMap<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(value)) return new Map();
    return new Map(value.flatMap((entry: unknown) =>
      Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string" ? [[entry[0], entry[1]] as const] : []));
  } catch { return new Map(); }
}

function remember(session: SessionId, message: MessageId): void {
  const seen = new Map(read());
  if (seen.get(session) === message) return;
  seen.delete(session);
  seen.set(session, message);
  try { localStorage.setItem(KEY, JSON.stringify([...seen].slice(-KEEP))); } catch { /* No storage: nothing is new next time. */ }
}

/** The first message after the last one you saw, or null. */
function firstNew(session: SessionId, messages: readonly Message[]): MessageId | null {
  const last = read().get(session);
  const at = messages.findIndex((m) => m.id === last);
  return at === -1 ? null : messages[at + 1]?.id ?? null;
}

/** The message to draw the line above. It stays where it is while you read, and moves when you come back to the tab. */
export function useNewSince(session: SessionId, messages: readonly Message[]): MessageId | null {
  const [marker, setMarker] = useState(() => firstNew(session, messages));
  const latest = useRef(messages);
  latest.current = messages;

  useEffect(() => {
    const look = (): void => {
      const newest = latest.current.at(-1);
      if (document.hidden || newest === undefined) return;
      const next = firstNew(session, latest.current);
      if (next !== null) setMarker(next);
      remember(session, newest.id);
    };
    document.addEventListener("visibilitychange", look);
    return () => { document.removeEventListener("visibilitychange", look); };
  }, [session]);

  useEffect(() => {
    const newest = messages.at(-1);
    if (newest !== undefined && !document.hidden) remember(session, newest.id);
  }, [session, messages]);

  return marker;
}
