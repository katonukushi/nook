/**
 * Figma exploration X3: what nook reads and keeps, and what this browser shows (#48).
 * Left out: how long to keep backups (nook never deletes one), the next session Claude Code
 * deletes (#10), and Claude Code's notes in a conversation.
 */
import type { ComponentChildren, JSX } from "preact";
import type { NookSettings, SessionSummary } from "@nook/contract";
import { bytes, plural } from "../core/numbers";
import { withFlags, type Preferences } from "../core/preference";
import { CopyButton } from "./copyButton";
import "./settings.css";

const YEAR = 365;

function Card({ title, note, children }: { readonly title: string; readonly note?: string; readonly children: ComponentChildren }): JSX.Element {
  return (
    <section class="card">
      <h2 class="card__title type-interface-strong">{title}</h2>
      {note !== undefined && <p class="card__note type-caption">{note}</p>}
      {children}
    </section>
  );
}

function Row({ label, value, note, tone }: { readonly label: string; readonly value: string; readonly note?: string; readonly tone?: "good" | "bad" }): JSX.Element {
  return (
    <div class="setting">
      <span class="setting__label type-interface">{label}</span>
      <span class="setting__value">
        <span class="type-code">{value}</span>
        {note !== undefined && <span class={`type-caption ${tone ?? "quiet"}`}>{note}</span>}
      </span>
    </div>
  );
}

function Snippet({ note, text, copy = text }: { readonly note: string; readonly text: string; readonly copy?: string }): JSX.Element {
  return (
    <div class="snippet">
      <span class="setting__value"><span class="type-caption quiet">{note}</span><span class="type-code">{text}</span></span>
      <CopyButton text={copy} />
    </div>
  );
}

function Switch(props: { readonly label: string; readonly count: string; readonly note: string; readonly on: boolean; readonly onChange: (on: boolean) => void }): JSX.Element {
  const { label, count, note, on, onChange } = props;
  return (
    <button type="button" role="switch" aria-checked={on} class="switch" onClick={() => { onChange(!on); }}>
      <span class="switch__text">
        <span class="type-interface">{label} <span class="switch__count type-caption">{count}</span></span>
        <span class="type-caption quiet">{note}</span>
      </span>
      <span class="switch__track" />
    </button>
  );
}

interface Note { readonly note: string; readonly tone?: "good" | "bad" }

/** Says "everything" only when every copy is current. */
export function backupNote(backup: NonNullable<NookSettings["backup"]>, sessions: number): Note {
  if (backup.failed > 0) return { note: `${plural(backup.failed, "copy", "copies")} failed. The terminal nook runs in says why.`, tone: "bad" };
  if (backup.waiting > 0) return { note: `${String(backup.waiting)} still running: copied every 30 seconds and when it ends` };
  if (backup.sessions < sessions) return { note: `${String(sessions - backup.sessions)} not copied yet`, tone: "bad" };
  return { note: "Everything is copied", tone: "good" };
}

/** Kinds and counts only, so it can go into a public issue. */
export function healthReport({ health }: NookSettings): string {
  return [`Claude Code ${health.claudeVersion ?? "unknown"}`, ...health.kinds.map(({ kind, count }) => `${kind}: ${String(count)}`)].join("\n");
}

