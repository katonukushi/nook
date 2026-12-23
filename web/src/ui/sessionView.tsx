/** One session: toolbar, conversation, dock, and the details panel next to them. Remounted per session. */
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { MessageId, SessionDetail, Workspace } from "@nook/contract";
import { pageIsCovered } from "../core/covered";
import { factsOf } from "../core/sessionFacts";
import { Conversation, type Jump } from "./conversation";
import { Details } from "./details";
import { Dock } from "./dock";
import { DetailsIcon } from "./icons";
import { IconButton, Toolbar } from "./toolbar";

export interface SessionViewProps {
  readonly session: SessionDetail;
  readonly workspace: Workspace;
  readonly now: number;
  readonly resumeFlags: string;
  readonly detailsOpen: boolean;
  readonly onDetails: (open: boolean) => void;
}

export function SessionView({ session, workspace, now, resumeFlags, detailsOpen, onDetails }: SessionViewProps): JSX.Element {
  const [current, setCurrent] = useState<MessageId | null>(null);
  const [jump, setJump] = useState<Jump | null>(null);
  const { title, folder } = session.summary;

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || pageIsCovered()) return;
      if (e.key.toLowerCase() === "i" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) { e.preventDefault(); onDetails(!detailsOpen); }
      // Esc in a field belongs to the field.
      if (e.key === "Escape" && detailsOpen && !(e.target instanceof HTMLInputElement)) onDetails(false);
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); };
  }, [detailsOpen, onDetails]);

  return (
    <div class="session">
      <div class="session__page">
        <Toolbar title={title} facts={factsOf(session, now)}>
          <IconButton label="Session details" keys="⌘I" open={detailsOpen} onClick={() => { onDetails(!detailsOpen); }}><DetailsIcon /></IconButton>
        </Toolbar>
        <Conversation session={session} now={now} jump={jump} onCurrent={setCurrent}>
          <Dock session={session} resumeFlags={resumeFlags} now={now} />
        </Conversation>
      </div>
      {detailsOpen && (
        <Details
          session={session} startedIn={folder === null ? workspace.path : `${workspace.path}/${folder}`} now={now} current={current}
          onPrompt={(id) => { setJump({ id }); }}
        />
      )}
    </div>
  );
}
