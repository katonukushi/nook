/** The conversation as a log: a turn is one prompt and everything that followed it. */
import type { Message } from "@nook/contract";

export type Prompt = Extract<Message, { kind: "user" }>;

export interface Turn {
  /** The id of its first message. */
  readonly key: string;
  /** Null at the start of a conversation that does not begin with a prompt. */
  readonly prompt: Prompt | null;
  readonly rest: readonly Exclude<Message, Prompt>[];
}

export function turnsOf(messages: readonly Message[]): readonly Turn[] {
  const turns: { key: string; prompt: Prompt | null; rest: Exclude<Message, Prompt>[] }[] = [];
  for (const message of messages) {
    if (message.kind === "user") { turns.push({ key: message.id, prompt: message, rest: [] }); continue; }
    const last = turns.at(-1);
    if (last === undefined) turns.push({ key: message.id, prompt: null, rest: [message] });
    else last.rest.push(message);
  }
  return turns;
}

/** Where a page of about `size` messages before `end` begins: at a prompt, but never more than two pages away. */
export function startOfPage(messages: readonly Message[], end: number, size: number): number {
  const wanted = Math.max(0, end - size);
  const furthest = Math.max(0, wanted - size);
  for (let i = wanted; i >= furthest; i--) if (messages[i]?.kind === "user") return i;
  return furthest;
}
