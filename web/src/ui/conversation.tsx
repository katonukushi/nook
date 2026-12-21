/**
 * Figma: Status tag, Copy resume command, Message (user, assistant, streaming,
 * error), Background activity (collapsed, expanded, diff). Opening the activity
 * and copying the command are visual concerns, so they stay in the front end.
 */
import type { JSX } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ActivityStep, Message, MessageId, SessionId, SessionState, Workspace } from "@nook/contract";
import { useDispatch } from "../core/context";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon } from "./icons";
import { RichText } from "./richText";
import { StatusMarker } from "./sidebar";
import "./conversation.css";

const TAG_LABEL: Readonly<Record<SessionState, string>> = {
  active: "running",
  inactive: "inactive",
  archived: "archived",
  error: "failed",
};

export function StatusTag({ state }: { readonly state: SessionState }): JSX.Element {
  return (
    <span class={`tag tag--${state} type-metadata`}>
      <StatusMarker state={state} />
      {TAG_LABEL[state]}
    </span>
  );
}

export function CopyResumeButton({ command }: { readonly command: string }): JSX.Element {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => { setCopied(false); }, 2000);
    return () => { clearTimeout(timer); };
  }, [copied]);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button type="button" class={`copy type-metadata${copied ? " copy--done" : ""}`} title={command} onClick={() => { void copy(); }}>
      {copied ? <><CheckIcon size={14} /> Copied</> : "Copy resume command"}
    </button>
  );
}

export function Header(props: { readonly title: string; readonly state?: SessionState; readonly resumeCommand?: string }): JSX.Element {
  return (
    <header class="header">
      <h1 class="header__title">{props.title}</h1>
      {props.state !== undefined && <StatusTag state={props.state} />}
      {props.resumeCommand !== undefined && <CopyResumeButton command={props.resumeCommand} />}
    </header>
  );
}

function summarize(steps: readonly ActivityStep[]): string {
  const count = (kind: ActivityStep["kind"]): number => steps.filter((s) => s.kind === kind).length;
  const files = (n: number): string => `${String(n)} file${n === 1 ? "" : "s"}`;
  const parts: string[] = [];
  const reads = count("read"), edits = count("edit"), commands = count("command");
  if (reads) parts.push(`Read ${files(reads)}`);
  if (edits) parts.push(`Edited ${files(edits)}`);
  if (commands) parts.push(`Ran ${String(commands)} command${commands === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

function diffCounts(step: ActivityStep): readonly [number, number] {
  if (step.kind !== "edit") return [0, 0];
  return [step.diff.filter((l) => l.kind === "add").length, step.diff.filter((l) => l.kind === "remove").length];
}

export function BackgroundActivity({ steps }: { readonly steps: readonly ActivityStep[] }): JSX.Element {
  const [open, setOpen] = useState(false);
  const [diffAt, setDiffAt] = useState<number | null>(null);
  return (
    <div class="activity">
      <button type="button" class="activity__summary type-ui-body" aria-expanded={open} onClick={() => { setOpen(!open); setDiffAt(null); }}>
        {open ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
        {summarize(steps)}
      </button>
      {open && (
        <ul class="activity__steps">
          {steps.map((step, i) => {
            const [added, removed] = diffCounts(step);
            const label = step.kind === "read" ? "Read" : step.kind === "edit" ? "Edited" : "Ran";
            const target = step.kind === "command" ? step.command : step.path;
            const diffOpen = diffAt === i;
            return (
              <li key={i}>
                <button
                  type="button"
                  class="step"
                  disabled={step.kind !== "edit"}
                  aria-expanded={step.kind === "edit" ? diffOpen : undefined}
                  onClick={() => { setDiffAt(diffOpen ? null : i); }}
                >
                  {step.kind === "edit" && (diffOpen ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />)}
                  <span class="step__verb type-compact-label">{label}</span>
                  <span class="step__path type-code">{target}</span>
                  {step.kind === "edit" && <span class="step__counts type-compact-label"><span class="add">+{added}</span> <span class="remove">−{removed}</span></span>}
                </button>
                {step.kind === "edit" && diffOpen && (
                  <pre class="diff type-code">
                    {step.diff.map((line, j) => (
                      <span key={j} class={`diff__line diff__line--${line.kind}`}>
                        {line.kind === "add" ? "+ " : line.kind === "remove" ? "- " : "  "}{line.text}
                      </span>
                    ))}
                  </pre>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A tool Claude Code waits to use (#9). Not in the Figma v1 spec yet: built from the tokens, design in #35. */
export function ApprovalCard(props: { readonly sessionId: SessionId; readonly id: MessageId; readonly title: string; readonly detail: string }): JSX.Element {
  const dispatch = useDispatch();
  const [sent, setSent] = useState(false);
  const answer = async (allow: boolean): Promise<void> => {
    setSent(true);
    const result = await dispatch({ type: "approval.answer", sessionId: props.sessionId, approvalId: props.id, allow });
    if (!result.ok) setSent(false);
  };
  return (
    <div class="approval" role="group" aria-label="Claude asks for approval">
      <span class="approval__text">
        <strong class="type-ui-emphasis">{props.title}</strong>
        <span class="approval__detail type-code">{props.detail}</span>
      </span>
      <span class="approval__actions">
        <button type="button" class="approval__deny type-control-label" disabled={sent} onClick={() => { void answer(false); }}>Deny</button>
        <button type="button" class="approval__allow type-control-label" disabled={sent} onClick={() => { void answer(true); }}>Allow</button>
      </span>
    </div>
  );
}

export function MessageView({ message, sessionId }: { readonly message: Message; readonly sessionId: SessionId }): JSX.Element {
  switch (message.kind) {
    case "user":
      return <div class="msg-user type-chat-body">{message.text}</div>;
    case "assistant":
      return (
        <div class={`msg-assistant type-chat-body${message.streaming ? " msg-assistant--streaming" : ""}`}>
          <RichText text={message.text} />
        </div>
      );
    case "error":
      return (
        <div class="msg-error" role="alert">
          <strong class="type-ui-emphasis">{message.title}</strong>
          <span class="type-ui-body">{message.detail}</span>
        </div>
      );
    case "activity":
      return <BackgroundActivity steps={message.steps} />;
    case "approval":
      return <ApprovalCard sessionId={sessionId} id={message.id} title={message.title} detail={message.detail} />;
  }
}

/** How close to the bottom (px) still counts as "reading the newest message". */
const STICK = 48;

/**
 * Opens at the newest message and follows new ones as they stream in, unless the user
 * has scrolled up to read (#33). Remounted per session, so each chat opens at its end.
 */
export function Conversation({ messages, sessionId }: { readonly messages: readonly Message[]; readonly sessionId: SessionId }): JSX.Element {
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el !== null && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  return (
    <div
      class="conversation"
      ref={scroller}
      onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK; }}
    >
      <div class="conversation__column">
        {messages.map((message) => <MessageView key={message.id} message={message} sessionId={sessionId} />)}
      </div>
    </div>
  );
}

export function EmptyState({ workspace }: { readonly workspace: Workspace }): JSX.Element {
  return (
    <div class="conversation conversation--empty">
      <div class="empty">
        <h2 class="empty__title">{workspace.name}</h2>
        <p class="type-chat-body">Only this workspace's sessions, memory and agents.</p>
      </div>
    </div>
  );
}
