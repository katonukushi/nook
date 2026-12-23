/** Figma: Command bar (Ended, Running, Archived). What to type in the terminal to go on. */
import type { JSX } from "preact";
import type { SessionDetail, SessionId } from "@nook/contract";
import { withFlags } from "../core/preference";
import { CopyButton } from "./copyButton";
import { StateDot, markerOf } from "./sidebar";
import "./commandBar.css";

/** The command may wrap, the session id never breaks across lines. */
function Command({ text, id }: { readonly text: string; readonly id: SessionId }): JSX.Element {
  const at = text.lastIndexOf(id);
  return (
    <code class="bar__command type-code">
      {at === -1 ? text : <>{text.slice(0, at)}<span class="bar__id">{id}</span>{text.slice(at + id.length)}</>}
    </code>
  );
}

export function CommandBar({ session, resumeFlags }: { readonly session: SessionDetail; readonly resumeFlags: string }): JSX.Element {
  const { summary, restoreCommand } = session;
  const resumeCommand = withFlags(session.resumeCommand, resumeFlags);
  if (summary.state === "running") {
    const marker = markerOf(summary);
    return (
      <section class={`bar bar--${marker}`} aria-label="Continue this session">
        <div class="bar__text">
          <strong class="bar__title type-interface-strong"><StateDot marker={marker} />{marker === "waiting" ? "Claude waits for you in the terminal" : "Running in a terminal"}</strong>
          <span class="bar__note type-interface">Continue it there. Resuming it a second time would make two writers on one session.</span>
        </div>
      </section>
    );
  }
  return (
    <section class="bar" aria-label="Continue this session">
      <div class="bar__text">
        <span class="bar__note type-interface-strong">
          {restoreCommand === null ? "Continue in your terminal" : "Only in nook's backup. Restore it, then resume:"}
        </span>
        {restoreCommand !== null && <Command text={restoreCommand} id={summary.id} />}
        <Command text={resumeCommand} id={summary.id} />
      </div>
      <CopyButton text={restoreCommand === null ? resumeCommand : `${restoreCommand} && ${resumeCommand}`} />
    </section>
  );
}