export function Settings(props: {
  readonly settings: NookSettings;
  readonly sessions: readonly SessionSummary[];
  readonly preferences: Preferences;
  readonly onPreference: (change: Partial<Preferences>) => void;
}): JSX.Element {
  const { settings, sessions, preferences, onPreference } = props;
  const { backup, cleanup, health } = settings;
  const running = sessions.filter((s) => s.state === "running").length;
  const subfolders = sessions.filter((s) => s.folder !== null).length;
  const headless = sessions.filter((s) => s.headless).length;
  return (
    <>
      <header class="header">
        <h1 class="header__title type-title">Settings</h1>
        <span class="header__note type-caption">nook on this computer · one person, no accounts · only on 127.0.0.1</span>
      </header>
      <div class="settings">
        <div class="settings__column">
          <Card title="Where nook reads" note="nook only reads these. If the list looks wrong, look here first.">
            <Row label="Claude Code" value={settings.configFolder} note={settings.configured ? "Set by CLAUDE_CONFIG_DIR" : "CLAUDE_CONFIG_DIR is not set, so the default"} />
            <Row label="This workspace" value={settings.projectFolder} note={`${plural(settings.transcripts, "transcript")}${subfolders === 0 ? "" : `, and ${plural(subfolders, "session")} from subfolders in folders of their own`}`} />
            <Row label="Running sessions" value={settings.registryFolder} note={`${String(running)} running now`} />
          </Card>
          <Card title="Backup" note="Copies of every transcript nook has read, safe from Claude Code's cleanup. nook never deletes one.">
            {backup === null ? <Row label="Folder" value="off" /> : (
              <>
                <Row label="Folder" value={backup.folder} note={`${bytes(backup.bytes)} for ${plural(backup.workspaces, "folder")} · backs up only while nook runs`} />
                <Row
                  label="This workspace" value={`${String(backup.sessions)} of ${plural(sessions.length, "session")}`}
                  {...backupNote(backup, sessions.length)}
                />
              </>
            )}
          </Card>
          <Card title="Claude Code's cleanup" note="Claude Code deletes transcripts older than this. nook never changes its settings.">
            <Row label="Retention" value={`cleanupPeriodDays: ${String(cleanup.days)}`} note={cleanup.source === null ? "Claude Code's default; no settings file sets it" : `Set in ${cleanup.source}`} />
            {cleanup.days < YEAR && <Snippet note={`To keep transcripts for a year, ${cleanup.source === null ? `add to ${settings.configFolder}/settings.json` : `change it in ${cleanup.source}`}`} text={`"cleanupPeriodDays": ${String(YEAR)}`} />}
          </Card>
        </div>
        <div class="settings__column">
          <Card title="Resume command" note="Flags you always start with. The command bar adds them to what it copies.">
            <input
              class="field type-code" type="text" placeholder="--permission-mode plan" aria-label="Flags for the resume command" spellcheck={false}
              value={preferences.resumeFlags} onInput={(e) => { onPreference({ resumeFlags: e.currentTarget.value }); }}
            />
            <div class="preview">
              <span class="type-caption quiet">Preview</span>
              <span class="preview__command type-code">{withFlags("cd {folder} && claude --resume {id}", preferences.resumeFlags)}</span>
            </div>
          </Card>
          <Card title="What the list shows" note="Kept in this browser, for this address.">
            <Switch label="Sessions started in a subfolder" count={String(subfolders)} note="Claude Code keeps them in a project folder of their own." on={preferences.showSubfolders} onChange={(showSubfolders) => { onPreference({ showSubfolders }); }} />
            <Switch label="Headless sessions" count={String(headless)} note="Runs of claude -p from scripts. Claude Code's own picker hides them." on={preferences.showHeadless} onChange={(showHeadless) => { onPreference({ showHeadless }); }} />
          </Card>
          <Card title="Reading health" note="Claude Code's transcript format is internal and changes between versions. nook skips what it doesn't understand and counts it here.">
            <Row label="Newest transcript" value={health.claudeVersion === null ? "unknown version" : `Claude Code ${health.claudeVersion}`} />
            {health.lines === 0 ? <Row label="Not understood" value="nothing" /> : (
              <>
                <Row label="Not understood" value={`${plural(health.lines, "line")} in ${plural(health.sessions, "session")}`} note={health.kinds.slice(0, 5).map((k) => k.kind).join(", ")} tone="bad" />
                <Snippet note="For a GitHub issue: kinds and counts, never message text" text="Summary" copy={healthReport(settings)} />
              </>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
