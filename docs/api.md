# nook API contract

The front end (`web/`) is deliberately "dead": it draws what the back end says and
forwards every action. The back end, the local nook server (#4–#6), does the work.
Source of truth for the types: [`contract/src/contract.ts`](../contract/src/contract.ts), in the package `@nook/contract`.
Every response is checked at runtime by [`decode.ts`](../contract/src/decode.ts).
The package has no dependencies and no DOM or Node types, so the front end and the server share it.
Change the contract first, then the mock, the HTTP adapter and the server.

```
UI components ──command──▶ dispatch() ──▶ NookApi ──▶ adapter: mock (now) │ HTTP (later)
              ◀──state──── app         ◀── queries + events ───┘
```

## Who owns what

| Front end only (visual) | Back end (data and work) |
|---|---|
| Draft text and the growing box | Sessions, messages, workspace |
| Dictation waveform | Whether Claude is running, the queue |
| Opening background activity and diffs | Archived state and restoring |
| Copying the resume command | Model, effort, approval mode |
| Search filter over loaded sessions | Running dictation and settings |

## Queries

| Method | HTTP (local server) | Returns |
|---|---|---|
| `getWorkspace()` | `GET /api/workspace` | `Workspace`: name, path, colour, model choice |
| `listSessions()` | `GET /api/sessions` | `SessionSummary[]`: id, title, state, updatedAt |
| `getSession(id)` | `GET /api/sessions/:id` | `SessionDetail`: summary, messages, run state, resume command |

## Commands

Sent with `send(command)`, as `POST /api/commands` with the command as JSON. Every
command answers `{ "ok": true }` or `{ "ok": false, "error": "…" }`; the effect
arrives as an event.

| Command | Sent by (Figma element, HTA step) | Back end does |
|---|---|---|
| `session.create { sessionId, text }` | Composer, Send on a new chat (HTA 1, 4.3) | `claude -p --session-id <id>` in the workspace folder; the front end picks the UUID, so it can open the chat at once |
| `message.send { sessionId, text }` | Composer, Send (HTA 1, 3.4) | `claude -p --resume <id>` |
| `run.stop { sessionId }` | Composer button, Stop (HTA 1, 3.6) | Interrupts the run; what was written so far stays |
| `approval.answer { sessionId, approvalId, allow }` | Approval card, Allow or Deny (#9) | Lets Claude Code use the tool, or tells it the user declined |
| `message.queue { sessionId, text }` | Composer button, Queue (#19) | Holds the message until the run ends |
| `queue.sendNow { sessionId, queuedId }` | Queued, Send now (#19) | Interrupts and sends it |
| `queue.drop { sessionId, queuedId }` | Queued, × (#19) | Removes it from the queue |
| `session.restore { sessionId }` | Composer, Archived, Restore (HTA 2, 4.1) | Copies the backup back for Claude Code (#11, #17) |
| `model.change { choice }` | Model picker (#18) | Uses it from the next message |
| `dictation.start` / `dictation.stop { send }` | Composer button, Mic and Stop dictation (#20) | Local speech-to-text |
| `actions.open` | Composer button, Plus | Not defined yet |
| `settings.open` | Sidebar footer, gear | Not defined yet |

## Events

`GET /api/events` (server-sent events), one JSON object per message:

| Event | When |
|---|---|
| `sessions.changed { sessions }` | A session was added, renamed, changed state or moved |
| `session.changed { session }` | Anything in one session changed: new text, run state, queue |
| `session.reply { sessionId, message }` | Claude is writing: the reply so far, as an assistant message with `streaming: true`. It replaces the message with the same id, or is appended |
| `workspace.changed { workspace }` | Model choice or workspace details changed |

## Security

The server answers only on `127.0.0.1` and only to the nook tab (#8):
the launch link carries a random token, which the server swaps for an `HttpOnly`, `SameSite=Strict` cookie before redirecting to a clean URL.
Every request needs that cookie and nook's own `Host` header; commands also need nook's own `Origin` and `application/json`.
Commands are decoded with `decodeCommand` before anything runs.

## Mock back end

A build with `VITE_NOOK_BACKEND=mock` (`npm run dev` and `build:preview` in `web/`) uses [`mock.ts`](../web/src/api/mock.ts);
`server` talks to the nook server that served the page, or to `VITE_NOOK_API_URL` if set.
There is no default: a build without a valid value stops at startup.
The mock: queries return
the sample data from the Figma prototype, commands are accepted with no effect. The dev panel
(bottom right) lists every command sent and switches scenarios, also via
`?scenario=conversation|running|queued|new-chat|archived|failed`.
