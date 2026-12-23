# Glossary

The words nook uses, what they mean and how nook knows. When code, design or an issue
needs a name for one of these things, it uses the word from this page.

nook is a **read-only viewer**: it shows the Claude Code sessions of one folder and never
talks to Claude. You work with Claude in the terminal; nook keeps the overview.

## Places

**Workspace**
: A folder you work in with Claude Code. `nook <folder>` opens one workspace per browser tab.
  nook identifies it by its real path (`realpath`, so `/tmp` and `/private/tmp` are the same).

**Claude Code config folder**
: `CLAUDE_CONFIG_DIR`, or `~/.claude` when it is not set. Claude Code keeps everything there.

**Project folder**
: `<config>/projects/<encoded folder>/`: where Claude Code stores the sessions of one workspace.
  The encoded name is the folder Claude Code was **started** in, with every character except letters
  and digits replaced by `-`. Details: [session-format.md](session-format.md).

**nook data folder**
: Where nook keeps its own data: the backup of every session it has seen, and the search index (#11).
  nook writes only here, never into Claude Code's folders (one exception: `nook restore`, below).
  `NOOK_DATA_DIR`, else `$XDG_DATA_HOME/nook`, else `~/Library/Application Support/nook` on macOS
  or `~/.local/share/nook`. Details: [backup.md](backup.md).

## Sessions

**Session**
: One conversation with Claude Code. It starts when you run `claude` in a folder and ends when that
  process stops. Every session has a **session ID** (a UUID) and lives in one transcript.
  - `/clear` starts a new session; the old one stays as it was.
  - `/branch` or `--fork-session` copies a conversation into a new session.
  - A session started in a subfolder of the workspace belongs to it too and shows its folder (`plans/`),
    unless that subfolder is a git repository of its own.
  - Subagents keep their own transcripts inside the session's folder; nook does not list them.

**Transcript**
: The session's file, `<project folder>/<session ID>.jsonl`, one JSON object per line. Claude Code
  appends to it while the session runs. Its format is internal to Claude Code and changes between
  versions, so nook's parser skips every line it does not understand.

**Title**
: The name nook shows for a session: the one you set with `/rename`, else the title Claude Code
  generated, else the first prompt cut to 80 characters.

**Headless session**
: A session started with `claude -p` (scripts, the Agent SDK). Claude Code's own `--resume` picker
  hides these; nook keeps them behind "Show headless sessions" at the end of the list, unless they are running.
  A headless session you continue in the terminal is an ordinary one from then on.

## States

Every session is in exactly one state.

| State | What it means | How nook knows | Shown as | To continue it |
|---|---|---|---|---|
| **Running** | A `claude` process has the session open right now, in a terminal or anywhere else. | Claude Code's live-session registry, `<config>/sessions/<PID>.json`, names the session, and that process still exists. See [registry.md](registry.md). | Group "Running". Green dot and the current step while Claude works, amber dot and "Waits for you" when it does not; tag `running` or `waits for you` | Go to the terminal it runs in. Resuming it a second time would make two writers. |
| **Ended** | The session stopped (`/exit`, terminal closed, crash) and its transcript is still there. This is where almost every session is. | The transcript exists, no process has it open. | Group "Earlier", no dot; tag `ended` | `claude --resume <ID>` in the workspace |
| **Archived** | Claude Code deleted the transcript, but nook kept a copy. | The transcript is gone; nook's backup has it. | Group "Archived from backup", grey title, no dot | `nook restore <ID>`, then `claude --resume <ID>` |

Not a state: a session with neither transcript nor backup is **gone**, and nook cannot show it.
nook can only back up what it has seen, so a session deleted before nook ever read it is lost.

```
           /exit, terminal closed, crash            Claude Code's cleanup (after 30 days)
claude ──▶ Running ───────────────────────────▶ Ended ─────────────────────────────────▶ Archived
              ▲        claude --resume <ID>        │            nook restore <ID>            │
              └────────────────────────────────────┘◀────────────────────────────────────────┘
```

**Claude Code's cleanup**
: At every start, Claude Code deletes transcripts older than `cleanupPeriodDays` in its settings
  (30 days unless set otherwise). This is the only usual way a session becomes archived. nook warns
  when the setting is short (#10); it does not change it.

## Markers

A marker can apply on top of a state.

**Ended with an error**
: The last reply in the transcript is an API error (an `assistant` line with `isApiErrorMessage: true`).
  Shown with a red dot, "Ended with an error" and a `failed` tag. A session that was interrupted
  (Ctrl+C) or crashed without writing an error is simply **ended**.

**Busy / waiting**
: For a running session: Claude is working, or it is waiting for you. The live-session registry
  tells these apart (`busy`; `waiting` for a permission or an answer; `idle`). Both `waiting` and `idle` mean that
  Claude does nothing until you do, so nook shows both as "Waits for you". Also shown in the session details,
  and as a count in the title of a browser tab you are not looking at.

## Inside a session

**Message**
: A prompt you wrote, or a reply from Claude. Claude Code's own notes (slash commands, reminders,
  hook output) are not messages and are not shown.

**Background activity**
: The steps Claude took between messages: files it **read**, files it **edited** (with a diff), and
  **commands** it ran (with their output), and other **tools** it used. A step that was stopped says why. Collapsed to one line by default; open it to see the steps.

**Diff**
: The lines an edit removed and added, as Claude Code recorded them.

**Visible conversation**
: Rewinding or editing a prompt in the terminal starts a new branch; the old one stays in the file.
  nook shows the branch you are on now: the chain from the newest line back to the start.
  A compaction (`/compact`) does not cut the history: nook shows what came before it too.

## Context

**Instruction file**
: A Markdown file Claude Code puts into the context: `CLAUDE.md`, `AGENTS.md`, rules, memory. Details: [context.md](context.md).

**Offered / used**
: A skill, server or tool is **offered** when it is in a session's context, and **used** when Claude called it.

**In context (all workspaces)**
: The newest session of a workspace had it. What is turned off since does not count, what was used once still does.

**Interruption**
: Something stopped a tool call or made Claude wait: the sandbox, a rule, auto mode, a hook, you, or a missing program.

## Actions

Everything that changes something happens in the terminal. The browser only reads.

**Resume command**
: `cd <workspace> && claude --resume <ID>`. nook's main action: the **dock** at the bottom of a session shows it with a Copy button.

**`nook restore <ID>`** (#17)
: A command line tool, not a button: copies an archived session from nook's backup back into Claude
  Code's project folder, so `claude --resume <ID>` works again. The session is then **ended**.

**Live view** (#41)
: nook watches the project folder and the registry: a session you are working on in the terminal
  grows in nook as you go, and its state changes when you stop it.

## Retired words

Since nook became read-only (#40), these no longer exist: **composer**, **send**, **stop**, **queue**,
**dictation**, **model picker**, **approvals**, **new chat**.
Earlier names: **active** is now **running**, **inactive** is now **ended**,
**failed** is now the marker *ended with an error*.
