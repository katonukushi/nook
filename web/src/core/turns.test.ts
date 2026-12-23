import { describe, expect, it } from "vitest";
import { parseMessageId, type Message } from "@nook/contract";
import { startOfPage, turnsOf } from "./turns";

const prompt = (id: string): Message => ({ kind: "user", id: parseMessageId(id), text: id, at: null });
const reply = (id: string): Message => ({ kind: "assistant", id: parseMessageId(id), text: id });

describe("turns", () => {
  it("starts a turn at every prompt", () => {
    const turns = turnsOf([reply("a"), prompt("b"), reply("c"), reply("d"), prompt("e")]);
    expect(turns.map((t) => [t.key, t.prompt?.id, t.rest.map((m) => m.id)])).toEqual([["a", undefined, ["a"]], ["b", "b", ["c", "d"]], ["e", "e", []]]);
    expect(turnsOf([])).toEqual([]);
  });
  it("opens a page at a prompt, unless the turn is endless", () => {
    const messages = [prompt("a"), reply("b"), reply("c"), prompt("d"), reply("e"), reply("f")];
    expect(startOfPage(messages, 6, 2)).toBe(3);
    expect(startOfPage(messages, 6, 3)).toBe(3);
    expect(startOfPage(messages, 3, 2)).toBe(0);
    expect(startOfPage(messages, 6, 100)).toBe(0);
    expect(startOfPage([prompt("a"), ...Array.from({ length: 9 }, (_, i) => reply(`r${String(i)}`))], 10, 2)).toBe(6);
  });
});
