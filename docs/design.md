# Design

nook's interface is designed in Figma. The interface is also the spec: each element is a
feature, and its states are the behaviour the code has to implement.

| | Link |
|---|---|
| Figma file | [nook wireframes](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes) |
| Clickable prototype | [Open prototype](https://www.figma.com/proto/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=10-57&starting-point-node-id=10%3A57) |
| Front end (code) | [`web/`](../web/), built from the frozen Figma version **v1 spec (frozen)**; tokens in `web/src/styles/tokens.css` |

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
| Status marker | Active · Inactive · Archived · Error | Green: the session is active (the whole session, not only while Claude is replying). Grey ring: saved on disk; sending resumes it. Dark grey square: only in nook's backup. Terracotta: last run failed. Warm, calm colours on purpose: nothing should feel alarming. | #5, #16 |
| Session row | State × Open | One session in the sidebar; click opens it. Open = shown in the chat pane. | #5, #7 |
| Status tag | Active · Inactive · Archived · Error | The open session's state, in the header. | #7, #16 |
| Background activity | Collapsed (default) · Expanded · Diff | What Claude Code did behind the scenes. Hidden unless you open it. | #15 |
| Message | User · Assistant · Streaming · Error | One turn. Streaming shows a green cursor; Error ends a failed run. | #6, #16 |
| Composer button | Plus · Mic · Send · Stop · Stop dictation · Queue | Icon buttons inside the composer. Plus holds more actions (not defined yet). Stop ends a run. Queue lines up a message while Claude works. | #18, #19 |
| Composer | Empty · Typing · Dictating · Running · Running, typing · Queued · Archived | Where you write; the box grows with the text. While Claude runs you can write ahead and queue, send now or drop. Archived shows no box, only Restore. No technical hints. | #6, #17, #18, #19, #20 |
| Approval card | Waiting · Answered | Claude wants to edit a file or run a command in Ask mode: what and where, with Deny and Allow. Answered disables both buttons until the run moves on. Not in Figma v1 yet. | #9, #35 |
| Model picker | — | Under the composer: model, effort and approval mode for the next message. | #18, #9 |
| Copy resume command | Default · Copied | Copies `cd <folder> && claude --resume <id>`. | #7 |
| Sidebar controls | Workspace chip · New chat · Search (Empty, Typing) | The chip shows only the workspace name (the folder path is in the footer). New chat starts a session in that folder; search filters this workspace only. | #4, #7 |
| Sidebar footer | — | Pinned to the bottom of the sidebar: nook, the workspace's folder path, and a settings gear (settings not defined yet). | #7 |

## Core behaviour (HTA)

1. **Work on a topic in its own workspace:** open the workspace, find a session, continue it or
   start a new one, check what Claude did (optional), continue in the terminal.
2. **Get back a chat Claude Code deleted:** spot it under Archived, open it, read it, restore it.
3. **Deal with a failed run:** notice the terracotta marker, read the error, see where it stopped, try again.

## Prototype flows

Starts on screen 1. Clicking sidebar entries moves between screens; elements change state in place.

| Screen | Reached by | Try |
|---|---|---|
| 1 Conversation | Lisbon session | Click the activity summary, then the edited file to see its diff. In the composer: mic to dictate, click the box to type, Send, then write ahead and Queue. |
| 2 New chat | + New chat | Click the box and Send. |
| 3 Archived chat | Barcelona session | The composer is an archived panel; Restore turns it into a normal composer. |
| 4 Failed run | Rail passes session | Terracotta marker, failed tag, error note. |

## Colours

Colours, spacing and type live in the Figma variable collection **nook · Light UI** and the `nook/…` text styles. Code should take its tokens from there.

## Keeping Figma and the repo in step

- A change to an element's states in Figma updates the table above in the same pull request,
  and gets an issue labelled `design` if it adds or removes behaviour.
- Issues that implement an element link to its Figma page.
- Figma's own README page links back here.
