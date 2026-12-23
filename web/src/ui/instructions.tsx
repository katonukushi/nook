/** Figma: Context, Instructions. The Markdown files Claude reads here, in load order, and the open file. */
import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { InstructionFile, InstructionsCheck, SessionId, WorkspaceContext } from "@nook/contract";
import { plural } from "../core/numbers";
import { relativeTime, timeAgo } from "../core/time";
import type { ContextProps } from "./contextView";
import { Notice } from "./notice";
import { Snippet } from "./snippet";
import "./instructions.css";

const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const isMemory = (file: InstructionFile): boolean => file.scope === "memory" || file.scope === "memory-index";

function sideOf(file: InstructionFile, now: number): string {
  if (file.scope === "memory") return file.changedAt === null ? "" : relativeTime(file.changedAt, now);
  return file.scope === "memory-index" ? `${String(file.lines)} of 200 lines` : plural(file.lines, "line");
}

function FileRow(props: { readonly file: InstructionFile; readonly number: number | null; readonly open: boolean; readonly now: number; readonly onOpen: () => void }): JSX.Element {
  const { file, number, open, now, onOpen } = props;
  const type = file.memoryType ?? "Memory";
  return (
    <button type="button" class={`file${file.status === "skipped" ? " file--skipped" : ""}${open ? " file--open" : ""}`} aria-current={open ? "true" : undefined} title={file.path} onClick={onOpen}>
      <span class="file__number type-caption">{number}</span>
      <span class="file__text">
        <span class="file__path type-code">{isMemory(file) ? fileName(file.path) : file.path}</span>
        <span class="file__note type-caption">{file.scope === "memory" ? `${type.slice(0, 1).toUpperCase()}${type.slice(1)}` : file.note}</span>
      </span>
      <span class="file__side type-caption">{sideOf(file, now)}</span>
    </button>
  );
}

function NotRead({ file, context }: { readonly file: InstructionFile; readonly context: WorkspaceContext }): JSX.Element {
  const folder = file.path.slice(0, file.path.lastIndexOf("/") + 1);
  const beside = context.files.find((f) => f.scope !== "import" && f.status !== "skipped" && (f.path === `${folder}CLAUDE.md` || f.path === `${folder}CLAUDE.local.md`));
  const agents = file.scope === "agents";
  const byDefault = context.projectInstructions === "claude-md-or-agents-md";
  return (
    <>
      <Notice kind="problem" title="Claude does not read this file here">
        <span class="type-interface">
          {agents && byDefault
            ? "Claude Code reads AGENTS.md only when there is no CLAUDE.md or CLAUDE.local.md in this folder or above it. One of these fixes it:"
            : `${file.note}.${agents ? " This fixes it:" : ""}`}
        </span>
      </Notice>
      {agents && (
        <div class="notices">
          <Snippet label={beside === undefined ? `Create ${folder}CLAUDE.md with this line` : `Add this line to ${beside.path}`} text="@AGENTS.md" />
          {byDefault && <Snippet label="Or in a claude session: /config, then Project instructions" text="claude-md-and-agents-md" />}
        </div>
      )}
    </>
  );
}

/** Marks the lines (or parts) inside HTML comments: Claude Code removes them. */
export function splitComments(content: string): readonly (readonly { readonly text: string; readonly hidden: boolean }[])[] {
  let inside = false;
  return content.replace(/\n$/, "").split("\n").map((line) => {
    const parts: { text: string; hidden: boolean }[] = [];
    let rest = line;
    while (rest !== "") {
      const at = rest.indexOf(inside ? "-->" : "<!--");
      const end = at === -1 ? rest.length : inside ? at + 3 : at;
      if (end > 0) parts.push({ text: rest.slice(0, end), hidden: inside });
      rest = rest.slice(end);
      if (at !== -1) inside = !inside;
    }
    return parts;
  });
}

function OpenFile({ file, context, now, onSession }: { readonly file: InstructionFile } & ContextProps): JSX.Element {
  const lines = splitComments(file.content);
  const more = file.lines - lines.length;
  return (
    <>
      <div>
        <h2 class="open-file__path type-title">{isMemory(file) ? fileName(file.path) : file.path}</h2>
        <p class="open-file__note type-interface">
          {plural(file.lines, "line")}
          {file.changedAt !== null && ` · changed ${timeAgo(file.changedAt, now)}`}
          {file.changedBy !== null && <ChangedBy session={file.changedBy} onSession={onSession} />}
          {file.status !== "skipped" && ` · loaded in ${String(file.loadedIn)} of ${plural(context.sessions, "session")}`}
        </p>
      </div>
      {file.status === "skipped" && <NotRead file={file} context={context} />}
      {file.content === "" ? <p class="open-file__note type-interface">This file is empty.</p> : (
        <div class="source type-code">
          {lines.map((parts, i) => (
            <div key={i} class="source__line">
              <span class="source__number">{i + 1}</span>
              <span class="source__text">{parts.map((part, j) => <span key={j} class={part.hidden ? "source__hidden" : undefined}>{part.text}</span>)}</span>
              {parts.length > 0 && parts.every((p) => p.hidden) && <span class="source__stripped type-caption">stripped before Claude sees it</span>}
            </div>
          ))}
        </div>
      )}
      {more > 0 && <p class="open-file__note type-caption">… {plural(more, "more line")}</p>}
    </>
  );
}

