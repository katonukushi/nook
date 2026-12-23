/** Figma explorations X4 and X5: session details, opened by the status tag. */
import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { SessionDetail, SessionProcess } from "@nook/contract";
import { bytes, plural, short } from "../core/numbers";
import { clock } from "../core/time";
import { StateDot, markerOf, type Marker } from "./sidebar";
import "./details.css";

const STATE_TAG: Readonly<Record<Marker, string>> = { running: "running", waiting: "waits for you", ended: "ended", archived: "archived", failed: "failed" };

const STATUS: Readonly<Record<SessionProcess["status"], string>> = {
  busy: "Claude is working",
  waiting: "Claude needs an answer",
  idle: "Claude waits for you",
  unknown: "unknown",
};

function Rows({ rows }: { readonly rows: readonly (readonly [string, string, "code"?])[] }): JSX.Element {
  return (
    <dl class="details__rows">
      {rows.map(([label, value, code]) => (
        <div key={label} class="details__row">
          <dt class="type-caption">{label}</dt>
          <dd class={code === undefined ? "type-interface" : "type-code"}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Details({ session, now }: { readonly session: SessionDetail; readonly now: number }): JSX.Element {
  const { summary, process, facts } = session;
  const { tokens } = facts;
  return (
    <div class="details" role="dialog" aria-label="Session details">
      {process !== null && (
        <>
          <strong class="type-interface-strong">Running</strong>
          <Rows rows={[
            ["Process", `pid ${String(process.pid)}, since ${clock(process.startedAt, now)}`, "code"],
            ["Status", STATUS[process.status]],
            ["Started in", process.folder, "code"],
          ]} />
          <hr />
        </>
      )}
      <Rows rows={[
        ["Session ID", summary.id, "code"],
        ["Ran", `${facts.startedAt === null ? "" : `${clock(facts.startedAt, now)} to `}${process === null ? clock(summary.updatedAt, now) : "now"}`],
        ["Model", facts.models.join(", ") || "none", "code"],
        ["Tokens", `${short(tokens.input + tokens.cacheWrite)} in · ${short(tokens.output)} out · ${short(tokens.cacheRead)} from cache`],
        ["Context", `${short(facts.contextTokens)} tokens at the newest reply`],
        ["History", facts.compactions === 0 ? "never compacted" : `compacted ${plural(facts.compactions, "time")}`],
        ["Tool calls", `${plural(facts.toolCalls, "call")}${facts.blockedCalls === 0 ? ", none stopped" : `, ${String(facts.blockedCalls)} stopped`}`],
        ["Transcript", `${bytes(facts.bytes)}${facts.claudeVersion === null ? "" : `, Claude Code ${facts.claudeVersion}`}`],
      ]} />
      <p class="details__source type-caption">
        {process === null
          ? summary.state === "archived" ? "From the copy in nook's backup." : "From Claude Code's transcript."
          : "From Claude Code's list of running sessions and the transcript. The pid helps you find the terminal."}
      </p>
    </div>
  );
}

export function StatusTag({ session, now }: { readonly session: SessionDetail; readonly now: number }): JSX.Element {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: Event): void => { if (e.target instanceof Node && root.current?.contains(e.target) !== true) setOpen(false); };
    const key = (e: KeyboardEvent): void => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);

  const marker = markerOf(session.summary);
  return (
    <div class="tag-anchor" ref={root}>
      <button type="button" class={`tag tag--${marker} type-interface-strong${open ? " tag--open" : ""}`} aria-expanded={open} title="Session details" onClick={() => { setOpen(!open); }}>
        <StateDot marker={marker} />
        {STATE_TAG[marker]}
      </button>
      {open && <Details session={session} now={now} />}
    </div>
  );
}
