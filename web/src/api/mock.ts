/**
 * Mock adapter: the stand-in back end with the sample data from the Figma prototype.
 * Scenarios reproduce the prototype screens and the states around them, so the whole
 * interface can be seen without a server.
 */
import {
  parseMessageId, parseSessionId,
  type Message, type NookApi, type NookSettings, type ServerEvent, type SessionDetail, type SessionId, type SessionSummary, type Workspace,
} from "@nook/contract";
import type { View } from "../core/view.ts";
import { sampleAllWorkspaces, sampleContext } from "./mockContext.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ids = {
  lisbon: parseSessionId("7f3a91c2-4b6e-4d1a-9c3e-2f8b5a6d1e07"),
  rail: parseSessionId("b20e5d44-8a1f-4c37-b2d9-6e0f3a7c5b18"),
  packing: parseSessionId("c3e81f04-6a29-4d5b-b7e2-91f0a4c6d358"),
  budget: parseSessionId("d4f8b6aa-1c7e-4a95-8d3b-5f2a9e6c0b41"),
  hotel: parseSessionId("e17c3b90-6a2d-4e18-b7f5-0c9d4a3e1f52"),
  ferry: parseSessionId("f2a6c7d8-3b1e-4f90-a5c4-8e7d6b5a4c32"),
  barcelona: parseSessionId("0a9be3d1-9f4c-4b26-a8e1-7d3c5b0f2e63"),
} as const;

const m = parseMessageId;
const user = (id: string, text: string, ago: number): Message => ({ kind: "user", id: m(id), text, at: new Date(Date.now() - ago).toISOString() });

const workspace: Workspace = { name: "traveling", path: "~/workspaces/traveling" };

const activity: Message = {
  kind: "activity",
  id: m("a1"),
  steps: [
    { kind: "read", path: "notes/preferences.md", blocked: null },
    {
      kind: "edit", path: "plans/lisbon.md", blocked: null,
      diff: [
        { kind: "context", text: "## Day 4: Príncipe Real and LX Factory" },
        { kind: "remove", text: "## Day 5: Free day, buffer for rain" },
        { kind: "add", text: "## Day 5: Day trip to Sintra (train from Rossio)" },
        { kind: "add", text: "Rain fallback: Gulbenkian museum" },
      ],
    },
    {
      kind: "command", command: "python3 scripts/train_times.py --from Rossio --to Sintra", blocked: null, exitCode: 0, hiddenLines: 0,
      output: "Rossio to Sintra   every 20 min   40 min   2.40 EUR\nlast train back   23:40\n06:01\n06:21\n06:41\n07:01",
    },
    { kind: "command", command: "curl https://api.example-rail.eu/v1/fares", blocked: "Sandbox blocked the network: api.example-rail.eu", exitCode: 56, hiddenLines: 0, output: "curl: (56) CONNECT tunnel failed, response 403" },
    { kind: "tool", name: "maps · walking_time", detail: "Rossio, Lisbon", blocked: null },
  ],
};

