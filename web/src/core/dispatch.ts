/**
 * The single exit point for user actions. Components never call the API for
 * commands directly; they call `dispatch(command)`. Every request is recorded,
 * so the dev panel can show what the front end asked the back end to do.
 */
import type { Command, CommandResult, NookApi } from "../api/contract";

export interface DispatchRecord {
  readonly seq: number;
  readonly at: Date;
  readonly command: Command;
  readonly result: CommandResult | "pending";
}

export type Dispatch = (command: Command) => Promise<CommandResult>;

export interface Dispatcher {
  readonly dispatch: Dispatch;
  records(): readonly DispatchRecord[];
  onChange(listener: (records: readonly DispatchRecord[]) => void): () => void;
}

export function createDispatcher(api: NookApi, keep = 50): Dispatcher {
  let records: readonly DispatchRecord[] = [];
  let seq = 0;
  const listeners = new Set<(records: readonly DispatchRecord[]) => void>();

  const update = (next: readonly DispatchRecord[]): void => {
    records = next.slice(-keep);
    for (const listener of listeners) listener(records);
  };

  const dispatch: Dispatch = async (command) => {
    seq += 1;
    const entry: DispatchRecord = { seq, at: new Date(), command, result: "pending" };
    update([...records, entry]);
    let result: CommandResult;
    try {
      result = await api.send(command);
    } catch (error: unknown) {
      result = { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    update(records.map((r) => (r.seq === entry.seq ? { ...r, result } : r)));
    return result;
  };

  return {
    dispatch,
    records: () => records,
    onChange(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
