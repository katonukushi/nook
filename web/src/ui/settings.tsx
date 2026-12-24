/** Figma: Settings. What nook reads and keeps, and what this browser shows (#48). */
import type { ComponentChildren, JSX } from "preact";
import type { NookSettings, SessionSummary } from "@nook/contract";
import { bytes, plural } from "../core/numbers";
import type { Preferences } from "../core/preference";
import { Page, Section } from "./page";
import { Snippet } from "./snippet";
import { Toolbar } from "./toolbar";
import "./settings.css";

const YEAR = 365;

/** Figma: Setting row. */
function Row({ label, tone, note, children }: { readonly label: string; readonly note: string; readonly tone?: "bad"; readonly children: ComponentChildren }): JSX.Element {
  return (
    <div class="setting">
      <span class="setting__text">
        <span class="type-interface-strong">{label}</span>
        <span class={`setting__note type-interface${tone === undefined ? "" : " setting__note--bad"}`}>{note}</span>
      </span>
      <span class="setting__value type-interface">{children}</span>
    </div>
  );
}

function Switch({ label, note, on, onChange }: { readonly label: string; readonly note: string; readonly on: boolean; readonly onChange: (on: boolean) => void }): JSX.Element {
  return (
    <button type="button" role="switch" aria-checked={on} class="setting" onClick={() => { onChange(!on); }}>
      <span class="setting__text"><span class="type-interface-strong">{label}</span><span class="setting__note type-interface">{note}</span></span>
      <span class="switch" />
    </button>
  );
}

interface Note { readonly note: string; readonly tone?: "bad" }

/** Says "everything" only when every copy is current. */
export function backupNote(backup: NonNullable<NookSettings["backup"]>, sessions: number): Note {
  if (backup.failed > 0) return { note: `${plural(backup.failed, "copy", "copies")} failed. The terminal nook runs in says why.`, tone: "bad" };
  if (backup.waiting > 0) return { note: `${String(backup.waiting)} still running: copied every 30 seconds and when it ends` };
  if (backup.sessions < sessions) return { note: `${String(sessions - backup.sessions)} not copied yet`, tone: "bad" };
  return { note: "Every transcript nook has read. It copies only while it runs." };
}

/** Kinds and counts only, so it can go into a public issue. */
export function healthReport({ version, health }: Pick<NookSettings, "version" | "health">): string {
  return [`nook ${version}`, `Claude Code ${health.claudeVersion ?? "unknown"}`, ...health.kinds.map(({ kind, count }) => `${kind}: ${String(count)}`)].join("\n");
}

export function Settings(props: {
  readonly settings: NookSettings;
  readonly sessions: readonly SessionSummary[];
  readonly preferences: Preferences;
  readonly onPreference: (change: Partial<Preferences>) => void;
}): JSX.Element {
  const { settings, sessions, preferences, onPreference } = props;
  const { version, backup, cleanup, health } = settings;
  const subfolders = sessions.filter((s) => s.folder !== null).length;
  const headless = sessions.filter((s) => s.headless).length;
  const kinds = health.kinds.slice(0, 5).map((k) => k.kind).join(", ");
  return (
    <>
      <Toolbar title="Settings" facts={["Only on this computer"]} />
      <Page>
        <Section title="Session list">
          <div>
            <Switch label="Sessions from subfolders" note={`claude started in a subfolder keeps them in a folder of its own. ${String(subfolders)} here.`} on={preferences.showSubfolders} onChange={(showSubfolders) => { onPreference({ showSubfolders }); }} />
            <Switch label="Headless sessions" note={`Runs of claude -p from scripts. ${String(headless)} here.`} on={preferences.showHeadless} onChange={(showHeadless) => { onPreference({ showHeadless }); }} />
          </div>
        </Section>
        <Section title="Resume command">
          <Row label="Flags you always start with" note="Added to what the dock copies.">
            <input
              class="field type-code" type="text" placeholder="--permission-mode plan" aria-label="Flags for the resume command" spellcheck={false}
              value={preferences.resumeFlags} onInput={(e) => { onPreference({ resumeFlags: e.currentTarget.value }); }}
            />
          </Row>
        </Section>
        <Section title="Keeping sessions">
          <div>
            {backup === null ? <Row label="Backup" note="nook runs without its data folder.">Off</Row> : (
              <>
                <Row label="Backup" {...backupNote(backup, sessions.length)}>{`${String(backup.sessions)} of ${plural(sessions.length, "session")}`}</Row>
                <Row label="Backup folder" note={backup.folder}>{`${bytes(backup.bytes)} for ${plural(backup.workspaces, "folder")}`}</Row>
              </>
            )}
            <Row label="Claude Code's cleanup" note={`Transcripts older than this are deleted when claude starts. ${cleanup.source === null ? "The default." : `Set in ${cleanup.source}.`}`}>{`After ${plural(cleanup.days, "day")}`}</Row>
          </div>
          {cleanup.days < YEAR && <Snippet label={`To keep them for a year, ${cleanup.source === null ? `add to ${settings.configFolder}/settings.json` : `change it in ${cleanup.source}`}`} text={`"cleanupPeriodDays": ${String(YEAR)}`} />}
        </Section>
        <Section title="Where nook reads">
          <div>
            <Row label="Claude Code" note={settings.configured ? "Set by CLAUDE_CONFIG_DIR." : "The default; CLAUDE_CONFIG_DIR is not set."}>{settings.configFolder}</Row>
            <Row label="This workspace" note={settings.projectFolder}>{plural(settings.transcripts, "transcript")}</Row>
            {sessions.length > 0 && (health.lines === 0
              ? <Row label="Transcripts nook understands" note={`Written by Claude Code ${health.claudeVersion ?? "of an unknown version"}.`}>All</Row>
              : <Row label="Transcripts nook understands" note={`${plural(health.lines, "line")} in ${plural(health.sessions, "session")} ${health.lines === 1 ? "was" : "were"} skipped: ${kinds}. Newest version here: Claude Code ${health.claudeVersion ?? "unknown"}.`}>{`All but ${plural(health.lines, "line")}`}</Row>)}
          </div>
        </Section>
        <Section title="About">
          <Row label="nook" note="An early version for testers. It never sends anything anywhere, so please report what goes wrong.">{version}</Row>
          <Snippet label="For a GitHub issue: versions, kinds and counts, never message text" text="Summary" copy={healthReport(settings)} />
        </Section>
      </Page>
    </>
  );
}
