/**
 * Mock adapter: the stand-in back end. Queries answer with the sample data from
 * the Figma prototype. Commands are accepted and change nothing: the front end
 * is "dead" by design, and the dispatcher's log shows what would have been sent.
 *
 * Scenarios reproduce the prototype screens and the server-owned composer states
 * (running, queued), so every state in Figma can be reached without a back end.
 */
import {
  parseMessageId, parseSessionId,
  type CommandResult, type Message, type NookApi, type RunState,
  type ServerEvent, type SessionDetail, type SessionId, type SessionSummary, type Workspace,
} from "@nook/contract";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ids = {
  lisbon: parseSessionId("7f3a91c2-4b6e-4d1a-9c3e-2f8b5a6d1e07"),
  rail: parseSessionId("b20e5d44-8a1f-4c37-b2d9-6e0f3a7c5b18"),
  packing: parseSessionId("c9a1e017-3d5b-4f82-a6c4-9b1e7d2f8a30"),
  budget: parseSessionId("d4f8b6aa-1c7e-4a95-8d3b-5f2a9e6c0b41"),
  hotel: parseSessionId("e17c3b90-6a2d-4e18-b7f5-0c9d4a3e1f52"),
  barcelona: parseSessionId("0a9be3d1-9f4c-4b26-a8e1-7d3c5b0f2e63"),
} as const;

const m = parseMessageId;

export const workspace: Workspace = {
  name: "traveling",
  path: "~/workspaces/traveling",
  color: "#3f8a5f",
  model: { model: "opus-5.5", effort: "high", approval: "auto" },
};

function summaries(now: number): readonly SessionSummary[] {
  const at = (ago: number): string => new Date(now - ago).toISOString();
  return [
    { id: ids.lisbon, title: "Lisbon in March: 5-day plan", state: "active", updatedAt: at(0) },
    { id: ids.rail, title: "Rail passes Germany to Portugal", state: "error", updatedAt: at(2 * HOUR) },
    { id: ids.packing, title: "Packing list, carry-on only", state: "inactive", updatedAt: at(26 * HOUR) },
    { id: ids.budget, title: "Daily budget, Lisbon vs Porto", state: "inactive", updatedAt: at(3 * DAY) },
    { id: ids.hotel, title: "Hotel shortlist, Alfama", state: "inactive", updatedAt: at(9 * DAY) },
    { id: ids.barcelona, title: "Barcelona trip notes (Oct)", state: "archived", updatedAt: at(47 * DAY) },
  ];
}

const lisbonActivity: Message = {
  kind: "activity",
  id: m("a1"),
  steps: [
    { kind: "read", path: "notes/preferences.md" },
    {
      kind: "edit",
      path: "plans/lisbon.md",
      diff: [
        { kind: "context", text: "## Day 4: Príncipe Real and LX Factory" },
        { kind: "remove", text: "## Day 5: Free day, buffer for rain" },
        { kind: "add", text: "## Day 5: Day trip to Sintra (train from Rossio)" },
        { kind: "add", text: "Rain fallback: Gulbenkian museum" },
      ],
    },
  ],
};

const messages: ReadonlyMap<SessionId, readonly Message[]> = new Map<SessionId, readonly Message[]>([
  [ids.lisbon, [
    { kind: "user", id: m("u1"), text: "Plan 5 days in Lisbon in late March. I like walking and food markets, no guided tours." },
    lisbonActivity,
    {
      kind: "assistant", id: m("r1"), streaming: false,
      text: "Here's a walking-first plan built around your notes:\n\n- **Day 1**: Baixa and Chiado, sunset at a viewpoint\n- **Day 2**: Alfama on foot, lunch at a market hall\n- **Day 3**: Belém along the river\n- **Day 4**: Príncipe Real and LX Factory\n- **Day 5**: Free day, buffer for rain\n\nI saved it to `plans/lisbon.md`.",
    },
    { kind: "user", id: m("u2"), text: "Swap day 5 for a day trip." },
    { kind: "assistant", id: m("r2"), streaming: false, text: "Sintra works well by train from Rossio. I've updated day 5 in `plans/lisbon.md` and kept a rain fallback." },
  ]],
  [ids.rail, [
    { kind: "user", id: m("u1"), text: "Compare a rail pass against single tickets from Mannheim to Lisbon." },
    { kind: "activity", id: m("a1"), steps: [{ kind: "read", path: "notes/rail.md" }, { kind: "command", command: "ls plans" }] },
    { kind: "error", id: m("e1"), title: "Claude Code stopped before finishing", detail: "The run ended with an error. Send your message again to retry." },
  ]],
  [ids.packing, [
    { kind: "user", id: m("u1"), text: "Make a carry-on packing list for 6 days, mild weather." },
    { kind: "assistant", id: m("r1"), streaming: false, text: "Done: `lists/carry-on.md`, grouped by clothes, toiletries and tech." },
  ]],
  [ids.budget, [
    { kind: "user", id: m("u1"), text: "Rough daily budget for Lisbon vs Porto, mid-range." },
    { kind: "assistant", id: m("r1"), streaming: false, text: "I kept the estimate in `notes/budget.md` with your own numbers as inputs." },
  ]],
  [ids.hotel, [
    { kind: "user", id: m("u1"), text: "Shortlist quiet places to stay in Alfama." },
    { kind: "assistant", id: m("r1"), streaming: false, text: "Three options are in `notes/stays.md`, each with walking time to the river." },
  ]],
  [ids.barcelona, [
    { kind: "user", id: m("u1"), text: "Summarise what worked on the Barcelona trip." },
    { kind: "assistant", id: m("r1"), streaming: false, text: "Walking days and market lunches worked best; the museum day felt rushed. I noted this for future plans in `CLAUDE.md`." },
  ]],
]);

