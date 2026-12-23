# Running Claude Code headless (retired)

> nook is a read-only viewer since #40 and never starts `claude`.
> The code this page describes is gone; the findings stay, because they were expensive to get.

How nook runs the unmodified `claude` for a chat (#3), the ground work for sending messages (#6) and approvals (#9).
Observed with Claude Code 2.1.353; the scripts below ran against a throwaway folder.

## One process per running chat

```sh
claude -p --input-format stream-json --output-format stream-json --verbose \
  --include-partial-messages --permission-prompt-tool stdio \
  --model <model> --effort <low|medium|high> --permission-mode <mode> \
  --session-id <new uuid>   # a new chat
  --resume <session id>     # an existing chat
```

- The process runs in the workspace folder (`cwd`), so the session lands in that folder's project directory ([session-format.md](session-format.md)).
- **nook picks the id of a new chat** with `--session-id`, so it knows the id before Claude Code answers.
  The `system/init` event repeats it.
- **One process serves many turns.**
  Every line written to stdin is a message: `{"type":"user","message":{"role":"user","content":"…"}}`.
  Each turn ends with a `result` event; the process stays up until stdin is closed.
- Resuming keeps the session id: there is no fork unless `--fork-session` is passed.
- **nook starts one process per turn** ([`server/src/runs/turn.ts`](../server/src/runs/turn.ts)) and closes stdin after the `result`, so a chat holds no process while nobody is writing.
  Every turn after the first resumes the session; with 0.3 s to `init`, a warm process would save little and add state to keep in sync.
- A short reply with Haiku took 0.3 s to `init`, 1.6 s to the first token and 2.4 s to exit.
- The process loads the user's own settings, hooks, plugins and MCP servers, exactly like `claude` in a terminal.
  That is the point of running it unmodified, and the hooks show up as `system/hook_*` events.

## What comes out

Every stdout line is one JSON event with a `type` (and often a `subtype`):

| Event | Meaning | nook |
|---|---|---|
| `system/init` | Session id, `cwd`, model, permission mode, tools; once per turn | confirms the run started |
| `system/status`, `system/hook_started`, `system/hook_response` | Progress and hooks | ignored |
| `stream_event` | Raw API stream: `message_start`, `content_block_start`, `content_block_delta` (`text_delta`, `thinking_delta`, `input_json_delta`), `content_block_stop`, `message_delta`, `message_stop` | `text_delta` streams the reply |
| `assistant` | One finished content block, same shape as in the session file, with `parent_tool_use_id` for subagents | finished text and tool steps |
| `user` | A tool result | ends a tool step |
| `control_request` | Claude Code asks the host something, see below | approvals |
| `control_response` | Answer to a request nook sent | |
| `rate_limit_event` | Plan limits | ignored for now |
| `result` | End of the turn: `subtype` `success` or `error_during_execution`, `is_error`, `result` text, `terminal_reason`, `permission_denials`, usage and cost | run is idle again |

The session file is written while the turn runs, so after a turn nook can read the session from disk exactly like a terminal session.
The stream only needs to cover what is not on disk yet: the reply that is being written.

## Approvals

- With `--permission-prompt-tool stdio`, a tool that needs approval becomes a request on stdout:

  ```json
  {"type":"control_request","request_id":"84bc…","request":{"subtype":"can_use_tool","tool_name":"Write","input":{"file_path":"/…/plan.txt","content":"Lisbon"},"description":"plan.txt","permission_suggestions":[{"type":"setMode","mode":"acceptEdits","destination":"session"}],"tool_use_id":"toolu_…"}}
  ```

  The host answers on stdin, and Claude Code waits until it does:

  ```json
  {"type":"control_response","response":{"subtype":"success","request_id":"84bc…","response":{"behavior":"allow","updatedInput":{"file_path":"/…/plan.txt","content":"Lisbon"}}}}
  {"type":"control_response","response":{"subtype":"success","request_id":"84bc…","response":{"behavior":"deny","message":"The user declined this in nook."}}}
  ```

- **Without** `--permission-prompt-tool stdio`, nothing reaches the host: the tool is denied automatically, Claude explains that it was blocked, and the `result` lists it in `permission_denials`.
- A denied tool's result in the session file has `is_error: true`, so nook can show the step as blocked.
- The permission mode decides what asks at all.
  `acceptEdits` approves edits **and** simple file commands such as `rm` inside the folder without asking; `default` asks for both.
  nook's **Ask** maps to `default` and **Auto** to Claude Code's own `auto` mode.
- The user's allow and deny rules from their settings apply first, as in the terminal.

## Controlling a running process

The host sends its own `control_request` lines; each gets a `control_response` with the same `request_id`.

| Request | Effect |
|---|---|
| `{"subtype":"interrupt"}` | Stops the reply; the turn ends with `result/error_during_execution`, `terminal_reason: "aborted_streaming"`, and the process stays up for the next message |
| `{"subtype":"set_model","model":"sonnet"}` | Next turn uses that model; answers with the full model id |
| `{"subtype":"set_permission_mode","mode":"acceptEdits"}` | Changes the permission mode |

After an interrupt Claude Code writes the partial reply and a user line `[Request interrupted by user]` to the session; nook hides that marker.

## Sample host

The smallest host that sends a message, answers approvals and prints the reply as it streams (Node, no dependencies):

```js
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";

const child = spawn("claude", ["-p", "--input-format", "stream-json", "--output-format", "stream-json",
  "--verbose", "--include-partial-messages", "--permission-prompt-tool", "stdio",
  "--model", "haiku", "--session-id", randomUUID()], { cwd: process.argv[2], stdio: ["pipe", "pipe", "inherit"] });
const send = (event) => child.stdin.write(JSON.stringify(event) + "\n");

send({ type: "user", message: { role: "user", content: process.argv[3] } });
createInterface({ input: child.stdout }).on("line", (line) => {
  const event = JSON.parse(line);
  if (event.type === "stream_event" && event.event.delta?.type === "text_delta") process.stdout.write(event.event.delta.text);
  if (event.type === "control_request" && event.request.subtype === "can_use_tool") {
    const allow = event.request.tool_name === "Read";
    send({ type: "control_response", response: { subtype: "success", request_id: event.request_id,
      response: allow ? { behavior: "allow", updatedInput: event.request.input } : { behavior: "deny", message: "Not allowed here." } } });
  }
  if (event.type === "result") child.stdin.end();
});
```

`node host.mjs <folder> "<prompt>"` runs one turn; it allows reads and denies everything else.

## Open

- What Claude Code does when the same session is resumed in a terminal while nook runs it: nook should not resume a session another process is writing.
- How the stream reports subagents beyond `parent_tool_use_id`.
