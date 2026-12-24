# Design

> **The target is [nook 1.0](design-1.0.md)**, the finished and frozen design. The code shows it. This page lists its elements and states, and how the design got there.

nook's interface is designed in Figma. The interface is also the spec: each element is a
feature, and its states are the behaviour the code has to implement.

| | Link |
|---|---|
| Figma file | [nook wireframes](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes) |
| Clickable prototype | [Open prototype](https://www.figma.com/proto/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=10-57&starting-point-node-id=10%3A57) |
| Front end (code) | [`web/`](../web/), nook 1.0 (#64). Tokens in `web/src/styles/tokens.css` |
| Words | [`glossary.md`](glossary.md): every state and action below uses its terms |

## Versions in the Figma file

| Version | What it is |
|---|---|
| v1 spec (frozen) | nook as a chat client: composer, queue, model picker (tag `design-v1`) |
| v1.1 code sync | Figma brought up to the code on main: approval card, empty and loading states, notes on #33 |
| **v2 spec (frozen)** | nook as a read-only viewer ([#39](https://github.com/katonukushi/nook/issues/39)): the spec before 1.0 |

## Pages in the Figma file

| Page | What it holds |
|---|---|
| [Hi-fi wireframe](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=0-1) | The main screen, built from the elements; identical to prototype screen 1 |
| [Lo-fi wireframe](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=2-2) | The same screen in black and white |
| [Hi-fi elements](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=7-26) | Every element as a component, with its states |
| [HTA](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=7-165) | Hierarchical task analyses of the core behaviour |
| [Prototype](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=10-56) | Four clickable screens built from the elements |

## Elements and their states

| Element | States | Meaning | Issue |
|---|---|---|---|
| State dot (1.0) | Running · Waiting · Problem | Green: Claude works. Amber: Claude waits for you, because it asks something or is done. Red: the last reply was an API error. Any other session has no dot. The word is always next to it. | #38, #16, #64 |
| Session row (1.0) | State × Open | One session in the sidebar, title first, the state or the subfolder on a second line, in the groups Running, Earlier (ended, with or without an error) and Archived from backup. Click to read it. | #5, #7 |
| Toolbar (1.0) | Session · Page | 52 px, never scrolls. The title and one line of facts: "Ended yesterday at 18:40 · 38 min · 1 prompt". On the right the button for the details. | #7, #16, #64 |
| Activity (1.0) | Closed (default) · Open · Diff · Output | What Claude did between two messages, as one line: "Read 1 file, edited 1, ran 2 commands", and in red how many steps were stopped. Open: one line per step, the reason under a stopped one. | #15, #50 |
| Prompt (1.0) | Default · Cut | What you typed, as the heading of what followed, with its time in the margin (the date in the tooltip). It stays on top while you read the reply. Longer than six lines: cut, with "Show all". | #64 |
| Reply (1.0) | Done · Live | Markdown. Live: the last line says what Claude does right now. The pane opens at the newest message and follows new ones unless you scroll up. | #32, #33, #41 |
| New since you last looked (1.0) | — | A line above the first message you have not had on screen yet. nook remembers the last one per session, in the browser. | #64 |
| Notice (1.0) | Neutral · Problem | One thing worth knowing and what to do about it. An API error: "Resume the session in your terminal to try again." | #16 |
| Dock (1.0) | Ended · Copied · Archived · Running · Waits for you | How to carry on in the terminal, floating over the conversation. Ended: the resume command. Archived: `nook restore <ID>`; Copy takes the resume command too. Enter copies. Running: no command, but the pid and since when. Commands wrap; the session ID never breaks across lines. | #7, #17, #40, #64 |
| Copy button (1.0) | Default · Copied | Primary in the dock, Secondary elsewhere. Copied returns to Default after 1.5 s. | #7 |
| Sidebar top (1.0) | Workspace · Search · Context | The workspace with its letter mark and path (a click copies it); Search opens the palette; Context with the number of hints. No New chat: sessions start in the terminal. | #4, #7 |
| Palette (1.0) | Empty · Results · Copied · Nothing found · Search failed | ⌘K or Search. Sessions by title and folder, then words inside conversations (#11), places, commands to copy. ↑ ↓ and Enter, Esc closes. A new feature adds a row in `app.tsx`. | #64 |
| Narrow window (1.0) | Under 960 px | The sidebar opens over the page with a button in the toolbar; Esc, a click outside or a choice closes it. The toolbar keeps the first fact, tables the first and last column, Context shows the open file under the list. | #64 |
| Settings (1.0) | Default · Hover · Selected | A row pinned to the bottom of the sidebar. | #48, #51 |
| Empty and loading | No sessions yet · No match · Loading · Back end unreachable | "No sessions yet. Run claude in this folder and its sessions appear here." / "No sessions match." / "Loading…" / the server error in terracotta. | #7 |

### Built from the explorations, not in the frozen spec yet

| Element | From | In the code |
|---|---|---|
| Context: Instructions (1.0) | X1, X2 (#47) | Files grouped by when Claude reads them, the open file on the right. Below the list the "Checked" line and the setting Project instructions, not in Figma |
| Context: Skills and tools (1.0) | X6 (#53) | A notice for idle MCP servers and one for idle skills; the four largest parts of the context, the rest as one; tables without boxes, folded after eight rows |
| Context: Permissions (1.0) | #64 | One table per cause. A click on what Claude wanted shows the setting for it under the table |
| Context: All workspaces (1.0) | [Screen 19](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=118-3074) (#53) | One table for MCP servers and one for skills, used nowhere first. The matrix of X7 does not fit next to a terminal, so the folders are a column. While the first look runs, one line says so |
| Details panel (1.0) | Closed · Open | Button in the toolbar, ⌘I, Esc closes. Facts, how long the transcript and the copy are kept (#10), files changed with Edit or Write, and the prompts to jump to. Under 960 px it lies over the page. | #49, #64 |
| Settings (1.0) | X3 (#48) | One column of rows. A notice and a table when Claude Code deletes sessions within a week (#10), not in Figma. Also the backup folder, the project folder, and a summary to copy when nook skipped lines |
| Commands with output | X5 (#50) | Without the duration |

The rows marked 1.0 follow [design-1.0.md](design-1.0.md) already, the others follow with #64.

Retired in v2: composer, composer buttons, model picker, approval card, New chat button, the copy button in the header.

## Core behaviour (HTA)

1. **Pick up a session where you left off:** open the workspace, find the session, read what happened
   (activity and diffs when you want them), copy the resume command, continue in the terminal.
2. **Get back a session Claude Code deleted:** spot it under Archived from backup, read it, copy
   `nook restore` and the resume command, run them in the terminal.
3. **Understand a run that ended with an error:** notice the terracotta marker, read the error, see where it
   stopped, resume in the terminal to try again.
4. **Keep an eye on a running session:** find it under Running, follow new messages and activity live,
   act in the terminal; when it ends it moves to Earlier.

## Prototype flows

Starts on screen 1. Clicking sidebar entries moves between screens; elements change state in place.

| Screen | Reached by | Try |
|---|---|---|
| 1 Running session | Lisbon session | The reply is still streaming; the dock points to the terminal. Open the activity, then the edited file's diff. |
| 2 Ended session | Packing list session | Copy the resume command. |
| 3 Archived session | Barcelona session | The dock shows `nook restore` and the resume command. |
| 4 Ended with an error | Rail passes session | Terracotta marker, failed tag, error note, resume command. |

## Colours

Colours, spacing and type are those of nook 1.0, light and dark: [design-1.0.md](design-1.0.md#colour).
Code takes its tokens from there; the older collection **nook · Light UI** is history.

## Keeping Figma and the repo in step

- A change to an element's states in Figma updates the table above in the same pull request,
  and gets an issue labelled `design` if it adds or removes behaviour.
- Issues that implement an element link to its Figma page.
- Figma's own README page links back here.
