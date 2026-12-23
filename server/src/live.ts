/**
 * The live view (#41): notices when a transcript grows, appears or disappears, and when a
 * session starts, waits or stops. It looks at the files' size and time instead of using
 * file system events: whether a process still runs has to be asked anyway, and one simple
 * loop behaves the same on every system.
 */
import type { ServerEvent, SessionId } from "@nook/contract";
import type { WorkspaceStore } from "./sessions/workspaceStore.ts";

export interface Live {
  /** Resolves when no look is running any more. */
  stop(): Promise<void>;
}

export interface LiveOptions {
  readonly store: WorkspaceStore;
  readonly broadcast: (event: ServerEvent) => void;
  /** Whether a browser is listening. Without one nook only looks now and then, for the backup. */
  readonly watched: () => boolean;
  readonly everyMs?: number;
  readonly idleEveryMs?: number;
}

export function startLive({ store, broadcast, watched, everyMs = 700, idleEveryMs = 30_000 }: LiveOptions): Live {
  let sessions: string | null = null;
  let stamps: ReadonlyMap<SessionId, string> = new Map();
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let lookedAt = 0;

  const look = async (): Promise<void> => {
    const list = await store.list();
    const now = store.stamps();
    const text = JSON.stringify(list);
    if (sessions !== null) {
      if (text !== sessions) broadcast({ type: "sessions.changed", sessions: list });
      for (const id of new Set([...now.keys(), ...stamps.keys()])) {
        if (now.get(id) !== stamps.get(id)) broadcast({ type: "session.changed", id });
      }
    }
    sessions = text;
    stamps = new Map(now);
  };

  const tick = async (): Promise<void> => {
    if (watched() || Date.now() - lookedAt >= idleEveryMs) {
      lookedAt = Date.now();
      try { await look(); } catch (error) { console.error("nook: live view:", error); }
    }
    if (!stopped) timer = setTimeout(() => { current = tick(); }, everyMs);
  };
  let current = tick();

  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await current;
    },
  };
}
