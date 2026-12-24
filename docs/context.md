# What Claude reads and uses

The view behind the workspace name: `GET /api/context`, built by [`server/src/context/`](../server/src/context/report.ts).
The tab "All workspaces" is a request of its own, described at the end.
The rest answers three questions for one folder: which files does Claude read, what is in its context but never used, and what gets in its way.

## Instructions

nook works out from the disk which Markdown files Claude Code reads ([`files.ts`](../server/src/context/files.ts)), and then compares that with what Claude Code itself recorded in the newest session (the `instructions` attachment in the transcript).
The result of the comparison is the "Checked" line under the list.
Files added or deleted after that session are named separately, because they prove nothing.

The rules, checked with real runs of Claude Code 2.1.357:

- Order: managed policy, `~/.claude/CLAUDE.md`, `~/.claude/rules/`, then every folder from the top of the disk down to the workspace, then auto memory.
- In one folder: `CLAUDE.md` with its imports, `.claude/CLAUDE.md`, `.claude/rules/*.md`, `CLAUDE.local.md`.
- **`AGENTS.md` is read only when no folder in the chain has a `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md`.**
  Your own `~/.claude/CLAUDE.md` and rules do not count.
  The setting "Project instructions" (`/config`) changes this.
- `@path` imports a file, up to four levels deep, but not inside code. `@AGENTS.md` in a `CLAUDE.md` is the usual way to have both.
- HTML comments are removed before Claude sees the file.
- Rules with `paths:` and `CLAUDE.md` files in subfolders are loaded once Claude works there.
- `MEMORY.md` is read up to 200 lines or 25 KB; the other memories are opened when needed. Memory belongs to the git repository.

To repeat the check after a Claude Code update: make a folder in `/tmp` with the files in question, run `claude -p "hi" --model haiku` in it, open it with `nook <folder>` and look at the "Checked" line.

## Skills and tools

All from the transcripts, for every session that still has one:

- Each call counts once, by its id: a resumed or forked session starts with copies of older lines.
  The other tabs count the same way.
- *Tokens at start*: the characters Claude Code put into the context, divided by four. This is an estimate, so nook says "about".
- *Offered in*: sessions that had it in context at any time.
- *Used*: calls in the session and in its subagents. A skill counts when Claude starts it and when you type `/name`.
- Hints appear only after three sessions, and only for what the newest session still had.

## Permissions

One row per cause and subject (a host, a path, a command). [`outcome.ts`](../server/src/sessions/outcome.ts) reads it from the tool results:

| Section | From |
|---|---|
| Blocked by the sandbox | `sandboxViolations`; for files, "Operation not permitted" in the output of a sandboxed command, which is a good guess and not proof |
| Waited for your approval | `permissionDecision` accepted by you by hand |
| Stopped by rules, auto mode, a safety check, a hook, you | `permissionDecision` rejected, by its source and reason |
| Missing programs | "command not found" in the output |

A suggested setting is narrow on purpose.
There is none for programs that can run anything (`rm`, `curl`, shells, interpreters), for safety checks and for auto mode.
nook does not know whether you have added the setting since: look at the time of the last case.

## All workspaces

`GET /api/workspaces`, built by [`everywhere.ts`](../server/src/context/everywhere.ts) and only read when its tab is open.
It is the only place where nook looks beyond its own folder.
What leaves it are names of skills, servers and folders, and numbers; nothing of a conversation is kept.

- A *workspace* is every folder a session was started in, also a subfolder, as long as it still exists.
- *In context*: the newest session of the workspace that recorded its context had it.
- *Used*: every call in every transcript on this computer, subagents and deleted folders included.
  So "Never" means never as far as the transcripts reach; what Claude Code deleted is not counted.
- *Tokens at start*: from the newest session that had it.
- A hint appears after three sessions, for what at least two workspaces load and none uses.

All transcripts can be a gigabyte, so lines that cannot matter are skipped before they are parsed, and a file is read again only when it changed.
