# nook

A minimal web chat for your local Claude Code sessions, with **one workspace per folder**.

Open a workspace in its own browser tab and you see only that folder's sessions, memory
and agents, nothing else. claude.ai stays your main hub; nook is the small, focused room
next to it, running on your own Claude subscription through the official `claude` program.

![nook: one workspace with its sessions, a conversation with Claude's background activity opened to a diff, and the composer](docs/images/nook.png)

## Status

| Milestone | State |
|---|---|
| **M1 · Interface**: design in Figma, front end, deploy pipeline | ✅ done |
| **M0 · Spikes**: how Claude Code stores sessions, isolation, headless mode | session format and headless mode done ([sessions](docs/session-format.md), [headless](docs/headless.md)) |
| **M2 · Local server**: the back end that makes the interface live | started: `nook <folder>` shows the folder's sessions and runs `claude` in them, with approvals in the chat (#4, #5, #6, #8, #9) |
| M3 · Separate workspaces, M4 · Nice to have | later |

The front end runs against a **mock back end** with sample data (every screen and state
from the design), or against the **nook server**, which shows the sessions of one folder and runs the unmodified `claude` in them (#6).
Progress: [milestones](https://github.com/katonukushi/nook/milestones) and
[issues](https://github.com/katonukushi/nook/issues).

## How it works

```
 browser tab (one per workspace)                 your machine
┌──────────────────────────────┐   commands    ┌────────────────────────────┐
│ web/  front end              │ ────────────▶ │ server/  nook server       │
│ draws state, forwards every  │               │ runs the unmodified        │
│ action through dispatch()    │ ◀──────────── │ `claude` in the folder,    │
└──────────────────────────────┘ queries+events│ reads its session files    │
                                               └────────────────────────────┘
```

- **The front end is "dead" by design.** It shows what the back end sends and turns every
  click that asks for work into a typed command. Only visual things (typing, the
  dictation waveform, opening a diff) stay in the browser.
- **The contract is written down:** 3 queries, 12 commands, 3 events, in
  [`contract/src/contract.ts`](contract/src/contract.ts) and [`docs/api.md`](docs/api.md).
  Front end and server share it as the package `@nook/contract`.
- **A workspace is a folder.** Claude Code already stores sessions per folder; nook adds a
  backup so they survive Claude Code's 30-day cleanup.

## Quick start

Tools come from Nix (`flake.nix`), commands from the [`justfile`](justfile):

```
just up [folder]  # nook server on FOLDER (default: this repo) + mock front end
just down         # stop both
just test     # Vitest, or `just test <filter>`
just check    # lint, typecheck, builds: the same as CI
just screenshots  # every scenario into web/screenshots/
```

`just up` prints two links: the mock at http://localhost:5173 and the server link with
its token. Try the mock with `?scenario=running`, `queued`, `archived`, `failed` or `new-chat`, and open the
**Mock back end** panel (top right) to see the commands the front end sends.

## Project layout

```
contract/   @nook/contract: API types and runtime decoders, shared by both sides
web/        @nook/web, front end: TypeScript, Preact, Vite
  src/api/    mock and HTTP adapters
  src/core/   dispatch() and helpers
  src/ui/     components, one per Figma element
  scripts/    Cloudflare post-processing, screenshots
docs/       design.md, api.md, deploy.md, session-format.md, headless.md, images
server/     @nook/server: `nook <folder>`, Node, no build step, no dependencies
```

## Design

The interface is designed in Figma and the code follows the frozen version **v1 spec
(frozen)**, tagged `design-v1` here. Every element is a feature, and its variants are its
states. Colours and type are generated from the Figma variables into
[`tokens.css`](web/src/styles/tokens.css).

- [Figma file](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes): wireframes, elements, task analysis
- [Clickable Figma prototype](https://www.figma.com/proto/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=10-57&starting-point-node-id=10%3A57)
- [`docs/design.md`](docs/design.md): every element, its states and its issue

## Code quality

Strong types, no workarounds. TypeScript runs at its strictest settings, and ESLint
forbids `any`, type assertions, non-null assertions, `@ts-ignore` and inline disables.
Data from the network is decoded field by field before the app uses it.

## Deploy

Two pipelines.
The **front end** one runs when `web/` or `contract/` change: Cloudflare Workers Builds
deploys the front end with the mock back end (branches get a preview behind Cloudflare
Access), and CI saves screenshots of every scenario.
The **full stack** one runs on every change and gates `main`: `just check` and `just test`.
The nook server is never deployed: it runs next to Claude Code on your machine.
Details: [`docs/deploy.md`](docs/deploy.md).

## Ground rules

- Always run the unmodified `claude` program, signed in with your own subscription.
- Never read, store or forward sign-in tokens.
- Never expose nook as an API for other apps.
- Never put "Claude" in the product name.

nook runs Claude Code; it is not made by or affiliated with Anthropic.

## Licence

[MIT](LICENSE)
