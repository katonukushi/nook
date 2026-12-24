# Backup and index (#11)

Claude Code deletes transcripts after `cleanupPeriodDays` (30 by default). nook keeps a copy of
every session it has seen, so the session stays readable as **archived**
([glossary](glossary.md)), and indexes it for search.
Search reads only this index, so what a running session wrote in the last 30 seconds may still be missing.
It finds words from their start: `budg` finds `budget`, `dget` does not.
Text without spaces between words (Chinese, Japanese) counts as one long word, so only its start is found, and emoji cannot be searched.

## Three layers, one direction

```
Claude Code's transcripts  ──copy──▶  nook's backup files  ──derive──▶  SQLite index
~/.claude/projects/…/<id>.jsonl       <data>/backup/<ws>/<id>.jsonl      <data>/index.sqlite
written by Claude Code only           written by nook only              rebuilt from the backup at any time
```

- **Who wins:** while the transcript exists, it is the truth. Only when it is gone does nook read the backup.
  The index never has the last word: delete it, or let it break, and nook rebuilds it from the backup files.
- **No status column:** running, ended and archived are worked out on every request, never stored.
- **No transcripts in the database:** they stay files, so `nook restore` (#17) can copy them back byte for byte.

## The data folder

`NOOK_DATA_DIR`, else `$XDG_DATA_HOME/nook`, else `~/Library/Application Support/nook` (macOS) or
`~/.local/share/nook`. `nook <folder>` prints it at start.

```
<data>/
  index.sqlite                      the index (WAL mode, so also -wal and -shm)
  backup/<name>-<hash>/             one folder per workspace: its name and the hash of its real path
    workspace.json                  {"path": "<real path>"}: lets a rebuilt index find the workspace
    <session id>.jsonl              the copy
    <session id>.<time>.jsonl       an older copy, kept when the history changed (see below)
    <session id>/subagents/         the transcripts of its subagents and their `.meta.json`
```

Folders are `0700` and files `0600`: sessions hold private conversations.

## Schema

`server/src/backup/backup.ts` has it with comments. In short: `workspace` (path, folder),
`session` (workspace, session ID, title, updated_at, `backup_bytes`, `backup_sha256`,
`source_seen_at`) and the FTS5 table `message_text` (prompts, replies, file paths, commands).
`PRAGMA user_version` holds the schema version; an index of another version is dropped and rebuilt.

## When nook copies

Every session once when `nook <folder>` starts, and then whenever a transcript has changed.
A running session is copied at most every 30 seconds, because every copy hashes and indexes the whole transcript.
It is copied at once when it ends, and when nook stops.

Only complete lines are copied: a line Claude Code is still writing waits for the next copy.

| The transcript, compared with the backup | Outcome | What nook does |
|---|---|---|
| no backup yet | `new` | writes the copy |
| starts with the backed-up bytes, and is longer | `appended` | appends only the new bytes |
| the same bytes | `unchanged` | updates `source_seen_at` |
| shorter, and the backup starts with it | `behind` | nothing: another nook already copied more |
| does not start with the backed-up bytes | `replaced` | keeps the old copy as `<id>.<time>.jsonl`, writes the new one |

"Starts with the backed-up bytes" is checked with `backup_sha256`, the hash of exactly
`backup_bytes` bytes. Transcripts are append-only (rewind and `/compact` add lines), so `replaced`
should not happen; if it does, nothing is overwritten.

Subagent transcripts (#56) follow the same rules, but have no row in the index and are not searched.
nook looks at them whenever the session's own transcript changed, every 30 seconds while it runs, and once when it ends.
A subagent can go on after its session ended, so nook keeps looking every 30 seconds until none wrote for ten minutes, then every ten minutes, and once more when it stops.
When the history of one changed, the old copy stays next to it as `<name>.<time>.old`.
Links are not followed, and a `subagents/` folder that cannot be listed counts as a failed copy.
`tool-results/` is not copied.

## What Claude Code deletes next (#10)

Settings lists the sessions whose transcript is older than `cleanupPeriodDays` within the next seven days, and whether nook has a full copy, subagents included.
It goes by the settings of the folder the session was started in.
Which folder's setting Claude Code applies when it starts somewhere else is not documented, so the day is an estimate.
nook copies only the folders you open with it, and only while it runs: a session in a folder nook never saw is gone after the cleanup.
nook does not change the setting itself; it shows the line to copy.

## Why the three layers do not drift

- **One writer per layer**, and every write runs in one `BEGIN IMMEDIATE` transaction, so two nook
  servers on the same data folder take turns and never append the same bytes twice.
- **File first, row second:** the copy is written and fsynced before its row is committed.
  A crash in between leaves the file ahead of the index, never behind it.
- **Reconcile at start:** nook compares every row with its file and fixes what differs: a file
  longer than its row is re-indexed, a row without a file is dropped, a file without a row is indexed.

## Restore (#17)

`nook restore <ID>` looks for the session in every workspace's backup and never overwrites a transcript that exists.
It copies the backup back into Claude Code's project folder, subagents first and the transcript last, so a restore that failed halfway can run again. The session is
then ended; `claude --resume <ID>` appends to it, and nook's next copy is an `appended`.
