/** Figma: Settings. What nook reads and keeps, and what this browser shows (#48). */
import type { ComponentChildren, JSX } from "preact";
import type { NookSettings, SessionId, SessionSummary } from "@nook/contract";
import { bytes, plural } from "../core/numbers";
import type { Preferences } from "../core/preference";
import { dayAhead } from "../core/time";
import { Notice } from "./notice";
import { Page, Section } from "./page";
import { Snippet } from "./snippet";
import { Table } from "./table";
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
  if (backup.waiting > 0) return { note: `${String(backup.waiting)} still being written: copied every 30 seconds and when nook stops` };
  if (backup.sessions < sessions) return { note: `${String(sessions - backup.sessions)} not copied yet`, tone: "bad" };
  return { note: "Every transcript of this folder. nook copies only the folders you open with it, and only while it runs." };
}

/** What Claude Code deletes within a week (#10). Losing one for good is the only problem here. */
export function leavingNotice(leaving: NookSettings["leaving"]): { readonly kind: "neutral" | "problem"; readonly title: string; readonly text: string } {
  const missing = leaving.filter((s) => !s.copied).length;
  return {
    kind: missing > 0 ? "problem" : "neutral",
    title: `Claude Code deletes ${plural(leaving.length, "session")} of this workspace within a week`,
    text: missing === 0
      ? `nook has a copy, so ${leaving.length === 1 ? "it stays" : "they stay"} in the list as archived.`
      : `nook has no full copy of ${missing < leaving.length ? String(missing) : missing === 1 ? "it" : "them"}. Raise cleanupPeriodDays before you start claude again.`,
  };
}

/** Plain names and counts only, so it can go into a public issue: a transcript could hold any text in these fields. */
export function healthReport({ version, health }: Pick<NookSettings, "version" | "health">): string {
  const plain = health.kinds.filter(({ kind }) => /^(?:[\w-]+|not JSON|no type)$/.test(kind));
  const other = health.kinds.filter((k) => !plain.includes(k)).reduce((sum, { count }) => sum + count, 0);
  const claude = health.claudeVersion !== null && /^[\w.+-]+$/.test(health.claudeVersion) ? health.claudeVersion : "unknown";
  return [
    `nook ${version}`, `Claude Code ${claude}`,
    ...plain.map(({ kind, count }) => `${kind}: ${String(count)}`), ...(other === 0 ? [] : [`other: ${String(other)}`]),
  ].join("\n");
}

export function Settings(props: {
  readonly settings: NookSettings;
  readonly sessions: readonly SessionSummary[];
  readonly preferences: Preferences;
  readonly now: number;
  readonly onPreference: (change: Partial<Preferences>) => void;
  readonly onSession: (id: SessionId) => void;
}): JSX.Element {
  const { settings, sessions, preferences, now, onPreference, onSession } = props;
  const { version, backup, cleanup, leaving, health } = settings;
  const notice = leavingNotice(leaving);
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
          {leaving.length > 0 && <Notice kind={notice.kind} title={notice.title}><span class="type-interface">{notice.text}</span></Notice>}
          <div>
            {backup === null ? <Row label="Backup" note="nook runs without its data folder.">Off</Row> : (
              <>
                <Row label="Backup" {...backupNote(backup, sessions.length)}>{`${String(backup.sessions)} of ${plural(sessions.length, "session")}`}</Row>
                <Row label="Backup folder" note={backup.folder}>{`${bytes(backup.bytes)} for ${plural(backup.workspaces, "folder")}`}</Row>
              </>
            )}
            <Row label="Claude Code's cleanup" note={`Transcripts older than this are deleted when claude starts. ${cleanup.source === null ? "The default." : `Set in ${cleanup.source}.`}`}>{`After ${plural(cleanup.days, "day")}`}</Row>
          </div>
          {leaving.length > 0 && (
            <Table
              columns={[{ label: "Session", kind: "name" }, { label: "Copy", kind: "wide" }, { label: "Deleted", kind: "last" }]}
              rows={leaving.map(({ id, title, until, copied }) => ({
                key: id,
                cells: [<><button type="button" class="link" title={title} onClick={() => { onSession(id); }}>{title}</button>{!copied && <span class="table__second type-caption">No full copy</span>}</>, copied ? "In nook's backup" : "No full copy", dayAhead(until, now)],
              }))}
            />
          )}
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
