/**
 * What Claude reads, can use and really uses in this workspace, and what gets in its way.
 * Figma: Context, with the tabs Instructions, Skills and tools, Permissions, All workspaces.
 */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { AllWorkspaces, Capability, CapabilityKind, ContextPart, FrictionCause, FrictionGroup, Hint, SessionId, SharedCapability, WorkspaceContext } from "@nook/contract";
import { aboutTokens, plural, tokenCount } from "../core/numbers";
import { dayAgo, timeAgo } from "../core/time";
import { CONTEXT_TABS, type ContextTab } from "../core/view";
import { Instructions } from "./instructions";
import { Notice } from "./notice";
import { Page, Section } from "./page";
import { Snippet } from "./snippet";
import { Table, type Column } from "./table";
import { Tabs, Toolbar } from "./toolbar";
import "./contextView.css";

const TAB_LABEL: Readonly<Record<ContextTab, string>> = { instructions: "Instructions", tools: "Skills and tools", permissions: "Permissions", workspaces: "All workspaces" };

export interface ContextProps {
  readonly context: WorkspaceContext;
  readonly now: number;
  readonly onSession: (id: SessionId) => void;
}

// ---------- Skills and tools ----------

const KINDS: readonly { readonly kind: CapabilityKind; readonly title: string; readonly note?: string; readonly unit: string }[] = [
  { kind: "server", title: "MCP servers", unit: "call" },
  { kind: "skill", title: "Skills", unit: "run" },
  { kind: "tool", title: "Built-in tools", note: "Come with Claude Code. Some load their description only when needed.", unit: "call" },
  { kind: "agent", title: "Subagents", note: "Each one starts with an empty context of its own.", unit: "run" },
  { kind: "hook", title: "Hooks", note: "Only those whose result Claude Code records. What they print goes into the context.", unit: "run" },
];

const CAPABILITY_COLUMNS: readonly Column[] = [
  { label: "Name", kind: "name" }, { label: "Comes from", kind: "wide" }, { label: "Tokens at start", kind: "number" }, { label: "In sessions", kind: "number" }, { label: "Used here", kind: "last" },
];

function capabilityCells(c: Capability, unit: string, sessions: number, now: number): readonly JSX.Element[] {
  return [
    <span class="type-code" title={c.tools === null ? c.name : `${c.name}: ${plural(c.tools, "tool")}`}>{c.kind === "skill" ? `/${c.name}` : c.name}</span>,
    <span title={c.source}>{c.source}</span>,
    <>{tokenCount(c.chars)}</>,
    <>{c.offeredIn === 0 ? "Not recorded" : `${String(c.offeredIn)} of ${String(sessions)}`}</>,
    c.uses === 0 || c.lastUsedAt === null
      ? <>Never</>
      : <span title={`In ${plural(c.usedIn, "session")}`}>{plural(c.uses, unit)}, {timeAgo(c.lastUsedAt, now)}</span>,
  ];
}

function Hints({ hints }: { readonly hints: readonly Hint[] }): JSX.Element | null {
  return hints.length === 0 ? null : (
    <div class="notices">{hints.map(({ title, text }) => <Notice key={title} kind="neutral" title={title}><span class="type-interface">{text}</span></Notice>)}</div>
  );
}

const LARGEST = 4;

/** The largest parts, and the rest as one. */
export function foldParts(parts: readonly ContextPart[]): readonly { readonly label: string; readonly chars: number; readonly what?: string }[] {
  const sorted = [...parts].sort((a, b) => b.chars - a.chars);
  const rest = sorted.slice(LARGEST);
  const [only] = rest;
  if (only === undefined || rest.length === 1) return sorted;
  return [...sorted.slice(0, LARGEST), { label: "Everything else", chars: rest.reduce((sum, p) => sum + p.chars, 0), what: rest.map((p) => p.label).join(", ") }];
}

