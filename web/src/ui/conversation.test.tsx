// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { parseMessageId, type Message, type MessageId, type SessionDetail } from "@nook/contract";
import { createMockApi, SCENARIOS } from "../api/mock";
import { Conversation } from "./conversation";
import { testRoot } from "../testRoot";

const NOW = Date.now();
async function sample(id: "running" | "waiting" | "failed", messages?: readonly Message[], onCurrent?: (id: MessageId | null) => void): Promise<HTMLElement> {
  const view = SCENARIOS.find((s) => s.id === id)?.view;
  if (view?.kind !== "session") throw new Error("not a session");
  const detail: SessionDetail = await createMockApi(id, 0).getSession(view.id);
  const root = testRoot();
  void act(() => { render(<Conversation session={messages === undefined ? detail : { ...detail, messages }} now={NOW} {...(onCurrent === undefined ? {} : { onCurrent })} />, root); });
  return root;
}
const texts = (root: HTMLElement, selector: string): (string | null)[] => [...root.querySelectorAll(selector)].map((el) => el.textContent);
afterEach(() => { localStorage.clear(); });

describe("the log", () => {
  it("has the prompts as headings with their time", async () => {
    const root = await sample("running");
    expect(texts(root, "h2")).toEqual(["Plan 5 days in Lisbon in late March. I like walking and food markets, no guided tours.", "Swap day 5 for a day trip."]);
    expect(texts(root, ".prompt time").every((t) => /^\d\d:\d\d$/.test(t ?? ""))).toBe(true);
    expect(root.querySelector(".prompt time")?.getAttribute("title")).toMatch(/\d\d:\d\d/);
  });
  it("leaves the margin empty when the transcript has no time", async () => {
    const root = await sample("running", [{ kind: "user", id: parseMessageId("p"), text: "hi", at: null }]);
    expect(root.querySelector(".prompt time")).toBeNull();
  });
  it("ends with what Claude does, only while it works", async () => {
    expect(texts(await sample("running"), ".now")).toEqual(["Editing plans/lisbon.md"]);
    expect(texts(await sample("waiting"), ".now")).toEqual([]);
  });
  it("says in red how many steps were stopped, and why", async () => {
    const root = await sample("running");
    expect(texts(root, ".activity__stopped")).toEqual(["1 stopped"]);
    void act(() => { root.querySelector<HTMLButtonElement>(".activity__summary")?.click(); });
    expect(texts(root, ".step__result")).toEqual(["+2 −1", "exit 0", "stopped"]);
    expect(texts(root, ".step__reason")).toEqual(["Sandbox blocked the network: api.example-rail.eu"]);
  });
  it("loads as far back as the first new message, however many there are", async () => {
    const reply = (n: number): Message => ({ kind: "assistant", id: parseMessageId(`r${String(n)}`), text: `reply ${String(n)}` });
    const old = Array.from({ length: 200 }, (_, i) => reply(i));
    await sample("running", old);
    const root = await sample("running", [...old, ...Array.from({ length: 260 }, (_, i) => reply(200 + i))]);
    expect(root.querySelector(".new-since")?.nextElementSibling?.textContent).toBe("reply 200");
  });
  it("offers Show all only while the prompt is cut, also after Show less", async () => {
    let needed = 200;
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => needed });
    onTestFinished(() => { Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight"); });
    const root = await sample("running", [{ kind: "user", id: parseMessageId("p"), text: "long", at: null }]);
    const more = (): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>(".prompt__more");
    expect(more()?.hidden).toBe(false);
    void act(() => { more()?.click(); });
    expect(more()?.textContent).toBe("Show less");
    needed = 0; // The window got wider in the meantime.
    void act(() => { more()?.click(); });
    expect(more()?.hidden).toBe(true);
  });
  it("stays at the end when the text gets longer because the window got narrower", async () => {
    let resized = (): void => undefined;
    const before = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class extends before { constructor(callback: ResizeObserverCallback) { super(callback); resized = () => { callback([], this); }; } };
    let height = 1000;
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => height });
    onTestFinished(() => { globalThis.ResizeObserver = before; Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight"); });
    const el = (await sample("running")).querySelector(".conversation");
    resized();
    height = 1400;
    // The browser tells of the scroll before the new size.
    if (el !== null) Object.defineProperty(el, "clientWidth", { configurable: true, value: 500 });
    el?.dispatchEvent(new Event("scroll"));
    resized();
    expect(el?.scrollTop).toBe(1400);
    if (el !== null) el.scrollTop = 200;
    el?.dispatchEvent(new Event("scroll"));
    height = 1800;
    resized();
    expect(el?.scrollTop).toBe(200);
  });
  it("looks again where you are after a resize, because it ignored the scroll that came with it", async () => {
    let resized = (): void => undefined;
    const before = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class extends before { constructor(callback: ResizeObserverCallback) { super(callback); resized = () => { callback([], this); }; } };
    let height = 1000;
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => height });
    onTestFinished(() => { globalThis.ResizeObserver = before; Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight"); });
    const onCurrent = vi.fn();
    const el = (await sample("running", undefined, onCurrent)).querySelector(".conversation");
    if (el === null) throw new Error("no conversation");
    const frame = (): Promise<unknown> => new Promise((resolve) => { requestAnimationFrame(resolve); });
    resized();
    await frame();
    el.scrollTop = 200;
    el.dispatchEvent(new Event("scroll")); // Reading further up.
    onCurrent.mockClear();
    Object.defineProperty(el, "clientHeight", { configurable: true, value: 800 }); // Now the end is in sight.
    el.dispatchEvent(new Event("scroll"));
    expect(onCurrent).not.toHaveBeenCalled();
    resized();
    await frame();
    expect(onCurrent).toHaveBeenCalled();
    height = 1400;
    resized();
    expect(el.scrollTop).toBe(1400);
  });
  it("shows an error as a notice", async () => {
    expect(texts(await sample("failed"), ".notice--problem")).toEqual(["Claude Code reported an errorAPI Error: 529 overloadedResume the session in your terminal to try again."]);
  });
});
