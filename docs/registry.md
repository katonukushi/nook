# Running sessions

How nook knows which sessions are running (#38).
Observed with Claude Code 2.1.357 on macOS.
The files are internal to Claude Code and can change.

Every `claude` process writes `<config>/sessions/<pid>.json` and removes it when it ends normally.
Headless runs (`claude -p`) do this too.

| Field | Meaning | nook |
|---|---|---|
| `sessionId`, `pid`, `cwd` | Which session, which process, where it started | shown in the details |
| `status` | `busy`: Claude is working; `waiting`: it asks for a permission or an answer; `idle`: it is done and waits for you | shown in the details, as the cursor under the last message, and in the title of a browser tab you are not looking at (#57) |
| `startedAt` | Milliseconds since 1970 | shown in the details |
| `procStart` | Start time of the process in UTC, as `ps -o lstart` prints it | see below |

After a crash the file can stay, and its pid can later belong to another program.
So nook asks the system whether the process exists, and compares its start time with `procStart`.
Only when both are known and differ is the session treated as ended.

The `.key` files in the same folder are not read.

What happens to the file, tried with an idle session in a terminal:

| Event | File |
|---|---|
| `/clear` | stays, with the id of the new session |
| `/exit` | removed |
| Terminal closed | removed |
| `kill -9` | stays, still `idle`; the process is gone, so nook shows the session as ended. It was gone after the next `claude` had started |

Not tested: `/resume` inside a running session.
During a real permission prompt the file said `waiting`, with a field `waitingFor` that nook does not read yet; after the prompt was refused it said `idle`.
Tried in a terminal with a Bash command that no rule allowed.
