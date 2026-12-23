# nook API contract

The front end (`web/`) is deliberately "dead": it draws what the server says and sends nothing back.
nook is read-only, so there are queries and events, but no commands.
Source of truth for the types: [`contract/src/contract.ts`](../contract/src/contract.ts), in the package `@nook/contract`.
Every response is checked at runtime by [`decode.ts`](../contract/src/decode.ts).
The package has no dependencies and no DOM or Node types, so the front end and the server share it.
Change the contract first, then the mock, the HTTP adapter and the server.

```
UI components ◀──state── app ◀── queries + events ── NookApi ◀── adapter: mock │ HTTP
```

## Queries

| Method | HTTP | Returns |
|---|---|---|
| `getWorkspace()` | `GET /api/workspace` | `Workspace`: name, path |
| `listSessions()` | `GET /api/sessions` | `SessionSummary[]`: id, title, state, ended with an error, updatedAt, start folder, headless, status of its process and the step it is at; newest first |
| `getSession(id)` | `GET /api/sessions/:id` | `SessionDetail`: messages, the running process, facts (tokens, model, tool calls), how long it is kept, resume and restore command |
| `getContext()` | `GET /api/context` | `WorkspaceContext`: instruction files, skills and tools, friction ([context.md](context.md)) |
| `getAllWorkspaces()` | `GET /api/workspaces` | `AllWorkspaces`: skills and MCP servers across every folder with sessions, as names, folders and numbers; nothing of a conversation. The first look reads every transcript and takes seconds |
| `search(query)` | `GET /api/search?q=` | `SearchHit[]`: sessions with every word in one message, with the words around the match |
| `getSettings()` | `GET /api/settings` | `NookSettings`: where nook reads, backup, Claude Code's cleanup, lines nook did not understand |

## Events

`GET /api/events` (server-sent events), one JSON object per message:

| Event | When |
|---|---|
| `sessions.changed { sessions }` | A session appeared, changed its title or state, or moved |
| `session.changed { id }` | Something in this session changed |

`session.changed` carries only the id: the front end reads the session again if it is open.
After a lost connection the front end reads everything on screen again, because events in between are gone.
While a browser is connected the server looks for changes every 0.7 seconds, otherwise every 30 seconds for the backup.

## Security

The server answers only on `127.0.0.1` and only to the nook tab (#8):
the launch link carries a random token, which the server swaps for an `HttpOnly`, `SameSite=Strict` cookie before redirecting to a clean URL.
Every request needs that cookie and nook's own `Host` header.
Only `GET` and `HEAD` are answered.

## Mock back end

A build with `VITE_NOOK_BACKEND=mock` (`npm run dev` and `build:preview` in `web/`) uses [`mock.ts`](../web/src/api/mock.ts);
`server` talks to the nook server that served the page, or to `VITE_NOOK_API_URL` if set.
There is no default: a build without a valid value stops at startup.
The mock returns the sample data from the Figma files.
Its scenarios show every state, also via `?scenario=running|ended|failed|archived|many|empty|instructions|tools|permissions|settings`.
