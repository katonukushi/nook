/**
 * Figma: Conversation. A session reads like a log: the time in the margin, your prompt as the
 * heading, the reply under it, and Claude's steps as one line. Opening steps is visual, so it stays here.
 */
import { Fragment, type ComponentChildren, type JSX } from "preact";
import { memo } from "preact/compat";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ActivityStep, Message, MessageId, SessionDetail } from "@nook/contract";
import { scrollable } from "../core/scrollable";
import { useNewSince } from "../core/lastSeen";
import { plural } from "../core/numbers";
import { clock, timeOfDay } from "../core/time";
import { startOfPage, turnsOf, type Prompt } from "../core/turns";
import { ChevronDownIcon, ChevronRightIcon } from "./icons";
import { Notice } from "./notice";
import { RichText } from "./richText";
import { StateDot } from "./sidebar";
import "./conversation.css";

/** "Read 1 file, edited 1, ran 2 commands". */
export function summarize(steps: readonly ActivityStep[]): string {
  const files = (kind: "read" | "edit"): number => new Set(steps.flatMap((s) => (s.kind === kind ? [s.path] : []))).size;
  const reads = files("read"), edits = files("edit");
  const commands = steps.filter((s) => s.kind === "command").length;
  const tools = steps.filter((s) => s.kind === "tool").length;
  const sentence = [
    reads > 0 ? `read ${plural(reads, "file")}` : "",
    edits > 0 ? `edited ${reads > 0 ? String(edits) : plural(edits, "file")}` : "",
    commands > 0 ? `ran ${plural(commands, "command")}` : "",
    tools > 0 ? `used ${plural(tools, "tool")}` : "",
  ].filter((part) => part !== "").join(", ");
  return sentence.slice(0, 1).toUpperCase() + sentence.slice(1);
}

const PREVIEW_LINES = 3;

function Output({ step }: { readonly step: Extract<ActivityStep, { kind: "command" }> }): JSX.Element {
  const [all, setAll] = useState(false);
  const lines = step.output.split("\n");
  const rest = lines.length - PREVIEW_LINES;
  return (
    <div class="block type-code" {...scrollable}>
      <pre>{(all ? lines : lines.slice(0, PREVIEW_LINES)).join("\n")}</pre>
      {!all && rest > 0 && (
        <button type="button" class="output__more" onClick={() => { setAll(true); }}>Show {plural(rest, "more line")}</button>
      )}
      {(all || rest <= 0) && step.hiddenLines > 0 && <span class="output__cut">… {plural(step.hiddenLines, "more line")} in the transcript</span>}
    </div>
  );
}

function StepRow(props: { readonly verb: string; readonly target: string; readonly blocked: string | null; readonly open?: boolean; readonly onToggle?: () => void; readonly children?: string }): JSX.Element {
  const { verb, target, blocked, open, onToggle, children } = props;
  const content = (
    <>
      <span class="step__verb type-caption">{verb}</span>
      <span class="step__what">
        <span class="step__target type-code">{target}</span>
        {blocked !== null && <span class="step__reason type-caption">{blocked}</span>}
      </span>
      {blocked !== null
        ? <span class="step__result step__result--stopped type-caption">stopped</span>
        : children !== undefined && <span class="step__result type-caption">{children}</span>}
    </>
  );
  return onToggle === undefined
    ? <div class="step">{content}</div>
    : <button type="button" class="step step--button" aria-expanded={open} onClick={onToggle}>{content}</button>;
}