function Tools({ context, now }: ContextProps): JSX.Element {
  const total = context.atStart.reduce((sum, part) => sum + part.chars, 0);
  const parts = foldParts(context.atStart);
  const largest = Math.max(1, ...parts.map((part) => part.chars));
  return (
    <Page wide>
      <Hints hints={context.hints.filter((h) => h.about === "tools")} />
      {parts.length > 0 && (
        <Section title="What fills the context before you type" note={`Newest session, ${aboutTokens(total)}`}>
          <ul class="parts type-interface">
            {parts.map(({ label, chars, what }) => (
              <li key={label} title={what}>
                <span>{label}</span>
                <span><span class="parts__bar" style={{ width: `${String((chars / largest) * 100)}%` }} /></span>
                <span class="parts__value">{tokenCount(chars)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {KINDS.map(({ kind, title, note, unit }) => {
        const rows = context.capabilities.filter((c) => c.kind === kind);
        return rows.length === 0 ? null : (
          <Section key={kind} title={title} {...(note === undefined ? {} : { note })}>
            <Table columns={CAPABILITY_COLUMNS} rows={rows.map((c) => ({ key: c.name, cells: capabilityCells(c, unit, context.sessions, now) }))} />
          </Section>
        );
      })}
      {context.capabilities.length === 0 && <p class="empty-page type-interface">No session here has recorded its tools yet.</p>}
    </Page>
  );
}

// ---------- Permissions ----------

const CAUSES: readonly { readonly cause: FrictionCause; readonly title: string; readonly note?: string }[] = [
  { cause: "sandbox", title: "Blocked by the sandbox", note: "Allow it in .claude/settings.json if Claude should do this without stopping." },
  { cause: "asked", title: "Waited for your approval", note: "Claude stood still until you said yes." },
  { cause: "rule", title: "Stopped by permission rules", note: "No rule allowed it, or a rule denied it." },
  { cause: "classifier", title: "Stopped by auto mode", note: "Claude Code judged it too risky to run without you." },
  { cause: "safety", title: "Stopped by a safety check", note: "Built into Claude Code; no setting turns it off." },
  { cause: "hook", title: "Stopped by a hook", note: "One of your hooks said no." },
  { cause: "you", title: "Declined by you" },
  { cause: "missing", title: "Programs that are missing", note: "Claude had to find another way." },
];

function spaced(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(spaced).join(", ")}]`;
  if (typeof value === "object" && value !== null) return `{ ${Object.entries(value).map(([key, inner]) => `${JSON.stringify(key)}: ${spaced(inner)}`).join(", ")} }`;
  return JSON.stringify(value);
}

/** The setting as a line to add to a settings file: without the outer braces, which are there already. */
export function settingLine(fix: string): string {
  return spaced(JSON.parse(fix)).replace(/^\{ (.*) \}$/s, "$1");
}

/** The name twice in one file would silently drop the first one, and with it rules that protect you. */
function settingKey(fix: string): string {
  return /^"[^"]+"/.exec(settingLine(fix))?.[0] ?? "it";
}

const FRICTION_COLUMNS: readonly Column[] = [
  { label: "What Claude wanted", kind: "name" }, { label: "Newest session", kind: "wide" }, { label: "Times", kind: "number" }, { label: "Sessions", kind: "number" }, { label: "Last", kind: "last" },
];

function Friction({ rows, now, onSession }: { readonly rows: readonly FrictionGroup[]; readonly now: number; readonly onSession: (id: SessionId) => void }): JSX.Element {
  const [chosen, setChosen] = useState<string | null>(null);
  const fixable = rows.filter((r) => r.fix !== null);
  const shown = fixable.find((r) => r.subject === chosen) ?? fixable[0];
  return (
    <>
      <Table
        columns={FRICTION_COLUMNS}
        rows={rows.map((group) => {
          const newest = group.sessions[0];
          const title = group.example === "" || group.example === group.subject ? group.subject : `${group.subject}\n${group.example}`;
          return {
            key: group.subject,
            cells: [
              group.fix !== null && fixable.length > 1
                ? <button type="button" class="wanted type-code" aria-pressed={group === shown} title={`${title}\nClick for its setting`} onClick={() => { setChosen(group.subject); }}>{group.subject}</button>
                : <span class="type-code" title={title}>{group.subject}</span>,
              newest === undefined ? <></> : <button type="button" class="link" title={newest.title} onClick={() => { onSession(newest.id); }}>{newest.title}</button>,
              <>{group.count.toLocaleString("en-US")}</>,
              <>{group.sessions.length}</>,
              <>{dayAgo(group.lastAt, now)}</>,
            ],
          };
        })}
      />
      {shown?.fix != null && <Snippet label={`To allow ${shown.subject}, merge into .claude/settings.json and keep what ${settingKey(shown.fix)} already has there`} text={settingLine(shown.fix)} />}
    </>
  );
}

function Permissions({ context, now, onSession }: ContextProps): JSX.Element {
  return (
    <Page wide>
      {context.friction.length === 0 && <p class="empty-page type-interface">Nothing stopped or slowed Claude down in {plural(context.sessions, "session")}.</p>}
      {CAUSES.map(({ cause, title, note }) => {
        const rows = context.friction.filter((f) => f.cause === cause);
        return rows.length === 0 ? null : <Section key={cause} title={title} {...(note === undefined ? {} : { note })}><Friction rows={rows} now={now} onSession={onSession} /></Section>;
      })}
    </Page>
  );
}

// ---------- All workspaces ----------

const SHARED_COLUMNS: readonly Column[] = [
  { label: "Name", kind: "name" }, { label: "Used in", kind: "wide" }, { label: "Tokens at start", kind: "number" }, { label: "In context", kind: "number" }, { label: "Used", kind: "last" },
];

const nameOf = (folder: string): string => folder.split("/").at(-1) ?? folder;

function sharedCells(c: SharedCapability, unit: string, workspaces: number, now: number): readonly JSX.Element[] {
  // Next to a terminal there is no column for it, only a second line.
  const where = c.usedIn.map(nameOf).join(", ");
  return [
    <>
      <span class="type-code" title={c.tools === null ? c.name : `${c.name}: ${plural(c.tools, "tool")}`}>{c.kind === "skill" ? `/${c.name}` : c.name}</span>
      {where !== "" && <span class="table__second type-caption" title={c.usedIn.join("\n")}>{`in ${where}`}</span>}
    </>,
    where === "" ? <>Nowhere</> : <span title={c.usedIn.join("\n")}>{where}</span>,
    <>{tokenCount(c.chars)}</>,
    <>{`${String(c.inContext)} of ${String(workspaces)}`}</>,
    c.lastUsedAt === null ? <>Never</> : <>{plural(c.uses, unit)}, {timeAgo(c.lastUsedAt, now)}</>,
  ];
}

function Everywhere({ all, error, now }: { readonly all: AllWorkspaces | null; readonly error: string | null; readonly now: number }): JSX.Element {
  if (all === null) {
    return <Page wide><p class="empty-page type-interface">{error === null ? "Reading the sessions of every workspace. The first time takes a few seconds." : `Could not load this: ${error}`}</p></Page>;
  }
  return (
    <Page wide>
      <Hints hints={all.hints} />
      {KINDS.map(({ kind, title, unit }) => {
        const rows = all.capabilities.filter((c) => c.kind === kind);
        return rows.length === 0 ? null : (
          <Section key={kind} title={title}>
            <Table columns={SHARED_COLUMNS} rows={rows.map((c) => ({ key: c.name, cells: sharedCells(c, unit, all.workspaces, now) }))} />
          </Section>
        );
      })}
      {all.capabilities.length === 0 && <p class="empty-page type-interface">No session has recorded its tools yet.</p>}
    </Page>
  );
}

// ---------- The page ----------

function noteOf(tab: ContextTab, context: WorkspaceContext, all: AllWorkspaces | null): string {
  const sessions = plural(context.sessions, "session");
  switch (tab) {
    case "instructions": {
      const about = aboutTokens(context.files.filter((f) => f.status === "start").reduce((sum, f) => sum + f.chars, 0));
      return `${about.slice(0, 1).toUpperCase()}${about.slice(1)} at every start`;
    }
    case "tools": return `From ${sessions}`;
    case "permissions": return `${plural(context.friction.reduce((sum, f) => sum + f.count, 0), "interruption")} in ${sessions}`;
    case "workspaces": return all === null ? "" : `From ${plural(all.sessions, "session")} in ${plural(all.workspaces, "workspace")}`;
  }
}

export interface ContextViewProps extends ContextProps {
  readonly tab: ContextTab;
  readonly onTab: (tab: ContextTab) => void;
  /** Null until it was read, which happens only when its tab is open. */
  readonly all: AllWorkspaces | null;
  readonly error: string | null;
}

export function ContextView(props: ContextViewProps): JSX.Element {
  const { tab, onTab, context, all, error } = props;
  const page = (): JSX.Element => {
    switch (tab) {
      case "instructions": return <Instructions {...props} />;
      case "tools": return <Tools {...props} />;
      case "permissions": return <Permissions {...props} />;
      case "workspaces": return <Everywhere {...props} />;
    }
  };
  return (
    <>
      <Toolbar title="Context" tabs={<Tabs label="Context" tabs={CONTEXT_TABS.map((id) => ({ id, label: TAB_LABEL[id] }))} open={tab} onOpen={onTab} />}>
        <span class="toolbar__note type-interface">{noteOf(tab, context, all)}</span>
      </Toolbar>
      {error !== null && (tab !== "workspaces" || all !== null) && (
        <div class="outdated"><Notice kind="problem" title="This may be out of date"><span class="type-interface">{`nook could not read it again: ${error}`}</span></Notice></div>
      )}
      {page()}
    </>
  );
}
