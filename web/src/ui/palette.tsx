/**
 * Figma: Palette (⌘K). One field for everything: sessions, words inside conversations, places, commands.
 * A new feature adds a row here before it adds a button anywhere.
 */
import type { JSX } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { NookApi, SearchHit, SessionId, SessionSummary } from "@nook/contract";
import { plural } from "../core/numbers";
import type { Preferences } from "../core/preference";
import { useSearch } from "../core/search";
import { arrange } from "../core/sessionList";
import { relativeTime } from "../core/time";
import { ConversationIcon, SearchIcon } from "./icons";
import "./palette.css";

/** Somewhere to go or something to do: `run` closes the palette, `copy` says that it worked first. */
export interface Command {
  readonly group: "Places" | "Commands";
  readonly label: string;
  readonly note?: string;
  readonly icon: JSX.Element;
  readonly action: { readonly run: () => void } | { readonly copy: string };
}

interface Row {
  readonly key: string;
  readonly group: string;
  readonly label: string;
  readonly icon: JSX.Element;
  readonly note?: string | SearchHit["snippet"];
  readonly time?: string;
  readonly action: Command["action"];
  /** Stays open: the row changes what the palette lists. */
  readonly keepOpen?: boolean;
}

/** Sessions listed before you type. */
const RECENT = 5;
/** Nobody presses Enter twice within this time. */
const COMPOSED_MS = 100;

function Note({ note }: { readonly note: string | SearchHit["snippet"] }): JSX.Element {
  return (
    <span class="option__note type-caption">
      {typeof note === "string" ? note : note.map((part, i) => (part.hit ? <mark key={i}>{part.text}</mark> : part.text))}
    </span>
  );
}

export interface PaletteProps {
  readonly api: Pick<NookApi, "search">;
  readonly sessions: readonly SessionSummary[];
  readonly commands: readonly Command[];
  readonly preferences: Preferences;
  readonly now: number;
  readonly onOpen: (id: SessionId) => void;
  readonly onPreference: (change: Partial<Preferences>) => void;
  readonly onClose: () => void;
}