function Step({ step }: { readonly step: ActivityStep }): JSX.Element {
  const [open, setOpen] = useState(false);
  const toggle = (): void => { setOpen(!open); };
  switch (step.kind) {
    case "read": return <li><StepRow verb="Read" target={step.path} blocked={step.blocked} /></li>;
    case "tool": return <li><StepRow verb="Used" target={step.detail === "" ? step.name : `${step.name}: ${step.detail}`} blocked={step.blocked} /></li>;
    case "edit": {
      const added = step.diff.filter((l) => l.kind === "add").length;
      const removed = step.diff.filter((l) => l.kind === "remove").length;
      if (step.diff.length === 0) return <li><StepRow verb="Edited" target={step.path} blocked={step.blocked} /></li>;
      return (
        <li>
          <StepRow verb="Edited" target={step.path} blocked={step.blocked} open={open} onToggle={toggle}>
            {`+${String(added)} −${String(removed)}`}
          </StepRow>
          {open && (
            <pre class="block block--diff type-code" {...scrollable}>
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
          {open && long && <pre class="block type-code" {...scrollable}>{step.command}</pre>}
          {open && step.output !== "" && <Output step={step} />}
        </li>
      );
    }
  }
}

function Activity({ steps }: { readonly steps: readonly ActivityStep[] }): JSX.Element {
  const [open, setOpen] = useState(false);
  const stopped = steps.filter((s) => s.blocked !== null).length;
  return (
    <div class="activity">
      <button type="button" class="activity__summary type-interface" aria-expanded={open} onClick={() => { setOpen(!open); }}>
        <span class="activity__chevron">{open ? <ChevronDownIcon /> : <ChevronRightIcon />}</span>
        <span>{summarize(steps)}</span>
        {stopped > 0 && <span class="activity__stopped">{stopped} stopped</span>}
      </button>
      {open && <ul class="activity__steps">{steps.map((step, i) => <Step key={i} step={step} />)}</ul>}
    </div>
  );
}

/**
 * Shows "Show all" only where a prompt is cut. Not a state: the button has to be there (or not) before the
 * conversation scrolls to its end. Reads everything before it writes, or hundreds of prompts would each need a layout.
 */
function measurePrompts(prompts: Iterable<Element>): void {
  const found = [...prompts].map((prompt) => {
    const text = prompt.querySelector(".prompt__text");
    const needed = prompt.classList.contains("prompt--all") || (text !== null && text.scrollHeight > text.clientHeight + 1);
    return { more: prompt.querySelector<HTMLElement>(".prompt__more"), needed };
  });
  for (const { more, needed } of found) if (more !== null) more.hidden = !needed;
}

/** Longer prompts are cut to six lines, so the heading that stays on top never fills the window. */
function PromptView({ prompt, now }: { readonly prompt: Prompt; readonly now: number }): JSX.Element {
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /** At first the conversation measures all prompts together. */
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (shown.current && box.current !== null) measurePrompts([box.current]);
    shown.current = true;
  }, [all]);
  return (
    <div ref={box} class={`prompt${all ? " prompt--all" : ""}`}>
      {prompt.at !== null && <time class="prompt__time type-caption" dateTime={prompt.at} title={clock(prompt.at, now)}>{timeOfDay(prompt.at)}</time>}
      <h2 class="prompt__text type-reading-strong">{prompt.text}</h2>
      <button type="button" class="prompt__more type-interface" onClick={() => { setAll(!all); }}>{all ? "Show less" : "Show all"}</button>
    </div>
  );
}

function Rest({ message }: { readonly message: Exclude<Message, Prompt> }): JSX.Element {
  switch (message.kind) {
    case "assistant": return <div class="reply md type-reading"><RichText text={message.text} /></div>;
    case "activity": return <Activity steps={message.steps} />;
    case "error":
      return (
        <div class="problem">
          <Notice kind="problem" title={message.title}>
            {message.detail !== "" && <span class="problem__detail type-interface">{message.detail}</span>}
            <span class="type-interface">Resume the session in your terminal to try again.</span>
          </Notice>
        </div>
      );
  }
}

/** A session is read again when it grows: messages that did not change keep their rendering. */
const MemoRest = memo(Rest, (a, b) => JSON.stringify(a.message) === JSON.stringify(b.message));

/** Figma: New since you last looked. */
function NewSince(): JSX.Element {
  return <p class="new-since type-caption">New since you last looked</p>;
}

/**
 * The browser scrolls to what gets the focus, but does not know that the prompt covers the top and the dock the bottom.
 * Counts with the prompt at the very top: the end of its turn can push it up, but it slides down again when this scrolls.
 */
function uncover(scroller: HTMLElement, focused: EventTarget | null): void {
  if (!(focused instanceof HTMLElement) || !focused.matches(":focus-visible")) return;
  const turn = focused.closest(".turn");
  const prompt = turn?.querySelector(".prompt");
  if (turn === null) return;
  const at = focused.getBoundingClientRect();
  const above = prompt === null || prompt === undefined || prompt.contains(focused) ? 0
    : scroller.getBoundingClientRect().top + prompt.getBoundingClientRect().height - at.top;
  const below = at.bottom - (scroller.querySelector(".dock")?.getBoundingClientRect().top ?? at.bottom);
  if (above > 0) scroller.scrollTop -= above + FOCUS_GAP;
  else if (below > 0) scroller.scrollTop += below + FOCUS_GAP;
}

const sizeOf = (el: HTMLElement): string => `${String(el.clientWidth)}x${String(el.clientHeight)}`;

/** Room for the focus ring. */
const FOCUS_GAP = 8;
/** How close to the bottom (px) still counts as "reading the newest message". */
const STICK = 48;
/** Space left above a prompt after a jump. */
const TURN_GAP = 16;
/** Long sessions open with their newest messages; older ones follow on demand. */
const PAGE = 100;

/** A new object for every jump, so the same prompt can be chosen twice. */
export interface Jump { readonly id: MessageId }

export interface ConversationProps {
  readonly session: SessionDetail;
  readonly now: number;
  /** The prompt chosen in the details panel. */
  readonly jump?: Jump | null;
  /** Says which prompt is on screen: the one that stays on top, or the last one at the end. */
  readonly onCurrent?: (id: MessageId | null) => void;
  /** The dock. */
  readonly children?: ComponentChildren;
}

/**
 * Opens at the newest message and follows new ones as they arrive, unless the user
 * has scrolled up to read (#33). Remounted per session, so each one opens at its end.
 */
