/**
 * Figma: Message (user, assistant, streaming, error) and Background activity
 * (collapsed, expanded, diff, command output). Opening steps is visual, so it stays here.
 */
import type { JSX } from "preact";
import { memo } from "preact/compat";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ActivityStep, Message, SessionDetail } from "@nook/contract";
import { plural } from "../core/numbers";
import { ChevronDownIcon, ChevronRightIcon } from "./icons";
import { RichText } from "./richText";
import "./conversation.css";

export function summarize(steps: readonly ActivityStep[]): string {
  const files = (kind: "read" | "edit"): number => new Set(steps.flatMap((s) => (s.kind === kind ? [s.path] : []))).size;
  const reads = files("read"), edits = files("edit");
  const commands = steps.filter((s) => s.kind === "command").length;
  const tools = steps.filter((s) => s.kind === "tool").length;
  const blocked = steps.filter((s) => s.blocked !== null).length;
  return [
    reads > 0 ? `Read ${plural(reads, "file")}` : "",
    edits > 0 ? `Edited ${plural(edits, "file")}` : "",
    commands > 0 ? `Ran ${plural(commands, "command")}` : "",
    tools > 0 ? `Used ${plural(tools, "tool")}` : "",
    blocked > 0 ? `${String(blocked)} stopped` : "",
  ].filter((part) => part !== "").join(" · ");
}

const PREVIEW_LINES = 3;

function Output({ step }: { readonly step: Extract<ActivityStep, { kind: "command" }> }): JSX.Element {
  const [all, setAll] = useState(false);
  const lines = step.output.split("\n");
  const rest = lines.length - PREVIEW_LINES;
  return (
    <div class="output type-code">
      <pre>{(all ? lines : lines.slice(0, PREVIEW_LINES)).join("\n")}</pre>
      {!all && rest > 0 && (
        <button type="button" class="output__more" onClick={() => { setAll(true); }}>… {plural(rest + step.hiddenLines, "more line")}, click to show {step.hiddenLines > 0 ? "more" : "all"}</button>
      )}
      {(all || rest <= 0) && step.hiddenLines > 0 && <span class="output__cut">… {plural(step.hiddenLines, "more line")} in the transcript</span>}
    </div>
  );
}

function StepRow(props: { readonly verb: string; readonly target: string; readonly blocked: string | null; readonly open?: boolean; readonly onToggle?: () => void; readonly children?: JSX.Element | string }): JSX.Element {
  const { verb, target, blocked, open, onToggle, children } = props;
  const content = (
    <>
      <span class="step__verb type-caption">{verb}</span>
      <span class="step__target type-code">{target}</span>
      {blocked !== null && <span class="step__blocked type-caption">stopped</span>}
      {children !== undefined && <span class="step__extra type-caption">{children}</span>}
    </>
  );
  return onToggle === undefined
    ? <div class="step">{content}</div>
    : <button type="button" class="step step--button" aria-expanded={open} onClick={onToggle}>{content}</button>;
}

function Step({ step }: { readonly step: ActivityStep }): JSX.Element {
  const [open, setOpen] = useState(false);
  const toggle = (): void => { setOpen(!open); };
  const reason = step.blocked === null ? null : <p class="step__reason type-caption">{step.blocked}</p>;
  switch (step.kind) {
    case "read": return <li><StepRow verb="Read" target={step.path} blocked={step.blocked} />{reason}</li>;
    case "tool": return <li><StepRow verb="Used" target={step.detail === "" ? step.name : `${step.name}: ${step.detail}`} blocked={step.blocked} />{reason}</li>;
    case "edit": {
      const added = step.diff.filter((l) => l.kind === "add").length;
      const removed = step.diff.filter((l) => l.kind === "remove").length;
      if (step.diff.length === 0) return <li><StepRow verb="Edited" target={step.path} blocked={step.blocked} />{reason}</li>;
      return (
        <li>
          <StepRow verb="Edited" target={step.path} blocked={step.blocked} open={open} onToggle={toggle}>
            <><span class="add">+{added}</span> <span class="remove">−{removed}</span></>
          </StepRow>
          {reason}
          {open && (
            <pre class="diff type-code">
              {step.diff.map((line, i) => (
                <span key={i} class={`diff__line diff__line--${line.kind}`}>
                  {line.kind === "add" ? "+ " : line.kind === "remove" ? "- " : "  "}{line.text}
                </span>
              ))}
            </pre>
          )}
        </li>
      );
    }
    case "command": {
      const long = step.command.length > 80 || step.command.includes("\n");
      const more = step.output !== "" || long;
      const exit = step.exitCode === null ? "no result yet" : `exit ${String(step.exitCode)}`;
      return (
        <li>
          {more
            ? <StepRow verb="Ran" target={step.command} blocked={step.blocked} open={open} onToggle={toggle}>{exit}</StepRow>
            : <StepRow verb="Ran" target={step.command} blocked={step.blocked}>{exit}</StepRow>}
          {reason}
          {open && long && <pre class="step__command type-code">{step.command}</pre>}
          {open && step.output !== "" && <Output step={step} />}
        </li>
      );
    }
  }
}

