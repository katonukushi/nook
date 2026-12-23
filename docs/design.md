# Design

> **The target is [nook 1.0](design-1.0.md)**, the finished and frozen design. This page describes v2, which the code still shows until the move to 1.0 is done.

nook's interface is designed in Figma. The interface is also the spec: each element is a
feature, and its states are the behaviour the code has to implement.

| | Link |
|---|---|
| Figma file | [nook wireframes](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes) |
| Clickable prototype | [Open prototype](https://www.figma.com/proto/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=10-57&starting-point-node-id=10%3A57) |
| Front end (code) | [`web/`](../web/), layout from **v2 spec (frozen)**, moving to nook 1.0 (#64). Tokens of 1.0 in `web/src/styles/tokens.css` |
| Words | [`glossary.md`](glossary.md): every state and action below uses its terms |

## Versions in the Figma file

| Version | What it is |
|---|---|
| v1 spec (frozen) | nook as a chat client: composer, queue, model picker (tag `design-v1`) |
| v1.1 code sync | Figma brought up to the code on main: approval card, empty and loading states, notes on #33 |
| **v2 spec (frozen)** | nook as a read-only viewer ([#39](https://github.com/katonukushi/nook/issues/39)): the current spec |

## Pages in the Figma file

| Page | What it holds |
|---|---|
| [Hi-fi wireframe](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=0-1) | The main screen, built from the elements; identical to prototype screen 1 |
| [Lo-fi wireframe](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=2-2) | The same screen in black and white |
| [Hi-fi elements](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=7-26) | Every element as a component, with its states |
| [HTA](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=7-165) | Hierarchical task analyses of the core behaviour |
| [Prototype](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=10-56) | Four clickable screens built from the elements |

## Elements and their states (v2)

| Element | States | Meaning | Issue |
|---|---|---|---|
| Status marker | Running · Ended · Archived · Ended with error | Green dot: a `claude` process has the session open. Grey ring: the transcript is on disk; `claude --resume` continues it. Dark grey square: only in nook's backup. Terracotta: the last reply was an API error. Warm, calm colours: nothing should feel alarming. | #38, #16 |
| Session row | State × Open | One session in the sidebar, in the groups Running, Earlier (ended, with or without an error) and Archived from backup. Click to read it. | #5, #7 |
| Status tag | Running · Ended · Archived · Ended with error | The open session's state next to its title: `running`, `ended`, `archived`, `failed`. | #7, #16 |
| Background activity | Collapsed (default) · Expanded · Diff | What Claude Code did behind the scenes. Hidden unless you open it. | #15 |
| Message | User · Assistant · Streaming · Error | One message. Streaming: a running session's reply still arriving (live view). Error: "Resume the session in your terminal to try again." The pane opens at the newest message and follows new ones unless you scroll up. | #41, #16, #33 |
| Command bar | Ended · Copied · Running · Archived | Replaces the composer, at the bottom of the pane. Ended: the resume command with Copy. Running: no command, "Running in a terminal. Continue it there." Archived: `nook restore <ID>` and the resume command, copied together. Commands wrap; the session ID never breaks across lines. | #7, #17, #40 |
| Copy button | Default · Copied | Inside the command bar; Copied returns to Default after 1.5 s. | #7 |
| Sidebar controls | Workspace chip · Search (Empty, Typing) | The chip shows only the workspace name (the folder path is in the footer); search filters this workspace by title and folder, then lists matches inside conversations under "In conversations" (#11, needs a frame in Figma). No New chat: sessions start in the terminal. | #4, #7 |
| Sidebar footer | — | Pinned to the bottom of the sidebar: nook, the workspace's folder path (a click copies it) and the gear, which opens the settings. | #7, #51 |
| Empty and loading | No sessions yet · No match · Loading · Back end unreachable | "No sessions yet. Run claude in this folder and its sessions appear here." / "No sessions match." / "Loading…" / the server error in terracotta. | #7 |

### Built from the explorations, not in the frozen spec yet

| Element | From | In the code |
|---|---|---|
| Workspace context: Instructions | X1, X2 (#47) | As drawn, plus the "Checked" line |
| Workspace context: Skills & tools | X6 (#53) | "Offered in" replaces "Who starts it"; "What fills the context at the start" is new |
| Workspace context: Permissions & sandbox | new | Same style as X6; needs a frame in Figma |
| Session details | X4, X5 (#49) | Opened by the status tag; without the cleanup date (#10) |
| Settings | X3 (#48) | Resume command as flags with a preview. Without "Keep backups", "Next to go" (#10) and "Claude Code's notes"; the health summary is copied, there is no `nook report` |
| Commands with output | X5 (#50) | Without the duration |

The sidebar's grey and its edge are plain colours in the v2 frames: they should become variables in Figma.
Times under an hour show minutes ("12 min"), where v2 shows "now".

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
| 1 Running session | Lisbon session | The reply is still streaming; the command bar points to the terminal. Open the activity, then the edited file's diff. |
| 2 Ended session | Packing list session | Copy the resume command. |
| 3 Archived session | Barcelona session | The command bar shows `nook restore` and the resume command. |
| 4 Ended with an error | Rail passes session | Terracotta marker, failed tag, error note, resume command. |

## Colours

Colours, spacing and type are those of nook 1.0, light and dark: [design-1.0.md](design-1.0.md#colour).
Code takes its tokens from there; the older collection **nook · Light UI** is history.

## Keeping Figma and the repo in step

- A change to an element's states in Figma updates the table above in the same pull request,
  and gets an issue labelled `design` if it adds or removes behaviour.
- Issues that implement an element link to its Figma page.
- Figma's own README page links back here.