export function Palette({ api, sessions, commands, preferences, now, onOpen, onPreference, onClose }: PaletteProps): JSX.Element {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const { showHeadless, showSubfolders } = preferences;
  // The clock is part of it: a running session is copied, and so searchable, every 30 seconds.
  const changed = useMemo(() => [sessions, now], [sessions, now]);
  const { hits, state } = useSearch(api, query, changed);
  const { visible, found, hidden, hiddenSubfolders } = arrange(sessions, { query, showHeadless, showSubfolders, openId: null, hits });
  const q = query.trim().toLowerCase();

  const sessionRow = (session: SessionSummary, group: string, note?: Row["note"]): Row => ({
    key: session.id, group, label: session.title, icon: <ConversationIcon />, time: relativeTime(session.updatedAt, now),
    ...(note === undefined ? {} : { note }), action: { run: () => { onOpen(session.id); } },
  });
  const rows: readonly Row[] = [
    ...(q === "" ? visible.slice(0, RECENT) : visible).map((s) => sessionRow(s, "Sessions", s.folder === null ? undefined : `in ${s.folder}/`)),
    ...found.map(({ session, snippet }) => sessionRow(session, "In conversations", snippet)),
    ...(q === "" || hiddenSubfolders === 0 ? [] : [{
      key: "subfolders", group: "Subfolders", label: `Show ${plural(hiddenSubfolders, "session")} from subfolders`, note: "Settings leaves them out", icon: <ConversationIcon />,
      action: { run: () => { onPreference({ showSubfolders: true }); } }, keepOpen: true,
    }]),
    ...(q === "" || hidden === 0 ? [] : [{
      key: "headless", group: "Headless sessions", label: `Show ${plural(hidden, "headless session")}`, note: "Runs of claude -p from scripts", icon: <ConversationIcon />,
      action: { run: () => { onPreference({ showHeadless: true }); } }, keepOpen: true,
    }]),
    ...commands
      .filter(({ label, note = "" }) => `${label}\n${note}`.toLowerCase().includes(q))
      .map((command) => ({ key: `${command.group} ${command.label}`, ...command })),
  ];
  const active = rows.find((r) => r.key === chosen) ?? rows[0];

  const dialog = useRef<HTMLDialogElement>(null);
  /** Selecting text in the field can end outside: that is not a click outside. */
  const pressedOutside = useRef(false);
  const composedAt = useRef(-Infinity);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current;
    el?.showModal();
    // Preact alone does not know onCompositionEnd.
    const composed = (e: Event): void => { composedAt.current = e.timeStamp; };
    el?.addEventListener("compositionend", composed);
    return () => { el?.removeEventListener("compositionend", composed); el?.close(); }; // Closing gives the focus back.
  }, []);
  useLayoutEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [active?.key]);

  /** What came of the last copy; it says so for a moment, then a copy that worked closes the palette. */
  const [copied, setCopied] = useState<{ readonly key: string; readonly ok: boolean } | null>(null);
  useEffect(() => {
    if (copied === null) return undefined;
    const timer = setTimeout(() => { if (copied.ok) onClose(); else setCopied(null); }, 1500);
    return () => { clearTimeout(timer); };
  }, [copied]);
  const copy = async (key: string, text: string): Promise<void> => {
    try { await navigator.clipboard.writeText(text); setCopied({ key, ok: true }); } catch { setCopied({ key, ok: false }); }
  };

  const run = (row: Row): void => {
    if ("copy" in row.action) { void copy(row.key, row.action.copy); return; }
    if (row.keepOpen !== true) onClose();
    row.action.run();
  };
  const move = (by: number): void => {
    const at = rows.findIndex((r) => r === active);
    setChosen(rows[(at + by + rows.length) % rows.length]?.key ?? null);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    // Safari sends the Enter that ends a composition right after its end.
    if (e.isComposing || (e.key === "Enter" && e.timeStamp - composedAt.current < COMPOSED_MS)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (rows.length > 0) move(e.key === "ArrowDown" ? 1 : -1); }
    // Holding Enter on the button that opened the palette must not choose the first row.
    if (e.key === "Enter") { e.preventDefault(); if (active !== undefined && !e.repeat) run(active); }
    // The field is the only control here.
    if (e.key === "Tab") e.preventDefault();
  };

  const nothing = q !== "" && visible.length === 0 && found.length === 0 && hidden === 0 && hiddenSubfolders === 0;
  return (
    <dialog
      ref={dialog} class="palette" aria-label="Search and commands"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget;
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); // The focus stays in the field.
      }}
      onClick={(e) => { if (e.target === e.currentTarget && pressedOutside.current) onClose(); }}
    >
      <div class="palette__body">
        <label class="palette__search">
          <SearchIcon />
          <input
            class="palette__field type-reading" type="text" placeholder="Search" autocomplete="off" spellcheck={false} autofocus
            role="combobox" aria-expanded="true" aria-controls="palette-list" aria-label="Search this workspace" aria-activedescendant={active === undefined ? undefined : `option-${String(rows.indexOf(active))}`}
            value={query} onInput={(e) => { setQuery(e.currentTarget.value); setChosen(null); }} onKeyDown={onKeyDown}
          />
          <kbd class="key type-caption">esc</kbd>
        </label>
        <div class="palette__list" id="palette-list" role="listbox" aria-label="Results" ref={list}>
          {rows.map((row, i) => (
            <div key={row.key} role="presentation">
              {row.group !== rows[i - 1]?.group && <div class="palette__group type-caption" role="presentation">{row.group}</div>}
              <div
                class={`option${row === active ? " option--open" : ""}`} id={`option-${String(i)}`} role="option" aria-selected={row === active}
                onMouseMove={() => { if (row !== active) setChosen(row.key); }} onClick={() => { run(row); }}
              >
                {row.icon}
                <span class="option__text">
                  <span class="option__label type-interface">{copied?.key === row.key ? (copied.ok ? "Copied" : "Not copied") : row.label}</span>
                  {row.note !== undefined && <Note note={row.note} />}
                </span>
                {row.time !== undefined && <span class="option__time type-caption">{row.time}</span>}
              </div>
            </div>
          ))}
        </div>
        <div role="status">
          {state === "failed" && <p class="palette__status type-interface">Could not search the conversations. Only titles are searched.</p>}
          {state === "searching" && nothing && <p class="palette__status type-interface">Searching…</p>}
          {state === "done" && nothing && <p class="palette__status type-interface">No sessions match.</p>}
        </div>
      </div>
    </dialog>
  );
}