export function Conversation({ session, now, jump = null, onCurrent, children }: ConversationProps): JSX.Element {
  const { messages, process, summary } = session;
  const newSince = useNewSince(summary.id, messages);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  /** The size the text was last laid out for, as far as the observer below knows. */
  const size = useRef<string | null>(null);
  /** Index of the first message shown, early enough for everything that is new; fixed from the start, so new messages never push old ones out. */
  const [first, setFirst] = useState(() => {
    const page = startOfPage(messages, messages.length, PAGE);
    const unseen = messages.findIndex((m) => m.id === newSince);
    return unseen === -1 ? page : Math.min(page, startOfPage(messages, unseen + PAGE, PAGE));
  });
  /** Distance to the end before older messages were added on top. */
  const keep = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    measurePrompts(el.querySelectorAll(".prompt"));
    if (keep.current !== null) { el.scrollTop = el.scrollHeight - keep.current; keep.current = null; }
    else if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, first]);

  useEffect(() => {
    const el = scroller.current;
    if (el === null) return undefined;
    const stick = (): void => { if (atBottom.current) el.scrollTop = el.scrollHeight; };
    let frame = 0;
    // The window, or the details panel next to it: the text gets longer or shorter, and whoever was at the end stays there.
    const observer = new ResizeObserver(() => {
      size.current = sizeOf(el);
      stick();
      cancelAnimationFrame(frame);
      // Not at once: a button that comes or goes can change the width again, which the browser reports as a loop.
      frame = requestAnimationFrame(() => {
        measurePrompts(el.querySelectorAll(".prompt"));
        stick();
        // `onScroll` ignored what the new size did to the position.
        atBottom.current = isAtBottom(el);
        if (!jumped.current) onCurrent?.(current());
      });
    });
    observer.observe(el);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [onCurrent]);

  const prompts = useRef(new Map<MessageId, HTMLElement>());
  const isAtBottom = (el: HTMLElement): boolean => el.scrollHeight - el.scrollTop - el.clientHeight < STICK;
  const current = (): MessageId | null => {
    const top = scroller.current?.getBoundingClientRect().top ?? 0;
    const shown = [...prompts.current].filter(([, el]) => atBottom.current || el.getBoundingClientRect().top <= top + STICK);
    return shown.at(-1)?.[0] ?? null;
  };
  /** Set while the scroll event of a jump is on its way: near the end, the chosen prompt cannot reach the top. */
  const jumped = useRef(false);
  useLayoutEffect(() => { if (!jumped.current) onCurrent?.(current()); }, [messages, first, onCurrent]);

  /** The jump that was made, so older messages are only added once for it. */
  const [made, setMade] = useState<Jump | null>(null);
  if (jump !== made) {
    setMade(jump);
    const index = messages.findIndex((m) => m.id === jump?.id);
    if (index !== -1 && index < first) setFirst(index);
  }
  useLayoutEffect(() => {
    const el = scroller.current;
    const turn = made === null ? undefined : prompts.current.get(made.id);
    if (el === null || made === null || turn === undefined) return;
    const before = el.scrollTop;
    el.scrollTop += turn.getBoundingClientRect().top - el.getBoundingClientRect().top - TURN_GAP;
    atBottom.current = isAtBottom(el);
    jumped.current = el.scrollTop !== before;
    onCurrent?.(made.id);
  }, [made, onCurrent]);

  const busy = process?.status === "busy";
  return (
    <div
      class="conversation"
      ref={scroller}
      onFocusCapture={(e) => { const [el, target] = [e.currentTarget, e.target]; requestAnimationFrame(() => { uncover(el, target); }); }}
      onScroll={(e) => {
        // Not the user: the window changed its size and moved the text. The observer comes next and needs to know where it was.
        if (size.current !== null && size.current !== sizeOf(e.currentTarget)) return;
        atBottom.current = isAtBottom(e.currentTarget);
        if (jumped.current) jumped.current = false;
        else onCurrent?.(current());
      }}
    >
      <div class="conversation__column">
        {first > 0 && (
          <button
            type="button"
            class="earlier type-interface"
            onClick={() => {
              const el = scroller.current;
              if (el !== null) keep.current = el.scrollHeight - el.scrollTop;
              atBottom.current = false;
              setFirst(startOfPage(messages, first, PAGE));
            }}
          >
            Show earlier messages ({first})
          </button>
        )}
        {turnsOf(messages.slice(first)).map(({ key, prompt, rest }) => (
          <section
            key={key}
            class="turn"
            ref={(el) => {
              if (prompt === null) return;
              if (el === null) prompts.current.delete(prompt.id); else prompts.current.set(prompt.id, el);
            }}
          >
            {key === newSince && prompt !== null && <NewSince />}
            {prompt !== null && <PromptView prompt={prompt} now={now} />}
            {rest.map((message) => (
              <Fragment key={message.id}>
                {message.id === newSince && <NewSince />}
                <MemoRest message={message} />
              </Fragment>
            ))}
          </section>
        ))}
        {busy && <p class="now type-interface" role="status"><StateDot marker="running" />{summary.doing ?? "Working"}</p>}
      </div>
      {children}
    </div>
  );
}