const messages: ReadonlyMap<SessionId, readonly Message[]> = new Map<SessionId, readonly Message[]>([
  [ids.lisbon, [
    user("u1", "Plan 5 days in Lisbon in late March. I like walking and food markets, no guided tours.", 31 * MINUTE),
    activity,
    {
      kind: "assistant", id: m("r1"),
      text: "Here's a walking-first plan built around your notes:\n\n- **Day 1**: Baixa and Chiado, sunset at a viewpoint\n- **Day 2**: Alfama on foot, lunch at a market hall\n- **Day 3**: Belém along the river\n- **Day 4**: Príncipe Real and LX Factory\n- **Day 5**: Free day, buffer for rain\n\nI saved it to `plans/lisbon.md`.",
    },
    user("u2", "Swap day 5 for a day trip.", 2 * MINUTE),
    { kind: "assistant", id: m("r2"), text: "Sintra works well by train from Rossio: every 20 minutes, 40 minutes each way. I'm moving the free day into a rain fallback, so nothing gets lost." },
  ]],
  [ids.ferry, [
    user("u1", "Find the ferry times from Cais do Sodré to Cacilhas for Tuesday.", 5 * MINUTE),
    { kind: "assistant", id: m("r1"), text: "There are two timetables, one for working days and one for public holidays, and that Tuesday is a holiday in Lisbon only.\n\nWhich one should I use for the plan?" },
  ]],
  [ids.rail, [
    user("u1", "Compare a rail pass against single tickets from Mannheim to Lisbon.", 2 * HOUR + 8 * MINUTE),
    { kind: "activity", id: m("a1"), steps: [{ kind: "read", path: "notes/rail.md", blocked: null }, { kind: "command", command: "ls plans", blocked: null, exitCode: 0, output: "lisbon.md", hiddenLines: 0 }] },
    { kind: "error", id: m("e1"), title: "Claude Code reported an error", detail: "API Error: 529 overloaded" },
  ]],
  [ids.packing, [
    user("u1", "Make a carry-on packing list for 6 days, mild weather.", 26 * HOUR + 38 * MINUTE),
    {
      kind: "activity", id: m("a1"), steps: [
        { kind: "read", path: "notes/preferences.md", blocked: null },
        {
          kind: "edit", path: "lists/carry-on.md", blocked: null,
          diff: [{ kind: "context", text: "## Clothes" }, { kind: "remove", text: "- 6 shirts" }, { kind: "add", text: "- 4 shirts, wash once" }, { kind: "add", text: "- 1 light jacket" }],
        },
        { kind: "command", command: "grep -c '\\[ \\]' lists/carry-on.md", blocked: null, exitCode: 0, output: "9", hiddenLines: 0 },
      ],
    },
    { kind: "assistant", id: m("r1"), text: "## Carry-on, 6 days\n\nLayers for 12 to 18 °C. Everything fits a 40-litre bag:\n\n| What | How many | Weight |\n|---|---:|---:|\n| Shirts | 4 | 0.8 kg |\n| Light jacket | 1 | 0.4 kg |\n| Shoes, *already broken in* | 1 | 0.7 kg |\n\n1. Roll the shirts\n2. Put chargers on top\n   - one for the phone\n   - one adapter\n\n```sh\ncat lists/carry-on.md | grep \"[ ]\"\n```\n\n> Liquids: 100 ml each, see [the EU rules](https://europa.eu/youreurope/).\n\nThe list is in `lists/carry-on.md`." },
  ]],
  [ids.budget, [
    user("u1", "Rough daily budget for Lisbon vs Porto, mid-range.", 3 * DAY + 20 * MINUTE),
    { kind: "assistant", id: m("r1"), text: "I kept the estimate in `notes/budget.md` with your own numbers as inputs." },
  ]],
  [ids.hotel, [
    user("u1", "Shortlist quiet places to stay in Alfama.", 9 * DAY + 20 * MINUTE),
    { kind: "assistant", id: m("r1"), text: "Three options are in `notes/stays.md`, each with walking time to the river." },
  ]],
  [ids.barcelona, [
    user("u1", "Summarise what worked on the Barcelona trip.", 57 * DAY + 20 * MINUTE),
    { kind: "assistant", id: m("r1"), text: "Walking days and market lunches worked best; the museum day felt rushed. I noted this for future plans in `CLAUDE.md`." },
  ]],
]);

const sampleSettings: NookSettings = {
  version: "0.1.0-alpha.1", configFolder: "~/.claude", configured: false, projectFolder: "~/.claude/projects/-Users-demo-workspaces-traveling", transcripts: 4,
  registryFolder: "~/.claude/sessions",
  backup: { folder: "~/Library/Application Support/nook", bytes: 42_991_616, workspaces: 3, sessions: 6, waiting: 1, failed: 0 },
  cleanup: { days: 30, source: null },
  leaving: [],
  health: { claudeVersion: "2.1.357", lines: 17, sessions: 3, kinds: [{ kind: "session-note", count: 14 }, { kind: "not JSON", count: 3 }] },
};

// ---------- Scenarios ----------

const session = (id: SessionId): View => ({ kind: "session", id });

export const SCENARIOS = [
  { id: "running", label: "Running session", view: session(ids.lisbon) },
  { id: "waiting", label: "Waits for you", view: session(ids.ferry) },
  { id: "ended", label: "Ended session", view: session(ids.packing) },
  { id: "failed", label: "Ended with an error", view: session(ids.rail) },
  { id: "archived", label: "Archived session", view: session(ids.barcelona) },
  { id: "many", label: "Many sessions", view: session(ids.packing) },
  { id: "empty", label: "No sessions yet", view: null },
  { id: "instructions", label: "Context: instructions", view: { kind: "context", tab: "instructions" } },
  { id: "tools", label: "Context: skills and tools", view: { kind: "context", tab: "tools" } },
  { id: "permissions", label: "Context: permissions", view: { kind: "context", tab: "permissions" } },
  { id: "workspaces", label: "Context: all workspaces", view: { kind: "context", tab: "workspaces" } },
  { id: "settings", label: "Settings", view: { kind: "settings" } },
] as const satisfies readonly { id: string; label: string; view: View | null }[];

export type ScenarioId = (typeof SCENARIOS)[number]["id"];
export interface Scenario { readonly id: ScenarioId; readonly label: string; readonly view: View | null }

export function findScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