function ChangedBy({ session, onSession }: { readonly session: { readonly id: SessionId; readonly title: string }; readonly onSession: (id: SessionId) => void }): JSX.Element {
  return <> by Claude in <button type="button" class="link" onClick={() => { onSession(session.id); }}>{session.title}</button></>;
}

/** Says whether the list was right in the newest session, from what Claude Code recorded. */
function Check({ check, now, onSession }: { readonly check: InstructionsCheck | null; readonly now: number; readonly onSession: (id: SessionId) => void }): JSX.Element {
  if (check === null) return <p class="check type-caption">Not checked yet: no session started in this folder has recorded what it loaded.</p>;
  const right = check.notLoaded.length === 0 && check.unexpected.length === 0;
  const session = <button type="button" class="link" onClick={() => { onSession(check.session.id); }}>{check.session.title}</button>;
  return (
    <div class={`check type-caption${right ? "" : " check--wrong"}`}>
      <p>{right ? "Checked: " : "Differs: "}{right ? "the files read at the start are what Claude Code loaded in " : "Claude Code loaded something else in "}{session} ({timeAgo(check.at, now)}).</p>
      {check.notLoaded.length > 0 && <p>Expected, not loaded: {check.notLoaded.join(", ")}</p>}
      {check.unexpected.length > 0 && <p>Loaded, not expected: {check.unexpected.join(", ")}</p>}
      {check.changedSince.length > 0 && <p>Added or deleted since then: {check.changedSince.join(", ")}</p>}
    </div>
  );
}

export function Instructions(props: ContextProps): JSX.Element {
  const { context, now, onSession } = props;
  const [path, setPath] = useState<string | null>(null);
  /** Counts the choices, so the same file can be gone to twice. */
  const [picked, setPicked] = useState(0);
  const pane = useRef<HTMLDivElement>(null);
  // In a wide window the file is next to the list, and this moves nothing.
  useEffect(() => { if (picked > 0) pane.current?.scrollIntoView({ block: "start" }); }, [picked]);
  const has = (...statuses: readonly InstructionFile["status"][]): readonly InstructionFile[] => context.files.filter((f) => f.scope !== "memory" && statuses.includes(f.status));
  const start = has("start"), skipped = has("skipped");
  const groups = [
    { title: "Read at every start, in this order", files: start },
    { title: "Not read", files: skipped },
    { title: "Read later, when Claude works there", files: has("later") },
    { title: "Memories, opened when needed", files: context.files.filter((f) => f.scope === "memory") },
  ];
  // A file that is not read is the first thing to look at, then the most specific one.
  const shown = groups.flatMap((g) => g.files);
  const open = shown.find((f) => f.path === path)
    ?? skipped.find((f) => f.path === "AGENTS.md")
    ?? start.filter((f) => !isMemory(f)).at(-1) ?? shown[0];

  return (
    <div class="instructions">
      <div class="files">
        {groups.filter((g) => g.files.length > 0).map(({ title, files }) => (
          <section key={title}>
            <h2 class="files__label type-caption">{title}</h2>
            {files.map((file, i) => (
              <FileRow key={`${file.scope} ${file.path}`} file={file} number={files === start ? i + 1 : null} open={file === open} now={now} onOpen={() => { setPath(file.path); setPicked(picked + 1); }} />
            ))}
          </section>
        ))}
        {shown.length === 0 && <p class="files__label type-caption">No instructions here: Claude starts with its own only.</p>}
        <div class="files__foot type-caption">
          <Check check={context.check} now={now} onSession={onSession} />
          <p>Project instructions: {context.projectInstructions}{context.projectInstructions === "claude-md-or-agents-md" && " (Claude Code's default)"}. Change it with /config.</p>
        </div>
      </div>
      {open !== undefined && <div class="open-file" ref={pane}><OpenFile key={open.path} file={open} {...props} /></div>}
    </div>
  );
}
