/** Sample data for "What Claude reads and uses", after the Figma explorations X1 and X6. */
import type { AllWorkspaces, Capability, FrictionGroup, InstructionFile, SessionId, SharedCapability, WorkspaceContext } from "@nook/contract";

const DAY = 86_400_000;

export function sampleContext(now: number, ids: { readonly hotel: SessionId; readonly lisbon: SessionId; readonly rail: SessionId }): WorkspaceContext {
  const ago = (days: number): string => new Date(now - days * DAY).toISOString();
  const hotel = { id: ids.hotel, title: "Hotel shortlist, Alfama" };
  const lisbon = { id: ids.lisbon, title: "Lisbon in March: 5-day plan" };
  const rail = { id: ids.rail, title: "Rail passes Germany to Portugal" };

  const file = (path: string, rest: Partial<InstructionFile> & Pick<InstructionFile, "scope" | "status" | "note">, content = `# ${path}\n`): InstructionFile => ({
    path, content, lines: content.split("\n").length - 1, chars: content.length, memoryType: null, changedAt: ago(12), changedBy: null, loadedIn: 6, ...rest,
  });
  const agents = "# traveling\nHow I plan trips with Claude.\n\n## Conventions\n- One plan per trip: plans/<city>.md\n- Prices in EUR, with the date you checked them\n- Walking first, public transport second, no tours\n<!-- checked with Ana in May -->\n\n## Commands\n- python3 scripts/rail_prices.py --from <code> --to <code>\n";

  const capability = (kind: Capability["kind"], name: string, source: string, chars: number, uses: number, usedIn: number, last: number | null, tools: number | null = null): Capability => ({
    kind, name, source, tools, chars, offeredIn: 6, uses, usedIn, lastUsedAt: last === null ? null : ago(last),
  });
  const friction = (cause: FrictionGroup["cause"], subject: string, count: number, example: string, fix: object | null, sessions = [lisbon]): FrictionGroup => ({
    cause, subject, count, sessions, lastAt: ago(1), example, fix: fix === null ? null : JSON.stringify(fix),
  });

  return {
    sessions: 6,
    since: ago(47),
    projectInstructions: "claude-md-or-agents-md",
    files: [
      file("/etc/claude-code/CLAUDE.md", { scope: "managed", status: "missing", note: "Managed policy", changedAt: null, loadedIn: 0 }, ""),
      file("~/.claude/CLAUDE.md", { scope: "user", status: "start", note: "Your instructions, every project" }, "# General\n- Answer in short sentences\n- Ask before deleting files\n"),
      file("~/.claude/rules/writing.md", { scope: "rule", status: "start", note: "Your rules, every project" }),
      file("~/workspaces/CLAUDE.md", { scope: "parent", status: "start", note: "A folder above this one" }),
      file("CLAUDE.local.md", { scope: "local", status: "start", note: "This folder, only you" }, "My home station is Mannheim Hbf.\n"),
      file("AGENTS.md", { scope: "agents", status: "skipped", note: "Claude reads CLAUDE.local.md instead", changedAt: ago(3), changedBy: hotel, loadedIn: 0 }, agents),
      file("~/.claude/projects/-Users-alper-workspaces-traveling/memory/MEMORY.md", { scope: "memory-index", status: "start", note: "Auto memory, written by Claude", changedBy: lisbon }, "- [Lisbon dates](project_lisbon-dates.md): 20 to 24 March\n- [Walking pace](feedback_walking-pace.md): 15 km a day is fine\n"),
      file("plans/CLAUDE.md", { scope: "project", status: "later", note: "When Claude opens a file in plans/", loadedIn: 2 }),
      file(".claude/rules/budget.md", { scope: "rule", status: "later", note: "When Claude works on budget/**", loadedIn: 1 }, "---\npaths: budget/**\n---\nAlways state the exchange rate.\n"),
      file("~/.claude/projects/-Users-alper-workspaces-traveling/memory/project_lisbon-dates.md", { scope: "memory", status: "later", note: "When Claude needs it", memoryType: "project", changedAt: ago(0), changedBy: lisbon, loadedIn: 1 }),
      file("~/.claude/projects/-Users-alper-workspaces-traveling/memory/feedback_walking-pace.md", { scope: "memory", status: "later", note: "When Claude needs it", memoryType: "feedback", changedAt: ago(2), loadedIn: 0 }),
    ],
    check: { session: lisbon, at: ago(0), notLoaded: [], unexpected: [], changedSince: [] },
    atStart: [
      { label: "Tools with full description", count: 13, chars: 28_000 },
      { label: "System prompt", count: 1, chars: 14_500 },
      { label: "MCP server instructions", count: 2, chars: 3_900 },
      { label: "Skill descriptions", count: 5, chars: 1_420 },
      { label: "Hook output", count: 1, chars: 1_200 },
      { label: "Tool names (loaded on demand)", count: 33, chars: 1_050 },
      { label: "Instruction files", count: 5, chars: 640 },
    ],
    capabilities: [
      capability("skill", "itinerary", "Project · .claude/skills", 312, 9, 6, 0),
      capability("skill", "rail-prices", "Project · .claude/skills", 190, 4, 3, 5),
      capability("skill", "superpowers:brainstorm", "Plugin superpowers", 240, 0, 0, null),
      capability("skill", "pack", "Personal · ~/.claude/skills", 208, 0, 0, null),
      capability("server", "maps", "MCP settings or built in", 420, 31, 4, 2, 7),
      capability("server", "rail-api", "MCP settings or built in", 260, 12, 2, 5, 4),
      capability("server", "github", "MCP settings or built in", 3_710, 0, 0, null, 22),
      capability("tool", "Bash", "Claude Code", 4_354, 88, 6, 0),
      capability("tool", "Read", "Claude Code", 2_063, 61, 6, 0),
      capability("tool", "ScheduleWakeup", "Claude Code", 4_442, 0, 0, null),
      capability("agent", "budget-checker", "Project · .claude/agents", 180, 2, 1, 21),
      capability("agent", "Explore", "Claude Code", 539, 0, 0, null),
      capability("hook", "SessionStart:startup", "Settings or plugin", 1_200, 6, 6, 0),
    ],
    friction: [
      friction("sandbox", "api.example-rail.eu", 5, "curl https://api.example-rail.eu/v1/fares", { sandbox: { network: { allowedDomains: ["api.example-rail.eu"] } } }, [lisbon, rail]),
      friction("sandbox", "~/workspaces/shared/rates.csv", 2, "cp rates.csv ~/workspaces/shared/", { sandbox: { filesystem: { allowWrite: ["~/workspaces/shared/rates.csv"] } } }, [rail]),
      friction("asked", "git commit", 7, "git commit -m rates", { permissions: { allow: ["Bash(git commit *)"] } }, [lisbon, rail, hotel]),
      friction("missing", "jq", 3, "curl -s https://example.org/fares.json | jq '.[0]'", null, [rail]),
      friction("classifier", "rm", 1, "rm -rf plans/old", null, [hotel]),
      friction("you", "Edit plans/lisbon.md", 1, "plans/lisbon.md", null),
    ],
    hints: [
      { about: "instructions", title: "Claude does not read AGENTS.md here", text: "Open the file under Instructions to see how to change that." },
      { about: "tools", title: "github is in every session here, but never used", text: "22 tools, about 930 tokens at every start. Turn it off for this folder with /mcp in a claude session." },
      { about: "permissions", title: "14 interruptions could be avoided", text: "Permissions shows the setting for each of them." },
    ],
  };
}