function summaries(scenario: ScenarioId, now: number): readonly SessionSummary[] {
  if (scenario === "empty") return [];
  const at = (ago: number): string => new Date(now - ago).toISOString();
  const here = { folder: null, headless: false, status: null, doing: null } as const;
  const ended = { state: "ended", endedWithError: false, ...here } as const;
  const base: readonly SessionSummary[] = [
    { id: ids.lisbon, title: "Lisbon in March: 5-day plan", state: "running", endedWithError: false, ...here, status: "busy", doing: "Editing plans/lisbon.md", updatedAt: at(0) },
    { id: ids.ferry, title: "Ferry times to Cacilhas", state: "running", endedWithError: false, ...here, status: "idle", updatedAt: at(4 * MINUTE) },
    { id: ids.rail, title: "Rail passes Germany to Portugal", state: "ended", endedWithError: true, ...here, updatedAt: at(2 * HOUR) },
    { id: ids.packing, title: "Packing list, carry-on only", ...ended, updatedAt: at(26 * HOUR) },
    { id: ids.budget, title: "Daily budget, Lisbon vs Porto", ...ended, folder: "plans", updatedAt: at(3 * DAY) },
    { id: ids.hotel, title: "Hotel shortlist, Alfama", ...ended, updatedAt: at(9 * DAY) },
  ];
  const more = scenario !== "many" ? [] : Array.from({ length: 40 }, (_, i): SessionSummary => ({
    id: parseSessionId(`5a5a5a5a-0000-4000-8000-${String(i).padStart(12, "0")}`),
    title: `Day trip idea ${String(i + 1)}`, ...ended, headless: i % 3 === 0, updatedAt: at((10 + i) * DAY),
  }));
  return [...base, ...more, { id: ids.barcelona, title: "Barcelona trip notes (Oct)", state: "archived", endedWithError: false, ...here, updatedAt: at(57 * DAY) }];
}

// ---------- The adapter ----------

export interface MockApi extends NookApi {
  /** Dev only: switch the sample data to one of the scenarios. */
  applyScenario(id: ScenarioId): void;
  readonly scenario: () => ScenarioId;
}

export function createMockApi(initial: ScenarioId = "running", latencyMs = 120): MockApi {
  let scenario: ScenarioId = initial;
  const now = Date.now();
  const listeners = new Set<(event: ServerEvent) => void>();
  const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, latencyMs));

  const detail = (id: SessionId): SessionDetail => {
    const summary = summaries(scenario, now).find((s) => s.id === id);
    if (summary === undefined) throw new Error(`Unknown session ${id}`);
    const startedAt = new Date(Date.parse(summary.updatedAt) - 38 * MINUTE).toISOString();
    return {
      summary,
      messages: messages.get(id) ?? [{ kind: "user", id: m("u1"), text: summary.title, at: startedAt }],
      process: summary.status !== null ? { pid: id === ids.lisbon ? 48213 : 47902, status: summary.status, startedAt, folder: workspace.path } : null,
      facts: {
        startedAt, bytes: 86_016, models: ["claude-opus-5-6"], tokens: { input: 3_000, output: 3_200, cacheRead: 380_000, cacheWrite: 38_000 },
        contextTokens: 41_000, compactions: 0, toolCalls: id === ids.lisbon ? 5 : id === ids.packing ? 3 : 2, blockedCalls: id === ids.lisbon ? 1 : 0, claudeVersion: "2.1.357",
      },
      kept: summary.state === "archived"
        ? { transcriptUntil: null, copy: "only" }
        : { transcriptUntil: new Date(Date.parse(summary.updatedAt) + 30 * DAY).toISOString(), copy: summary.state === "running" ? "behind" : "current" },
      resumeCommand: `cd ${workspace.path} && claude --resume ${id}`,
      restoreCommand: summary.state === "archived" ? `nook restore ${id}` : null,
    };
  };

  return {
    scenario: () => scenario,
    async getWorkspace() { await wait(); return workspace; },
    async listSessions() { await wait(); return summaries(scenario, now); },
    async getSession(id) { await wait(); return detail(id); },
    async getContext() { await wait(); return sampleContext(now, { hotel: ids.hotel, lisbon: ids.lisbon, rail: ids.rail }); },
    async getAllWorkspaces() { await wait(); return sampleAllWorkspaces(now); },
    async getSettings() { await wait(); return { ...sampleSettings, leaving: [{ id: ids.hotel, title: "Hotel shortlist, Alfama", until: new Date(now + 2 * DAY + HOUR).toISOString(), copied: true }] }; },
    async search(query) {
      await wait();
      const word = query.trim().toLowerCase();
      if (word === "") return [];
      return summaries(scenario, now).flatMap(({ id }) => {
        for (const message of messages.get(id) ?? []) {
          const text = message.kind === "user" || message.kind === "assistant" ? message.text : "";
          const at = text.toLowerCase().indexOf(word);
          if (at === -1) continue;
          const [before, after] = [text.slice(Math.max(0, at - 24), at), text.slice(at + word.length, at + word.length + 60)];
          return [{ id, snippet: [{ text: `${at > 24 ? "…" : ""}${before}`, hit: false }, { text: text.slice(at, at + word.length), hit: true }, { text: after, hit: false }] }];
        }
        return [];
      });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    applyScenario(id) {
      scenario = id;
      for (const listener of listeners) listener({ type: "sessions.changed", sessions: summaries(scenario, now) });
    },
  };
}
