/** Figma: Dock. The one floating thing on the main window: how to carry on in the terminal. */
import type { JSX } from "preact";
import { useEffect } from "preact/hooks";
import type { SessionDetail, SessionId } from "@nook/contract";
import { pageIsCovered } from "../core/covered";
import { withFlags } from "../core/preference";
import { commandOf, since, waitingFor } from "../core/sessionFacts";
import { CopyFace, useCopy } from "./copyButton";
import { StateDot, markerOf } from "./sidebar";
import "./dock.css";

/** The command may wrap, the session id never breaks across lines. */
function Command({ text, id }: { readonly text: string; readonly id: SessionId }): JSX.Element {
  const at = text.lastIndexOf(id);
  return (
    <code class="dock__command type-code">
      {at === -1 ? text : <>{text.slice(0, at)}<span class="dock__id">{id}</span>{text.slice(at + id.length)}</>}
    </code>
  );
}

function Running({ session, now }: { readonly session: SessionDetail; readonly now: number }): JSX.Element {
  const { summary, process } = session;
  const marker = markerOf(summary);
  const time = marker === "waiting" ? waitingFor(summary.updatedAt, now) : process === null ? "" : since(process.startedAt, now);
  return (
    <section class="dock" aria-label="Continue this session">
      <StateDot marker={marker} />
      <span class="dock__text type-interface-strong">
        {marker === "waiting" ? "Claude waits for you in the terminal" : summary.status === "busy" ? "Claude is working in your terminal" : "Open in your terminal"}
      </span>
      <span class="dock__note dock__note--end type-interface">{[process === null ? "" : `pid ${String(process.pid)}`, time].filter((part) => part !== "").join(" · ")}</span>
    </section>
  );
}

/** Enter copies too, as long as no control has the focus and no text is selected. */
function useEnter(run: () => void): void {
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key !== "Enter" || e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.target !== document.body || window.getSelection()?.isCollapsed === false || pageIsCovered()) return;
      e.preventDefault();
      run();
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); };
  });
}

function Continue({ session, resumeFlags }: { readonly session: SessionDetail; readonly resumeFlags: string }): JSX.Element {
  const { summary, restoreCommand } = session;
  const resume = withFlags(session.resumeCommand, resumeFlags);
  const [state, copy] = useCopy(commandOf(session, resumeFlags) ?? resume);
  useEnter(copy);
  return (
    <section class="dock" aria-label="Continue this session">
      <div class="dock__text">
        <Command text={restoreCommand ?? resume} id={summary.id} />
        {restoreCommand !== null && <span class="dock__note type-caption" title={resume}>Then claude --resume. Copy takes both.</span>}
      </div>
      <button type="button" class="copy copy--primary type-interface-strong" title="Copy (Enter)" onClick={copy}><CopyFace state={state} label="Copy" /></button>
    </section>
  );
}

export function Dock({ session, resumeFlags, now }: { readonly session: SessionDetail; readonly resumeFlags: string; readonly now: number }): JSX.Element {
  return session.summary.state === "running" ? <Running session={session} now={now} /> : <Continue session={session} resumeFlags={resumeFlags} />;
}