export function BackgroundActivity({ steps }: { readonly steps: readonly ActivityStep[] }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <div class="activity">
      <button type="button" class="activity__summary type-interface-strong" aria-expanded={open} onClick={() => { setOpen(!open); }}>
        {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
        {summarize(steps)}
      </button>
      {open && <ul class="activity__steps">{steps.map((step, i) => <Step key={i} step={step} />)}</ul>}
    </div>
  );
}

function MessageView({ message, live }: { readonly message: Message; readonly live: boolean }): JSX.Element {
  switch (message.kind) {
    case "user": return <div class="msg-user type-reading">{message.text}</div>;
    case "assistant": return <div class={`md type-reading${live ? " md--live" : ""}`}><RichText text={message.text} /></div>;
    case "error":
      return (
        <div class="msg-error" role="note">
          <strong class="type-interface-strong">{message.title}</strong>
          {message.detail !== "" && <span class="msg-error__detail type-interface">{message.detail}</span>}
          <span class="type-interface">Resume the session in your terminal to try again.</span>
        </div>
      );
    case "activity": return <BackgroundActivity steps={message.steps} />;
  }
}

/** A session is read again when it grows: messages that did not change keep their rendering. */
const MemoMessage = memo(MessageView, (a, b) => a.live === b.live && JSON.stringify(a.message) === JSON.stringify(b.message));

/** How close to the bottom (px) still counts as "reading the newest message". */
const STICK = 48;
/** Long sessions open with their newest messages; older ones follow on demand. */
const PAGE = 100;

/**
 * Opens at the newest message and follows new ones as they arrive, unless the user
 * has scrolled up to read (#33). Remounted per session, so each one opens at its end.
 */
export function Conversation({ session }: { readonly session: SessionDetail }): JSX.Element {
  const { messages, process } = session;
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  /** Index of the first message shown; fixed from the start, so new messages never push old ones out. */
  const [first, setFirst] = useState(() => Math.max(0, messages.length - PAGE));
  /** Distance to the end before older messages were added on top. */
  const keep = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    if (keep.current !== null) { el.scrollTop = el.scrollHeight - keep.current; keep.current = null; }
    else if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, first]);

  const busy = process?.status === "busy";
  const last = messages.at(-1);
  return (
    <div
      class="conversation"
      ref={scroller}
      onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK; }}
    >
      <div class="conversation__column">
        {first > 0 && (
          <button
            type="button"
            class="earlier type-interface-strong"
            onClick={() => {
              const el = scroller.current;
              if (el !== null) keep.current = el.scrollHeight - el.scrollTop;
              atBottom.current = false;
              setFirst(Math.max(0, first - PAGE));
            }}
          >
            Show earlier messages ({first})
          </button>
        )}
        {messages.slice(first).map((message) => <MemoMessage key={message.id} message={message} live={busy && message === last && message.kind === "assistant"} />)}
        {busy && last?.kind !== "assistant" && <div class="cursor" role="status" aria-label="Claude is working" />}
      </div>
    </div>
  );
}
