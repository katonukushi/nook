# Design

nook's interface is designed in Figma. The interface is also the spec: each element is a
feature, and its states are the behaviour the code has to implement.

| | Link |
|---|---|
| Figma file | [nook wireframes](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes) |
| Clickable prototype | [Open prototype](https://www.figma.com/proto/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=10-57&starting-point-node-id=10%3A57) |
| Static HTML prototype | [`prototype/index.html`](../prototype/index.html) |

## Pages in the Figma file

| Page | What it holds |
|---|---|
| [Hi-fi wireframe](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=0-1) | The main screen, 1:1 with the HTML prototype |
| [Lo-fi wireframe](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=2-2) | The same screen in black and white |
| [Hi-fi elements](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=7-26) | Every element as a component, with its states |
| [HTA](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=7-165) | Hierarchical task analyses of the core behaviour |
| [Prototype](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=10-56) | Four clickable screens built from the elements |

## Elements and their states

| Element | States | Meaning | Issue |
|---|---|---|---|
| Status marker | Active · Inactive · Archived · Error | Green: Claude is running. Grey ring: saved on disk; sending resumes it. Amber: only in nook's backup. Terracotta: last run failed. Warm, calm colours on purpose: nothing should feel alarming. | #5, #16 |
| Session row | State × Open | One session in the sidebar; click opens it. Open = shown in the chat pane. | #5, #7 |
| Status tag | Active · Inactive · Archived · Error | The open session's state, in the header. | #7, #16 |
| Background activity | Collapsed (default) · Expanded · Diff | What Claude Code did behind the scenes. Hidden unless you open it. | #15 |
| Message | User · Assistant · Streaming · Error | One turn. Streaming shows a green cursor; Error ends a failed run. | #6, #16 |
| Send button | Disabled · Ready · Stop | Empty box: disabled. Typing: ready. While Claude replies: terracotta Stop ends the run. | #6 |
| Composer | Empty · Typing · Running · Read-only | Where you write. No technical hints (no resume command shown). Read-only for archived chats: asks "Do you want to restore this chat?" with a Restore button. | #6, #17 |
| Copy resume command | Default · Copied | Copies `cd <folder> && claude --resume <id>`. | #7 |
| Sidebar controls | Workspace chip · New chat · Search (Empty, Typing) | Names the folder; starts a session there; filters this workspace only. | #4, #7 |
| Archived banner | — | "Archived chat. Claude Code removed its copy; nook kept this one." | #11, #17 |

## Core behaviour (HTA)

1. **Work on a topic in its own workspace:** open the workspace, find a session, continue it or
   start a new one, check what Claude did (optional), continue in the terminal.
2. **Get back a chat Claude Code deleted:** spot it under Archived, open it, read it, restore it.
3. **Deal with a failed run:** notice the terracotta marker, read the error, see where it stopped, try again.

## Prototype flows

Starts on screen 1. Clicking sidebar entries moves between screens; elements change state in place.

| Screen | Reached by | Try |
|---|---|---|
| 1 Conversation | Lisbon session | Click the activity summary, then the edited file to see its diff. Click the box, Send, Stop. |
| 2 New chat | + New chat | Click the box and Send. |
| 3 Archived chat | Barcelona session | Banner, then answer Restore in the composer. |
| 4 Failed run | Rail passes session | Terracotta marker, failed tag, error note. |

## Colours

Colours, spacing and type live in the Figma variable collection **nook · Light UI** and the `nook/…` text styles. Code should take its tokens from there.

## Keeping Figma and the repo in step

- A change to an element's states in Figma updates the table above in the same pull request,
  and gets an issue labelled `design` if it adds or removes behaviour.
- Issues that implement an element link to its Figma page.
- Figma's own README page links back here.
