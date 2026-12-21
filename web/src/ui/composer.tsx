/**
 * Figma: Composer (Empty, Typing, Dictating, Running, Running typing, Queued,
 * Archived), Composer button, Model picker.
 *
 * Front end owns: the draft text, the growing box, the dictation waveform.
 * Back end owns: whether Claude is running, the queue, archived state, the model.
 * Every button that asks for work goes through dispatch(); nothing else happens here.
 */
import type { JSX } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  APPROVAL_MODES, EFFORTS, MODELS, parseSessionId,
  type ApprovalMode, type Command, type Effort, type ModelChoice, type ModelId, type SessionDetail, type SessionId,
} from "@nook/contract";
import { useDispatch } from "../core/context";
import { ArchiveIcon, ChevronDownIcon, CloseIcon, MicIcon, PlusIcon, SendIcon, StopIcon } from "./icons";
import "./composer.css";

export type ComposerTarget = { readonly kind: "new" } | { readonly kind: "session"; readonly session: SessionDetail };

type ButtonKind = "plus" | "mic" | "send" | "stop" | "stop-dictation" | "queue";

const BUTTON: Readonly<Record<ButtonKind, { readonly label: string; readonly icon: () => JSX.Element }>> = {
  plus: { label: "More actions", icon: () => <PlusIcon /> },
  mic: { label: "Start dictation", icon: () => <MicIcon /> },
  send: { label: "Send", icon: () => <SendIcon /> },
  stop: { label: "Stop Claude", icon: () => <StopIcon /> },
  "stop-dictation": { label: "Finish dictation", icon: () => <StopIcon /> },
  queue: { label: "Queue", icon: () => <SendIcon size={16} /> },
};

/** Figma: Composer button. */
export function ComposerButton({ kind, onClick }: { readonly kind: ButtonKind; readonly onClick: () => void }): JSX.Element {
  const { label, icon } = BUTTON[kind];
  return (
    <button type="button" class={`cbtn cbtn--${kind}`} aria-label={label} title={label} onClick={onClick}>
      {icon()}
      {kind === "queue" && <span class="type-control-label">Queue</span>}
    </button>
  );
}

const MODEL_LABEL: Readonly<Record<ModelId, string>> = { "opus-5.5": "Opus 5.5", "sonnet-5.5": "Sonnet 5.5", "haiku-5.5": "Haiku 5.5" };
const EFFORT_LABEL: Readonly<Record<Effort, string>> = { low: "Low", medium: "Medium", high: "High" };
const APPROVAL_LABEL: Readonly<Record<ApprovalMode, string>> = { ask: "Ask", auto: "Auto" };

function pick<T extends string>(options: readonly T[], value: string): T | undefined {
  return options.find((option) => option === value);
}

function Select<T extends string>(props: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly T[];
  readonly names: Readonly<Record<T, string>>;
  readonly emphasis?: boolean;
  readonly onPick: (value: T) => void;
}): JSX.Element {
  return (
    <label class={`select${props.emphasis === true ? " select--emphasis" : ""}`}>
      <span class="visually-hidden">{props.label}</span>
      <select
        class="type-ui-body"
        value={props.value}
        onChange={(e) => { const v = pick(props.options, e.currentTarget.value); if (v !== undefined) props.onPick(v); }}
      >
        {props.options.map((o) => <option key={o} value={o}>{props.names[o]}</option>)}
      </select>
      <ChevronDownIcon size={12} />
    </label>
  );
}

/** Figma: Model picker. Shows the back end's current choice; changes are requests. */
export function ModelPicker({ choice }: { readonly choice: ModelChoice }): JSX.Element {
  const dispatch = useDispatch();
  const change = (next: ModelChoice): void => { void dispatch({ type: "model.change", choice: next }); };
  return (
    <div class="model-picker">
      <Select label="Model" value={choice.model} options={MODELS} names={MODEL_LABEL} emphasis onPick={(model) => { change({ ...choice, model }); }} />
      <Select label="Effort" value={choice.effort} options={EFFORTS} names={EFFORT_LABEL} onPick={(effort) => { change({ ...choice, effort }); }} />
      <Select label="Approval mode" value={choice.approval} options={APPROVAL_MODES} names={APPROVAL_LABEL} onPick={(approval) => { change({ ...choice, approval }); }} />
    </div>
  );
}

const WAVE = [2, 2, 8, 10, 12, 10, 8, 2, 2, 2, 2, 18, 6, 8, 2, 2, 2, 2] as const;

