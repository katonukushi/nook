// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseMessageId, parseSessionId, type Message } from "@nook/contract";
import { useNewSince } from "./lastSeen";

const A = parseSessionId("00000000-0000-4000-8000-000000000001"), B = parseSessionId("00000000-0000-4000-8000-000000000002");
const list = (...ids: string[]): readonly Message[] => ids.map((id) => ({ kind: "assistant", id: parseMessageId(id), text: id }));
let hidden = false;
let root = document.createElement("div");
let marker: string | null = null;

function Probe({ id, messages }: { readonly id: typeof A; readonly messages: readonly Message[] }): null {
  marker = useNewSince(id, messages);
  return null;
}
const show = (id: typeof A, messages: readonly Message[]): void => { void act(() => { render(<Probe key={id} id={id} messages={messages} />, root); }); };
const look = (away: boolean): void => { hidden = away; void act(() => { document.dispatchEvent(new Event("visibilitychange")); }); };
const leave = (): void => { void act(() => { render(null, root); }); };

beforeEach(() => { vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden); });
afterEach(() => { leave(); hidden = false; localStorage.clear(); root = document.createElement("div"); vi.restoreAllMocks(); });

it("says nothing at the first look, and nothing while you watch", () => {
  show(A, list("1", "2"));
  expect(marker).toBeNull();
  show(A, list("1", "2", "3"));
  expect(marker).toBeNull();
});
it("marks the first new message after you were in another session", () => {
  show(A, list("1", "2"));
  show(B, list("x"));
  show(A, list("1", "2", "3", "4"));
  expect(marker).toBe("3");
  show(A, list("1", "2", "3", "4", "5"));
  expect(marker).toBe("3"); // It stays while you read.
  leave();
  show(A, list("1", "2", "3", "4", "5"));
  expect(marker).toBeNull();
});
it("marks what came while the tab was hidden", () => {
  show(A, list("1"));
  look(true);
  show(A, list("1", "2"));
  show(A, list("1", "2", "3"));
  look(false);
  expect(marker).toBe("2");
});
it("says nothing when the last seen message is gone, or the storage is broken", () => {
  show(A, list("1", "2"));
  leave();
  show(A, list("1", "9"));
  expect(marker).toBeNull();
  leave();
  localStorage.setItem("nook.seen", "{not json");
  show(A, list("1", "9", "10"));
  expect(marker).toBeNull();
});