/** After Figma screen 19, "Context · All workspaces". */
export function sampleAllWorkspaces(now: number): AllWorkspaces {
  const shared = (kind: SharedCapability["kind"], name: string, chars: number, inContext: number, uses: number, usedIn: readonly string[], last: number | null, tools: number | null = null): SharedCapability => ({
    kind, name, tools, chars, inContext, uses, usedIn: usedIn.map((folder) => `~/workspaces/${folder}`), lastUsedAt: last === null ? null : new Date(now - last * DAY).toISOString(),
  });
  return {
    workspaces: 6,
    sessions: 41,
    capabilities: [
      shared("server", "github", 3_710, 5, 0, [], null, 22),
      shared("server", "maps", 420, 2, 31, ["traveling"], 2, 7),
      shared("server", "rail-api", 560, 2, 14, ["traveling", "budget"], 5, 4),
      shared("skill", "pack", 208, 6, 0, [], null),
      shared("skill", "itinerary", 312, 6, 9, ["traveling"], 0),
      shared("skill", "rail-prices", 190, 6, 6, ["traveling", "budget"], 5),
    ],
    hints: [{ about: "tools", title: "github is in context in 5 workspaces, but used in none", text: "22 tools, about 930 tokens at every start. Turn it off in each folder with /mcp in a claude session." }],
  };
}
