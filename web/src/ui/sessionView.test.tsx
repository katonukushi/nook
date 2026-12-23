// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMessageId, type SessionDetail } from "@nook/contract";
import { createMockApi, SCENARIOS, type ScenarioId } from "../api/mock";
import { changedFiles, factsOf, whenEnded } from "../core/sessionFacts";
import { SessionView } from "./sessionView";

const root = document.createElement("div");
async function sample(id: ScenarioId): Promise<SessionDetail> {
  const view = SCENARIOS.find((s) => s.id === id)?.view;
  if (view?.kind !== "session") throw new Error("not a session");
  return createMockApi(id, 0).getSession(view.id);
}
function show(session: SessionDetail, detailsOpen = false, onDetails: (open: boolean) => void = () => undefined): void {
  void act(() => {
    render(<SessionView session={session} workspace={{ name: "traveling", path: "~/workspaces/traveling" }} now={Date.now()} resumeFlags="" detailsOpen={detailsOpen} onDetails={onDetails} />, root);
  });
}
const text = (selector: string): string[] => [...root.querySelectorAll(selector)].map((el) => el.textContent);
const press = (target: EventTarget, init: KeyboardEventInit): void => { void act(() => { target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })); }); };
afterEach(() => { void act(() => { render(null, root); }); document.body.replaceChildren(); localStorage.clear(); });

describe("the line of facts", () => {
  it("says what matters in each state", async () => {
    const line = async (id: ScenarioId): Promise<string> => factsOf(await sample(id), Date.now()).join(" · ");
    expect(await line("running")).toMatch(/^Running since .*\d\d:\d\d · 2 prompts · 1 file changed$/);
    expect(await line("waiting")).toBe("Waits for you for 4 min · 1 prompt");
    expect(await line("ended")).toMatch(/^Ended .+ at \d\d:\d\d · 38 min · 1 prompt$/);
    expect(await line("failed")).toMatch(/^Ended with an error (yesterday )?at \d\d:\d\d · 38 min · 1 prompt$/);
    expect(await line("archived")).toMatch(/^Only in nook's backup · \d+ \w+( \d{4})? · 1 prompt$/);
  });
  it("names the day when it was not today", () => {
    const now = new Date(2026, 0, 2, 9).getTime();
    const ended = (...at: [number, number, number, number, number]): string => whenEnded(new Date(...at).toISOString(), now);
    expect([ended(2026, 0, 2, 8, 5), ended(2026, 0, 1, 18, 40), ended(2025, 11, 20, 18, 40)]).toEqual(["at 08:05", "yesterday at 18:40", "20 December 2025 at 18:40"]);
  });
  it("counts a file once and leaves out edits that did not happen", async () => {
    const session = await sample("ended");
    const edit = session.messages.flatMap((m) => (m.kind === "activity" ? m.steps : [])).find((s) => s.kind === "edit");
    const activity = session.messages.find((m) => m.kind === "activity");
    if (edit === undefined || activity === undefined) throw new Error("no edit in the sample");
    const files = changedFiles([{ ...activity, steps: [edit, edit, { ...edit, path: "stopped.md", blocked: "You said no" }, { ...edit, path: "failed.md", diff: [] }] }]);
    expect(files).toEqual([{ path: "lists/carry-on.md", added: 4, removed: 2 }]);
  });
});

describe("the dock", () => {
  it("says where Claude runs, without a command that would make a second writer", async () => {
    show(await sample("running"));
    expect(text(".dock")[0]).toMatch(/^Claude is working in your terminalpid 48213 · since /);
    expect(root.querySelector(".dock button, .dock code")).toBeNull();
    show(await sample("waiting"));
    expect(text(".dock")).toEqual(["Claude waits for you in the terminalpid 47902 · for 4 min"]);
  });
  it("copies with Enter, but not from a control", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const session = await sample("archived");
    show(session);
    const button = document.createElement("button");
    document.body.append(button);
    press(button, { key: "Enter" });
    press(document.body, { key: "Enter", metaKey: true });
    const selected = document.createElement("p");
    selected.textContent = "a word";
    document.body.append(selected);
    window.getSelection()?.selectAllChildren(selected);
    press(document.body, { key: "Enter" });
    window.getSelection()?.removeAllRanges();
    expect(writeText).not.toHaveBeenCalled();
    press(document.body, { key: "Enter" });
    expect(writeText).toHaveBeenCalledExactlyOnceWith(`${session.restoreCommand ?? ""} && ${session.resumeCommand}`);
    await vi.waitFor(() => { expect(text(".dock .copy")[0]).toContain("Copied"); });
    vi.unstubAllGlobals();
  });
});

describe("the details panel", () => {
  it("opens and closes with the button, ⌘I and Esc", async () => {
    const session = await sample("ended");
    const onDetails = vi.fn();
    show(session, false, onDetails);
    void act(() => { root.querySelector<HTMLButtonElement>(".icon-button")?.click(); });
    press(document.body, { key: "i", metaKey: true });
    press(document.body, { key: "Escape" });
    expect(onDetails.mock.calls).toEqual([[true], [true]]);
    show(session, true, onDetails);
    press(document.body, { key: "Escape" });
    expect(onDetails).toHaveBeenLastCalledWith(false);
  });
  it("says how long the session is kept (#10)", async () => {
    const kept = async (id: ScenarioId, change: Partial<SessionDetail["kept"]> = {}): Promise<string[]> => {
      const session = await sample(id);
      show({ ...session, kept: { ...session.kept, ...change } }, true);
      return text(".details__section:nth-of-type(2) dd");
    };
    expect((await kept("ended"))[0]).toMatch(/^\d+ \w+( \d{4})?, then Claude Code deletes it$/);
    expect(await kept("ended", { transcriptUntil: "2020-01-01T00:00:00Z", copy: "failed" })).toEqual(["The next start of Claude Code, which deletes it", "The last copy failed"]);
    expect(await kept("archived")).toEqual(["Deleted by Claude Code", "The only copy, stays"]);
  });
  it("lists the prompts and jumps to one, even when it is not loaded yet", async () => {
    const session = await sample("running");
    const [first, ...rest] = session.messages;
    const reply = rest.find((m) => m.kind === "assistant");
    if (first === undefined || reply?.kind !== "assistant") throw new Error("no reply in the sample");
    const many = Array.from({ length: 400 }, (_, i) => ({ ...reply, id: parseMessageId(`x${String(i)}`) }));
    show({ ...session, messages: [first, ...many, ...rest.slice(-2)] }, true);
    expect(text(".outline__row--button .outline__text")).toHaveLength(2);
    expect(text("h2.prompt__text")).toHaveLength(1);
    expect(text(".outline__row--open .outline__text")).toEqual(["Swap day 5 for a day trip."]);
    void act(() => { root.querySelector<HTMLButtonElement>(".outline__row--button")?.click(); });
    expect(text("h2.prompt__text")).toHaveLength(2);
    expect(text(".outline__row--open .outline__text")[0]).toMatch(/^Plan 5 days/);
  });
});
