/**
 * What Claude reads, can use and really uses in this workspace, and what gets in its way.
 * Figma explorations X1 (Instructions) and X6 (Skills & tools); Permissions & sandbox follows their style.
 */
import type { ComponentChildren, JSX } from "preact";
import { useState } from "preact/hooks";
import type { Capability, CapabilityKind, FrictionCause, FrictionGroup, SessionId, Workspace, WorkspaceContext } from "@nook/contract";
import { aboutTokens, plural } from "../core/numbers";
import { timeAgo } from "../core/time";
import { CONTEXT_TABS, type ContextTab } from "../core/view";
import { CopyButton } from "./copyButton";
import { Instructions } from "./instructions";
import "./contextView.css";

const TAB_LABEL: Readonly<Record<ContextTab, string>> = { instructions: "Instructions", tools: "Skills & tools", permissions: "Permissions & sandbox" };

export interface ContextProps {
  readonly workspace: Workspace;
  readonly context: WorkspaceContext;
  readonly now: number;
  readonly onSession: (id: SessionId) => void;
}

function Section({ title, note, children }: { readonly title: string; readonly note: string; readonly children: ComponentChildren }): JSX.Element {
  return (
    <section class="ctx-section">
      <h2 class="ctx-section__head type-interface-strong">{title} <span class="ctx-section__note type-caption">{note}</span></h2>
      {children}
    </section>
  );
}

function Hints({ hints }: { readonly hints: readonly string[] }): JSX.Element | null {
  return hints.length === 0 ? null : <ul class="hints type-interface">{hints.map((hint) => <li key={hint}>{hint}</li>)}</ul>;
}

// ---------- Skills & tools ----------

/** Longer tables start folded: the used ones come first. */
const FOLDED = 8;

const KINDS: readonly { readonly kind: CapabilityKind; readonly title: string; readonly note: string; readonly unit: string }[] = [
  { kind: "server", title: "MCP SERVERS", note: "Their instructions and tool names are in context at every start.", unit: "call" },
  { kind: "skill", title: "SKILLS", note: "Descriptions are in context at every start; the full skill loads when it runs.", unit: "run" },
  { kind: "tool", title: "BUILT-IN TOOLS", note: "Come with Claude Code. Some load their description only when needed.", unit: "call" },
  { kind: "agent", title: "SUBAGENTS", note: "Descriptions are in context; each one starts with an empty context of its own.", unit: "run" },
  { kind: "hook", title: "HOOKS", note: "Only hooks whose result Claude Code records. What they print goes into the context.", unit: "run" },
];

