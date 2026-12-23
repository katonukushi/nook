/**
 * Runs a task again whenever it is asked to, but never twice at the same time: calls that
 * arrive while it runs lead to exactly one more run. Used to read a session again after events.
 */
export interface Refresher {
  run(): void;
  /** No run starts or restarts after this. */
  stop(): void;
}

export function createRefresher(task: () => Promise<void>): Refresher {
  const state = { running: false, again: false, stopped: false };
  const start = async (): Promise<void> => {
    state.running = true;
    await task();
    state.running = false;
    if (state.again && !state.stopped) {
      state.again = false;
      await start();
    }
  };
  return {
    run() {
      if (state.stopped) return;
      if (state.running) state.again = true;
      else void start();
    },
    stop() { state.stopped = true; },
  };
}
