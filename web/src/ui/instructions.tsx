/** Figma exploration X1: the Markdown files Claude reads here, in load order, and the open file. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { InstructionFile, InstructionsCheck, SessionId, WorkspaceContext } from "@nook/contract";
import { plural } from "../core/numbers";
import { relativeTime, timeAgo } from "../core/time";
import { CopyButton } from "./copyButton";
import type { ContextProps } from "./contextView";

const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const isMemory = (file: InstructionFile): boolean => file.scope === "memory" || file.scope === "memory-index";

function FileRow(props: { readonly file: InstructionFile; readonly number: number | null; readonly open: boolean; readonly now: number; readonly onOpen: () => void }): JSX.Element {
  const { file, number, open, now, onOpen } = props;
  const note = file.scope === "memory" ? null : file.note;
  return (
    <button type="button" class={`file file--${file.status}${open ? " file--open" : ""}`} aria-current={open ? "true" : undefined} title={file.path} onClick={onOpen}>
      <span class="file__number type-caption">{number}</span>
      <span class="file__text">
        <span class="file__path type-code">{isMemory(file) ? fileName(file.path) : file.path}</span>
        {note !== null && <span class="file__note type-caption">{note}</span>}
      </span>
      {file.memoryType !== null && <span class="file__type type-caption">{file.memoryType}</span>}
      <span class="file__side type-caption">
        {file.status === "missing" ? "none"
          : file.status === "skipped" ? "not read"
          : file.scope === "memory" ? (file.changedAt === null ? "" : relativeTime(file.changedAt, now))
          : file.scope === "memory-index" ? `${String(file.lines)} / 200 lines` : plural(file.lines, "line")}
      </span>
    </button>
  );
}

function Fix({ label, text }: { readonly label: string; readonly text: string }): JSX.Element {
  return (
    <div class="not-read__fix">
      <span class="not-read__what"><span class="type-caption">{label}</span><code class="type-code">{text}</code></span>
      <CopyButton text={text} />
    </div>
  );
}

function NotRead({ file, context, workspace }: { readonly file: InstructionFile; readonly context: WorkspaceContext; readonly workspace: string }): JSX.Element {
  const slash = file.path.lastIndexOf("/") + 1;
  const folder = file.path.slice(0, slash);
  const beside = context.files.find((f) => f.scope !== "import" && f.status !== "skipped" && (f.path === `${folder}CLAUDE.md` || f.path === `${folder}CLAUDE.local.md`));
  const byDefault = context.projectInstructions === "claude-md-or-agents-md";
  return (
    <div class="not-read">
      <strong class="type-interface-strong">Claude doesn't read this file in {workspace}</strong>
      <p class="type-interface">
        {byDefault
          ? "With the default setting, Claude Code reads AGENTS.md only when there is no CLAUDE.md or CLAUDE.local.md in this folder or above it. What is written below is not in Claude's context. Either change is yours to make:"
          : `${file.note}. What is written below is not in Claude's context.`}
      </p>
      {file.scope === "agents" && <Fix label={beside === undefined ? `Create ${folder}CLAUDE.md with this line` : `Add this line to ${beside.path}`} text="@AGENTS.md" />}
      {file.scope === "agents" && byDefault && <Fix label="Or in a claude session: /config → Project instructions" text="claude-md-and-agents-md" />}
    </div>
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

function OpenFile({ file, context, workspace, now, onSession }: { readonly file: InstructionFile } & ContextProps): JSX.Element {
  if (file.status === "missing") {
    return <div class="open-file"><code class="type-code">{file.path}</code><p class="quiet type-interface">This file does not exist. Your organisation could use it to give every project the same instructions.</p></div>;
  }
  const lines = splitComments(file.content);
  const more = file.lines - lines.length;
  return (
    <div class="open-file">
      <div>
        <code class="type-code open-file__path">{file.path}</code>
        <p class="quiet type-caption">
          {plural(file.lines, "line")}
          {file.changedAt !== null && ` · last changed ${timeAgo(file.changedAt, now)}`}
          {file.changedBy !== null && <ChangedBy session={file.changedBy} onSession={onSession} />}
          {` · loaded in ${String(file.loadedIn)} of ${plural(context.sessions, "session")}`}
        </p>
      </div>
      {file.status === "skipped" && <NotRead file={file} context={context} workspace={workspace.name} />}
      {file.content === "" ? <p class="quiet type-interface">This file is empty.</p> : (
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
      {more > 0 && <p class="quiet type-caption">… {plural(more, "more line")}</p>}
    </div>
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
      <p>{right ? <span class="good">✓ Checked: </span> : "Differs: "}{right ? "the files read at the start are what Claude Code loaded in " : "Claude Code loaded something else in "}{session} ({timeAgo(check.at, now)}).</p>
      {check.notLoaded.length > 0 && <p>Expected, not loaded: {check.notLoaded.join(", ")}</p>}
      {check.unexpected.length > 0 && <p>Loaded, not expected: {check.unexpected.join(", ")}</p>}
      {check.changedSince.length > 0 && <p>Added or deleted since then: {check.changedSince.join(", ")}</p>}
    </div>
  );
}

export function Instructions(props: ContextProps): JSX.Element {
  const { context, now, onSession } = props;
  const [path, setPath] = useState<string | null>(null);
  const start = context.files.filter((f) => f.status === "start" || f.status === "missing" || (f.status === "skipped" && !f.path.slice(0, -"AGENTS.md".length).includes("/")) || (f.status === "skipped" && /^[~/]/.test(f.path)));
  const later = context.files.filter((f) => !start.includes(f) && f.scope !== "memory");
  const memories = context.files.filter((f) => f.scope === "memory");
  // A file that is not read is the first thing to look at, then the most specific one.
  const open = context.files.find((f) => f.path === path)
    ?? start.find((f) => f.status === "skipped" && f.path === "AGENTS.md")
    ?? start.filter((f) => f.status === "start" && !isMemory(f)).at(-1) ?? context.files[0];

  let order = 0;
  const row = (file: InstructionFile, numbered: boolean): JSX.Element => {
    const number = numbered && file.status === "start" ? (order += 1) : null;
    return <FileRow key={`${file.scope} ${file.path}`} file={file} number={number} open={file === open} now={now} onOpen={() => { setPath(file.path); }} />;
  };
  return (
    <div class="instructions">
      <div class="files">
        <h2 class="files__head type-interface-strong">AT EVERY SESSION START</h2>
        {start.map((f) => row(f, true))}
        {later.length > 0 && <h2 class="files__head type-interface-strong">WHEN CLAUDE WORKS IN A SUBFOLDER<span class="files__hint type-caption">Loaded once Claude reads or edits a file there.</span></h2>}
        {later.map((f) => row(f, false))}
        {memories.length > 0 && <h2 class="files__head type-interface-strong">MEMORIES CLAUDE OPENS WHEN IT NEEDS THEM</h2>}
        {memories.map((f) => row(f, false))}
        <div class="files__foot">
          <Check check={context.check} now={now} onSession={onSession} />
          <p class="type-caption">Project instructions: <code>{context.projectInstructions}</code>{context.projectInstructions === "claude-md-or-agents-md" && " (Claude Code's default)"}. Change it with /config.</p>
        </div>
      </div>
      {open !== undefined && <OpenFile key={open.path} file={open} {...props} />}
    </div>
  );
}
