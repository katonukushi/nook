# nook 1.0: the finished design

Frozen in Figma as version **nook 1.0 (frozen)**. The window does not change any more; features are added to it.

| Page | What it is for |
|---|---|
| [Main window](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=102-47) | 19 finished screens: sessions, Context, Settings, palette, 720 px next to the terminal, dark. Press Play |
| [Templates and rules](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=102-48) | Where a new feature goes, and five templates to copy |
| [Elements](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=102-49) | Every element with its states, colours and type |

## Where a new feature goes

Ask in this order. The first yes is the answer.

| Question | Place |
|---|---|
| 1. Is it something you do? | **Palette** (⌘K): add a row. A button too only if you need it in most sessions |
| 2. Is it part of what happened? | **Conversation**: a kind of step, a marker line or a block, quiet until opened |
| 3. Is it a fact about the open session? | **Details panel**: a fact or a section, never navigation |
| 4. Is it about the whole workspace? | **Context**: a tab, up to four; then a section inside a tab |
| 5. Does it change how nook behaves? | **Settings**: one row |
| None of these | It probably does not belong in nook: collect it in #52 |

A feature never gets a new kind of window.

## What stays fixed

- **Colour** means state: green running, amber waiting, red problem. An ended session has no dot. A state always has a word next to it.
- **One main action** per screen, in the dock. **Floating** only: dock, palette, and the sidebar in a narrow window.
- **A session reads like a log**, not a chat: time in the margin, your prompt as the heading, the reply under it, Claude's steps as one line.
- **At most two notices** on a screen, each with something to do.
- **Sizes**: sidebar 280, details 320, toolbar 52, text column 720 (56 margin + 664 text), tables up to 1040, settings 680. Space 4, 8, 12, 16, 24, 32, 48. Radius 6 controls, 10 blocks, 14 floating.
- **Under 960 px** the sidebar hides behind a button, details open over the page, tables keep the first and last column, the dock stays.
- **Commands are never cut**; the session ID stays in one piece.
- **Motion** 150 ms, only to show where something came from; none with reduced motion.
- **Keyboard**: ⌘K palette, ↑ ↓ sessions, ⌘I details, Enter copies the dock's command, Esc closes. 2 px focus ring on every control.

## Colour

CSS name = Figma variable with `/` for the first `-`. Light and dark follow the system. Every text colour reaches 4.5 : 1 on every surface it is used on.

| Token | Light | Dark | For |
|---|---|---|---|
| `--surface-window` | `#FFFFFF` | `#171717` | The reading surface |
| `--surface-sidebar` | `#F6F6F5` | `#111111` | Sidebar and details panel |
| `--surface-inset` | `#F2F2F0` | `#202020` | Code, diffs, neutral notices |
| `--surface-selected` | `#E7E7E4` | `#2B2B2A` | Selected row, pressed control |
| `--surface-hover` | `#EFEFED` | `#1F1F1E` | Row under the pointer |
| `--surface-floating` | `#FFFFFF` | `#242424` | Dock and palette |
| `--text-primary` | `#1A1A19` | `#EDEDEB` | What you read |
| `--text-secondary` | `#5C5C58` | `#ABABA7` | What explains it |
| `--text-tertiary` | `#686864` | `#9A9A96` | Times, counts, hints |
| `--line-subtle` | `#E8E8E5` | `#292928` | Dividers |
| `--line-strong` | `#D2D2CE` | `#40403E` | Edges of fields and floating surfaces |
| `--action-fill` | `#1A1A19` | `#EDEDEB` | The one main action |
| `--action-text` | `#FFFFFF` | `#171717` | Text on it |
| `--state-running` | `#1B6E45` | `#4CC38A` | Running, added, copied |
| `--state-running-tint` | `#E9F4EE` | `#152A20` | Behind added lines |
| `--state-waiting` | `#855300` | `#E0A33E` | Claude waits for you |
| `--state-waiting-tint` | `#FBF1DE` | `#2C2314` | Behind a waiting notice |
| `--state-problem` | `#B03418` | `#F28468` | Failed, stopped, removed, not read |
| `--state-problem-tint` | `#FCEDE8` | `#321C16` | Behind a problem notice and removed lines |

## Type

| Style | Font | Size / line | For |
|---|---|---|---|
| Heading | Inter 600 | 18 / 26 | Headings inside a reply |
| Title | Inter 600 | 15 / 20 | Window title, section titles |
| Reading | Inter 400 | 15 / 24 | Claude's replies |
| Reading strong | Inter 600 | 15 / 24 | Your prompts |
| Interface | Inter 400 | 13 / 18 | Everything around the conversation |
| Interface strong | Inter 500 | 13 / 18 | Selected rows, buttons, setting names |
| Caption | Inter 400 | 12 / 16 | Times, counts, second lines |
| Code | Roboto Mono 400 | 12 / 20 | Names on disk, commands, output |

Numbers in tables and times use tabular figures (`font-variant-numeric: tabular-nums`).

## Before a feature is done

1. It uses only existing elements, or adds one on the Elements page first, with all its states.
2. It works at 1440 and 720 px, light and dark, empty and full.
3. It has a palette row if you can do it or go there.
4. Its words are in the [glossary](glossary.md), its element is in the docs, its issue links to the frame.