// ---------- Scenarios ----------

export const SCENARIOS = [
  { id: "conversation", label: "Conversation", open: ids.lisbon },
  { id: "running", label: "Claude running", open: ids.lisbon },
  { id: "queued", label: "Message queued", open: ids.lisbon },
  { id: "approval", label: "Approval needed", open: ids.lisbon },
  { id: "new-chat", label: "New chat", open: null },
  { id: "archived", label: "Archived chat", open: ids.barcelona },
  { id: "failed", label: "Failed run", open: ids.rail },
] as const satisfies readonly { id: string; label: string; open: SessionId | null }[];

export type Scenario = (typeof SCENARIOS)[number];
export type ScenarioId = Scenario["id"];

export function findScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

function runFor(scenario: ScenarioId, id: SessionId): RunState {
  if (id !== ids.lisbon) return { kind: "idle" };
  switch (scenario) {
    case "running": case "approval": return { kind: "running" };
    case "queued": return { kind: "queued", queued: { id: m("q1"), text: "Also check train times back on Sunday." } };
    case "conversation": case "new-chat": case "archived": case "failed": return { kind: "idle" };
  }
}

function messagesFor(scenario: ScenarioId, id: SessionId): readonly Message[] {
  const base = messages.get(id) ?? [];
  if (id !== ids.lisbon) return base;
  if (scenario === "approval") {
    return [
      ...base,
      { kind: "user", id: m("u3"), text: "Add the train times from Rossio to the plan." },
      { kind: "approval", id: m("p1"), title: "Edit a file", detail: "plans/lisbon.md" },
    ];
  }
  if (scenario !== "running" && scenario !== "queued") return base;
  return [
    ...base.slice(0, -1),
    { kind: "assistant", id: m("r2"), streaming: true, text: "Sintra works well by train from Rossio. I'm updating day 5 in" },
  ];
}

// ---------- The adapter ----------

export interface MockApi extends NookApi {
  /** Dev only: switch the sample data to one of the prototype scenarios. */
  applyScenario(id: ScenarioId): void;
  readonly scenario: () => ScenarioId;
}

export function createMockApi(initial: ScenarioId = "conversation", latencyMs = 120): MockApi {
  let scenario: ScenarioId = initial;
  const now = Date.now();
  const listeners = new Set<(event: ServerEvent) => void>();
  const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, latencyMs));
  const list = summaries(now);

  const detail = (id: SessionId): SessionDetail => {
    const summary = list.find((s) => s.id === id);
    if (!summary) throw new Error(`Unknown session ${id}`);
    return {
      summary,
      messages: messagesFor(scenario, id),
      run: runFor(scenario, id),
      resumeCommand: `cd ${workspace.path} && claude --resume ${id}`,
    };
  };

  return {
    scenario: () => scenario,
    // Claude only asks for approval in Ask mode, so that scenario shows it.
    async getWorkspace() {
      await wait();
      return scenario === "approval" ? { ...workspace, model: { ...workspace.model, approval: "ask" } } : workspace;
    },
    async listSessions() { await wait(); return list; },
    async getSession(id) { await wait(); return detail(id); },
    // Accepted, intentionally without effect: the front end is dead by design.
    async send(): Promise<CommandResult> {
      await wait();
      return { ok: true };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    applyScenario(id) {
      scenario = id;
      for (const s of list) for (const l of listeners) l({ type: "session.changed", session: detail(s.id) });
    },
  };
}
