# Claude Code's session files

How Claude Code stores sessions, so nook can read them (#1).
Observed with Claude Code 2.1.353 on 76 project folders and the 40 newest sessions.
The format is internal to Claude Code and changes between versions: the parser in [`server/src/sessions/parse.ts`](../server/src/sessions/parse.ts) skips every line it does not understand instead of failing.

## Where they live

```
<config>/projects/<encoded folder>/<session id>.jsonl      one session, one JSON object per line
<config>/projects/<encoded folder>/<session id>/subagents/  subagent transcripts (not listed by nook)
<config>/projects/<encoded folder>/<session id>/tool-results/  large tool outputs moved out of the file
<config>/projects/<encoded folder>/memory/                 the project's memory
```

- `<config>` is `CLAUDE_CONFIG_DIR`, or `~/.claude` when it is not set.
- `<encoded folder>` is the folder Claude Code was **started** in, with every character except letters and digits replaced by `-`.
  `/Users/demo/.cache/my repo` becomes `-Users-demo--cache-my-repo`.
- The encoding is lossy (`a-b` and `a/b` look the same), so nook never decodes folder names: it encodes its own workspace folder and opens that one.
  Names that start with it may be subfolders (#46) or strangers (`traveling-old`): the first `cwd` in a transcript decides.
- `entrypoint` says how `claude` was started: `cli` in a terminal, `sdk-cli` and other `sdk-…` for `claude -p` and the Agent SDK.
- The `cwd` field inside a session is not the folder: it follows `cd` during the session, so it differs from the folder in about one session in ten.
- nook resolves its folder with `realpath` first, as Claude Code does (`/tmp` is `/private/tmp` on macOS).

## Lines

Every line has a `type`.
Most of them are Claude Code's own bookkeeping, and nook ignores them.

| `type` | What it is | nook |
|---|---|---|
| `user` | A prompt, a tool result, or an internal note | shown when it is a real prompt |
| `assistant` | One content block of a reply: `text`, `thinking` or `tool_use` | text shown, tools become activity steps |
| `system` | Turn timings, compaction boundaries, notices | only links the chain |
| `attachment` | Context Claude Code added: `instructions`, `nested_memory`, `skill_listing`, `deferred_tools_delta`, `mcp_instructions_delta`, `agent_listing_delta`, `hook_success` | links the chain; counted for [context.md](context.md) |
| `api-request-shape` | The system prompt and the tools with their full description | counted for [context.md](context.md) |
| `ai-title` | The title Claude Code generated (`aiTitle`), may repeat | session title |
| `custom-title` | A title the user set (`customTitle`) | session title, wins over `ai-title` |
| `last-prompt`, `permission-mode`, `mode`, `file-history-*`, `queue-operation`, `cost-state`, `pr-link`, `api-request`, `api-request-blob`, … | Bookkeeping, about 20 more types | ignored |

## The conversation is a tree

- `user`, `assistant`, `system` and `attachment` lines carry a `uuid` and a `parentUuid`.
  Every line with a `uuid` is a link, even when nook shows nothing for it: skip one and the chain breaks.
- Rewinding or editing a prompt starts a new branch from an earlier line; the old branch stays in the file.
  The visible conversation is the chain from the **last line with a `uuid`** back to the start.
- `last-prompt.leafUuid` is not the leaf: it is written when the prompt is sent, before the reply.
- Compaction writes a `system` line with `subtype: "compact_boundary"`, `parentUuid: null` and `logicalParentUuid` pointing at the line before it.
  nook follows `logicalParentUuid`, so the whole history stays visible.
- Every known kind of line is listed in `KNOWN_KINDS` (`facts.ts`). The settings screen counts all others under "Reading health":
  when one shows up, look at what it carries, then use it or add it to the list.
- Lines with `isSidechain: true` belong to subagents and are skipped.

## What nook shows

| Line | Becomes |
|---|---|
| `user` with text content, not `isMeta`, not `isCompactSummary` | user message |
| `user` text starting with `<command-name>`, `<local-command-stdout>`, `<local-command-caveat>`, `<system-reminder>`, `<bash-input>`, `<task-notification>` and similar | nothing: Claude Code's own notes |
| `user` with `tool_result` blocks | nothing itself; its `toolUseResult` gives an edit's diff |
| `assistant` `text` block | assistant message; lines with the same `message.id` are one reply |
| `assistant` `tool_use` `Read` / `Edit` / `MultiEdit` / `Write` / `Bash` | an activity step; steps in a row form one activity |
| `assistant` with `isApiErrorMessage: true` | error message |
| `assistant` `tool_use` of any other tool | an activity step with the tool's name |
| `thinking` | nothing |

- An edit's diff is `toolUseResult.structuredPatch`: hunks with `lines` prefixed by `" "`, `"+"` or `"-"`.
- Paths inside the workspace are shown relative to it.
- A session's time is its newest `timestamp`; its title is `custom-title`, else the last `ai-title`, else the first prompt cut to 80 characters.
- Files with no visible message (a start that was cancelled) are not listed.

## Tool results

The `user` line with a `tool_result` also says what happened to the call:

- `permissionDecision`: `decision` (`accept`, `reject`), `source` (`config`, `hook`, `user_temporary`, `user_reject`) and `reasonType` (`rule`, `classifier`, `mode`, `safetyCheck`, …).
- `sandboxed: true` and `sandboxViolations` (`kind`, `host`, `port`). The list is often empty even when the sandbox denied a file.
- `toolDenialKind`: the call was denied.
- A failed command's output starts with `Exit code N`.
- A reply's `usage` is repeated on each of its lines: count it once per `message.id`.

## Example

A synthetic session with every case above: [`server/src/sessions/fixtures/session.jsonl`](../server/src/sessions/fixtures/session.jsonl).
No real session is checked in, because sessions hold private conversations.
Trimmed to the fields nook reads, a reply that reads a file looks like this:

```jsonl
{"type":"user","uuid":"e01","parentUuid":null,"timestamp":"2026-03-01T10:01:00.000Z","message":{"role":"user","content":"Plan a 3-day trip to Lisbon in March."}}
{"type":"assistant","uuid":"e04","parentUuid":"e01","timestamp":"2026-03-01T10:04:00.000Z","message":{"id":"msg_1","role":"assistant","content":[{"type":"text","text":"Let me check your notes first."}]}}
{"type":"assistant","uuid":"e05","parentUuid":"e04","timestamp":"2026-03-01T10:05:00.000Z","message":{"id":"msg_1","role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"Read","input":{"file_path":"/Users/demo/workspaces/traveling/notes.md"}}]}}
{"type":"user","uuid":"e06","parentUuid":"e05","timestamp":"2026-03-01T10:06:00.000Z","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1","content":"…"}]},"toolUseResult":{"type":"text"}}
{"type":"ai-title","aiTitle":"Lisbon trip in March"}
```

## Open

- Long folder paths: none of the 76 folders was longer than 84 characters, so whether Claude Code shortens very long names is untested.
- Running state comes from [registry.md](registry.md), archived state from the backup ([backup.md](backup.md)).

## Which session wrote a memory or an instruction file (#45)

Claude writes them with ordinary `Write` and `Edit` calls, with the full path in `input.file_path`; there is no line of its own for a memory.
On one computer 33 of 58 memory files had such a call in a transcript.
For 13 no transcript was as old as the file, and 12 changed in some other way, most likely in a shell command.
So nook can name the session often, but not always; when a file changed again after the last known edit, it names none.