function CapabilityTable({ rows, unit, sessions, workspace, now }: { readonly rows: readonly Capability[]; readonly unit: string; readonly sessions: number; readonly workspace: string; readonly now: number }): JSX.Element {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, FOLDED);
  const servers = rows[0]?.kind === "server";
  return (
    <div class="table">
      <table class="type-caption">
        <thead>
          <tr>
            <th class="col-name">Name</th><th class="col-source">Comes from</th>{servers && <th class="col-small">Tools</th>}
            <th>Tokens at start</th><th class="col-offered">Offered in</th><th class="col-used">Used in {workspace}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((c) => (
            <tr key={c.name}>
              <td class="col-name type-code" title={c.name}>{c.kind === "skill" ? `/${c.name}` : c.name}</td>
              <td class="quiet">{c.source}</td>
              {servers && <td>{c.tools}</td>}
              <td>{c.chars === 0 ? <span class="quiet">nothing</span> : aboutTokens(c.chars).replace(/ tokens?$/, "")}</td>
              <td>{c.offeredIn === 0 ? <span class="quiet">not recorded</span> : `${String(c.offeredIn)} of ${String(sessions)}`}</td>
              <td>
                {c.uses === 0 || c.lastUsedAt === null
                  ? <span class={c.kind === "server" ? "bad" : "quiet"}>never</span>
                  : <span class={c.kind === "hook" ? "" : "good"}>{plural(c.uses, unit)} in {plural(c.usedIn, "session")} · {timeAgo(c.lastUsedAt, now)}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > FOLDED && (
        <button type="button" class="table__more type-interface-strong" aria-expanded={all} onClick={() => { setAll(!all); }}>
          {all ? "Show fewer" : `Show all ${String(rows.length)}`}
        </button>
      )}
    </div>
  );
}

function Tools({ workspace, context, now }: ContextProps): JSX.Element {
  const total = context.atStart.reduce((sum, part) => sum + part.chars, 0);
  const largest = Math.max(1, ...context.atStart.map((part) => part.chars));
  return (
    <div class="ctx-page">
      <Hints hints={context.hints} />
      {context.atStart.length > 0 && (
        <Section title="WHAT FILLS THE CONTEXT AT THE START" note={`Newest session, before your first prompt: ${aboutTokens(total)}.`}>
          <ul class="parts type-caption">
            {context.atStart.map((part) => (
              <li key={part.label}>
                <span>{part.label}{part.count > 1 && <span class="quiet"> · {part.count}</span>}</span>
                <span class="parts__track"><span class="parts__bar" style={{ width: `${String((part.chars / largest) * 100)}%` }} /></span>
                <span class="parts__value">{aboutTokens(part.chars)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {KINDS.map(({ kind, title, note, unit }) => {
        const rows = context.capabilities.filter((c) => c.kind === kind);
        return rows.length === 0 ? null : (
          <Section key={kind} title={title} note={note}>
            <CapabilityTable rows={rows} unit={unit} sessions={context.sessions} workspace={workspace.name} now={now} />
          </Section>
        );
      })}
      {context.capabilities.length === 0 && <p class="ctx-empty type-interface">No session here has recorded its tools yet.</p>}
    </div>
  );
}

// ---------- Permissions & sandbox ----------

const CAUSES: readonly { readonly cause: FrictionCause; readonly title: string; readonly note: string }[] = [
  { cause: "sandbox", title: "BLOCKED BY THE SANDBOX", note: "Hosts and files a command wanted, but the sandbox does not allow." },
  { cause: "asked", title: "WAITED FOR YOUR APPROVAL", note: "Claude stood still until you allowed it by hand." },
  { cause: "rule", title: "STOPPED BY PERMISSION RULES", note: "No rule allowed it, or a rule denied it." },
  { cause: "classifier", title: "STOPPED BY AUTO MODE", note: "Claude Code judged the action too risky to run without you." },
  { cause: "safety", title: "STOPPED BY A SAFETY CHECK", note: "Built into Claude Code; no setting turns it off." },
  { cause: "hook", title: "STOPPED BY A HOOK", note: "One of your hooks said no." },
  { cause: "you", title: "DECLINED BY YOU", note: "You said no in the terminal." },
  { cause: "missing", title: "MISSING PROGRAMS", note: "Commands that are not installed. Claude had to find another way." },
];

/** `{"sandbox":{"network":{"allowedDomains":["x"]}}}` reads better as `sandbox.network.allowedDomains: x`. */
export function readableSetting(fix: string): string {
  let value: unknown = JSON.parse(fix);
  const path: string[] = [];
  while (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const [entry] = Object.entries(value);
    if (entry === undefined) break;
    path.push(entry[0]);
    value = entry[1];
  }
  return `${path.join(".")}: ${Array.isArray(value) ? value.join(", ") : JSON.stringify(value)}`;
}

function FrictionTable({ rows, now, onSession }: { readonly rows: readonly FrictionGroup[]; readonly now: number; readonly onSession: (id: SessionId) => void }): JSX.Element {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, FOLDED);
  const fixable = rows.some((group) => group.fix !== null);
  return (
    <div class="table">
      <table class="type-caption">
        <thead><tr><th class={fixable ? "col-subject" : ""}>What</th><th class="col-small">Times</th><th class="col-session">Newest session</th>{fixable && <th class="col-fix">Setting that would allow it</th>}</tr></thead>
        <tbody>
          {shown.map((group) => {
            const newest = group.sessions[0];
            return (
              <tr key={group.subject}>
                <td class="col-subject">
                  <span class="type-code clip" title={group.subject}>{group.subject}</span>
                  {group.example !== "" && group.example !== group.subject && <span class="quiet clip" title={group.example}>{group.example}</span>}
                </td>
                <td>{group.count}</td>
                <td>
                  {newest !== undefined && <button type="button" class="link clip" title={newest.title} onClick={() => { onSession(newest.id); }}>{newest.title}</button>}
                  <span class="quiet">{timeAgo(group.lastAt, now)}{group.sessions.length > 1 && ` · in ${String(group.sessions.length)} sessions`}</span>
                </td>
                {fixable && <td class="col-fix">{group.fix === null ? <span class="quiet">—</span> : <span class="fix"><code class="type-code" title={group.fix}>{readableSetting(group.fix)}</code><CopyButton text={group.fix} /></span>}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > FOLDED && (
        <button type="button" class="table__more type-interface-strong" aria-expanded={all} onClick={() => { setAll(!all); }}>{all ? "Show fewer" : `Show all ${String(rows.length)}`}</button>
      )}
    </div>
  );
}

function Permissions({ context, now, onSession }: ContextProps): JSX.Element {
  return (
    <div class="ctx-page">
      {context.friction.length === 0 && <p class="ctx-empty type-interface">Nothing stopped or slowed Claude down in {plural(context.sessions, "session")}.</p>}
      {context.friction.some((f) => f.fix !== null) && (
        <p class="hints type-interface">Add a setting to <code class="type-code">.claude/settings.json</code> (merge it with what is there) if you want Claude to do this without stopping. nook changes nothing itself.</p>
      )}
      {CAUSES.map(({ cause, title, note }) => {
        const rows = context.friction.filter((f) => f.cause === cause);
        return rows.length === 0 ? null : <Section key={cause} title={title} note={note}><FrictionTable rows={rows} now={now} onSession={onSession} /></Section>;
      })}
    </div>
  );
}

// ---------- The view ----------

function headline(tab: ContextTab, { workspace, context }: ContextProps): readonly [string, string] {
  switch (tab) {
    case "instructions": {
      const chars = context.files.filter((f) => f.status === "start").reduce((sum, f) => sum + f.chars, 0);
      return [`What Claude reads in ${workspace.name}`, `${aboutTokens(chars)} at every session start`];
    }
    case "tools": return [`What Claude can use in ${workspace.name}`, `from ${plural(context.sessions, "session")}`];
    case "permissions": {
      const count = context.friction.reduce((sum, f) => sum + f.count, 0);
      return [`What gets in Claude's way in ${workspace.name}`, `${plural(count, "interruption")} in ${plural(context.sessions, "session")}`];
    }
  }
}

export function ContextView(props: ContextProps & { readonly tab: ContextTab; readonly onTab: (tab: ContextTab) => void }): JSX.Element {
  const { tab, onTab } = props;
  const [title, note] = headline(tab, props);
  return (
    <>
      <header class="header"><h1 class="header__title type-title">{title}</h1><span class="header__note type-caption">{note}</span></header>
      <nav class="tabs" aria-label="Context">
        {CONTEXT_TABS.map((t) => (
          <button key={t} type="button" class={`tabs__tab type-interface-strong${t === tab ? " tabs__tab--open" : ""}`} aria-current={t === tab ? "page" : undefined} onClick={() => { onTab(t); }}>{TAB_LABEL[t]}</button>
        ))}
      </nav>
      {tab === "instructions" ? <Instructions {...props} /> : tab === "tools" ? <Tools {...props} /> : <Permissions {...props} />}
    </>
  );
}
