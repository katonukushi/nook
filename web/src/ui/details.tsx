/** Figma: Details panel. Facts about the open session, and an outline of its prompts to jump to. */
import { Fragment, type ComponentChildren, type JSX } from "preact";
import { useState } from "preact/hooks";
import type { Kept, MessageId, SessionDetail } from "@nook/contract";
import { plural, short } from "../core/numbers";
import { changedFiles, longDay, promptsOf } from "../core/sessionFacts";
import { clock, timeOfDay } from "../core/time";
import "./details.css";

function Section({ title, children }: { readonly title: string; readonly children: ComponentChildren }): JSX.Element {
  return <section class="details__section"><h2 class="details__label type-caption">{title}</h2>{children}</section>;
}

/** A long path breaks after a slash, not inside a name. */
function Breakable({ text }: { readonly text: string }): JSX.Element {
  return <>{text.split("/").map((part, i) => <Fragment key={i}>{i > 0 && <>/<wbr /></>}{part}</Fragment>)}</>;
}

function Facts({ rows }: { readonly rows: readonly (readonly [label: string, value: string, more?: string])[] }): JSX.Element {
  return (
    <dl class="details__facts type-interface">
      {rows.map(([label, value, more]) => <div key={label} class="fact" title={more}><dt>{label}</dt><dd><Breakable text={value} /></dd></div>)}
    </dl>
  );
}

function transcript({ transcriptUntil, copy }: Kept, now: number): string {
  if (copy === "only") return "Deleted by Claude Code";
  if (transcriptUntil === null) return "Unknown";
  return Date.parse(transcriptUntil) <= now ? "The next start of Claude Code, which deletes it" : `${longDay(transcriptUntil, now)}, then Claude Code deletes it`;
}

const COPY: Readonly<Record<Kept["copy"], string>> = {
  current: "Copied, stays after that",
  behind: "Copied, the newest lines follow",
  failed: "The last copy failed",
  off: "Off",
  only: "The only copy, stays",
};

const FILES = 8;

function Files({ session }: { readonly session: SessionDetail }): JSX.Element | null {
  const [all, setAll] = useState(false);
  const files = changedFiles(session.messages);
  if (files.length === 0) return null;
  return (
    <Section title="Files changed">
      <ul class="outline">
        {(all ? files : files.slice(0, FILES)).map(({ path, added, removed }) => (
          <li key={path} class="outline__row">
            <span class="outline__mark type-caption">{`+${String(added)} −${String(removed)}`}</span>
            <span class="outline__text outline__text--path type-interface" title={path}><bdi>{path}</bdi></span>
          </li>
        ))}
      </ul>
      {files.length > FILES && <button type="button" class="outline__more type-interface" onClick={() => { setAll(!all); }}>{all ? "Show less" : `Show all ${String(files.length)}`}</button>}
    </Section>
  );
}

export interface DetailsProps {
  readonly session: SessionDetail;
  readonly startedIn: string;
  readonly now: number;
  /** The prompt on screen. */
  readonly current: MessageId | null;
  readonly onPrompt: (id: MessageId) => void;
}

export function Details({ session, startedIn, now, current, onPrompt }: DetailsProps): JSX.Element {
  const { facts, kept, messages } = session;
  const { tokens } = facts;
  const prompts = promptsOf(messages);
  const compacted = facts.compactions === 0 ? "" : `, compacted ${plural(facts.compactions, "time")}`;
  return (
    <aside class="details" aria-label="Session details">
      <Section title="Session">
        <Facts rows={[
          ["Model", facts.models.join(", ") || "None yet"],
          ["Tokens", `${short(tokens.input + tokens.cacheWrite)} in · ${short(tokens.output)} out`, `${short(tokens.cacheRead)} more came from the cache`],
          ["Context", `${short(facts.contextTokens)} at the last reply${compacted}`],
          ["Tool calls", `${facts.toolCalls.toLocaleString("en-US")}, ${facts.blockedCalls === 0 ? "none" : String(facts.blockedCalls)} stopped`],
          ["Started in", startedIn],
        ]} />
      </Section>
      <Section title="Kept until">
        <Facts rows={[["Transcript", transcript(kept, now)], ["Backup", COPY[kept.copy]]]} />
      </Section>
      <Files session={session} />
      {prompts.length > 0 && (
        <Section title="Prompts">
          <ol class="outline">
            {prompts.map(({ id, text, at }) => (
              <li key={id}>
                <button type="button" class={`outline__row outline__row--button${id === current ? " outline__row--open" : ""}`} aria-current={id === current ? "true" : undefined} title={at === null ? undefined : clock(at, now)} onClick={() => { onPrompt(id); }}>
                  <span class="outline__mark type-caption">{at === null ? "" : timeOfDay(at)}</span>
                  <span class="outline__text type-interface">{text.slice(0, 200)}</span>
                </button>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </aside>
  );
}