function Waveform(): JSX.Element {
  return (
    <div class="waveform" aria-label="Listening">
      {Array.from({ length: 64 }, (_, i) => (
        <span key={i} style={{ height: `${String(WAVE[i % WAVE.length] ?? 2)}px`, animationDelay: `${String((i % 9) * 90)}ms` }} />
      ))}
    </div>
  );
}

function ArchivedPanel({ session }: { readonly session: SessionDetail }): JSX.Element {
  const dispatch = useDispatch();
  return (
    <div class="archived">
      <span class="archived__icon"><ArchiveIcon /></span>
      <span class="archived__text">
        <strong class="type-ui-emphasis">This chat is archived</strong>
        <span class="type-ui-body">Restore it to keep working in it. You can read it either way.</span>
      </span>
      <button type="button" class="restore type-control-label" onClick={() => { void dispatch({ type: "session.restore", sessionId: session.summary.id }); }}>
        Restore
      </button>
    </div>
  );
}

export function Composer({ target, model, onCreate }: {
  readonly target: ComposerTarget;
  readonly model: ModelChoice;
  /** Called with the id of a chat this composer asked the back end to start. */
  readonly onCreate?: (id: SessionId) => void;
}): JSX.Element {
  const dispatch = useDispatch();
  const [draft, setDraft] = useState("");
  const [dictating, setDictating] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);

  // Visual: the box grows with the text, up to a limit.
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return;
    el.style.height = "auto";
    el.style.height = `${String(Math.min(el.scrollHeight, 200))}px`;
  }, [draft, dictating]);

  if (target.kind === "session" && target.session.summary.state === "archived") {
    return <div class="composer"><ArchivedPanel session={target.session} /></div>;
  }

  const run = target.kind === "session" ? target.session.run : { kind: "idle" as const };
  const busy = run.kind !== "idle";
  const hasText = draft.trim() !== "";

  const submit = async (command: Command): Promise<void> => {
    const result = await dispatch(command);
    if (result.ok) setDraft("");
  };
  const send = (): void => {
    if (!hasText) return;
    const text = draft.trim();
    if (target.kind === "new") {
      const sessionId = parseSessionId(crypto.randomUUID());
      onCreate?.(sessionId);
      void submit({ type: "session.create", sessionId, text });
    }
    else if (busy) void submit({ type: "message.queue", sessionId: target.session.summary.id, text });
    else void submit({ type: "message.send", sessionId: target.session.summary.id, text });
  };
  const startDictation = (): void => { setDictating(true); void dispatch({ type: "dictation.start" }); };
  const stopDictation = (andSend: boolean): void => { setDictating(false); void dispatch({ type: "dictation.stop", send: andSend }); };

  return (
    <div class="composer">
      {target.kind === "session" && run.kind === "queued" && (
        <div class="queued">
          <span class="queued__label type-compact-label">Queued</span>
          <span class="queued__text type-ui-body">{run.queued.text}</span>
          <button type="button" class="queued__now type-control-label" onClick={() => {
            void dispatch({ type: "queue.sendNow", sessionId: target.session.summary.id, queuedId: run.queued.id });
          }}>Send now</button>
          <button type="button" class="icon-button" aria-label="Remove from queue" onClick={() => {
            void dispatch({ type: "queue.drop", sessionId: target.session.summary.id, queuedId: run.queued.id });
          }}><CloseIcon size={16} /></button>
        </div>
      )}
      <div class={`box${dictating ? " box--dictating" : ""}`}>
        <ComposerButton kind="plus" onClick={() => { void dispatch({ type: "actions.open" }); }} />
        {dictating ? <Waveform /> : (
          <textarea
            ref={box}
            class="box__input type-chat-body"
            rows={1}
            placeholder={busy ? "Write your next message…" : "Message this workspace…"}
            aria-label="Message"
            value={draft}
            onInput={(e) => { setDraft(e.currentTarget.value); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
        )}
        {dictating ? (
          <>
            <ComposerButton kind="stop-dictation" onClick={() => { stopDictation(false); }} />
            <ComposerButton kind="send" onClick={() => { stopDictation(true); }} />
          </>
        ) : (
          <>
            <ComposerButton kind="mic" onClick={startDictation} />
            {busy && target.kind === "session" && (
              <ComposerButton kind="stop" onClick={() => { void dispatch({ type: "run.stop", sessionId: target.session.summary.id }); }} />
            )}
            {hasText && <ComposerButton kind={busy ? "queue" : "send"} onClick={send} />}
          </>
        )}
      </div>
      <ModelPicker choice={model} />
    </div>
  );
}
