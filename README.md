# nook

A read-only view of your Claude Code sessions, **one folder at a time**.

You work with Claude in the terminal. nook sits next to it in a browser tab and keeps the
overview the terminal loses: every session of the folder, what is running right now, what
Claude read and changed, and the command to jump back into any session. nook never talks to
Claude and never starts it; it only reads the files Claude Code already writes.

![nook: one workspace with its sessions, a conversation with Claude's background activity opened to a diff](docs/images/nook.png)

Words used across the project (running, ended, archived, resume, restore): [`docs/glossary.md`](docs/glossary.md).

## What it shows

| Where | What |
|---|---|
| **Sidebar** | Every session of the folder: running, ended, ended with an error, archived from nook's backup |
| **Session** | The conversation, live while it runs; what Claude read, edited (with diffs) and ran (with output), and which steps were stopped. The details panel (⌘I) has the model, tokens, how long the transcript is kept, the files changed and the prompts to jump to |
| **Dock** | The command that continues the session in your terminal |
| **Instructions** (click the workspace name) | Every `CLAUDE.md`, `AGENTS.md`, rule and memory Claude reads here, in load order, and the ones it skips, with the reason. Checked against what Claude Code recorded in the newest session |
| **Skills and tools** | What fills the context at the start, and which skills, MCP servers, tools and subagents are offered but never used |
| **Permissions** | What the sandbox, rules, auto mode or you stopped, where Claude waited for you, which programs are missing, and the setting that would help |
| **All workspaces** | The same across every folder: in how many workspaces a skill or MCP server is in context, and where you use it. Names and numbers only, no conversations |

## Status

**Alpha.** nook 1.0's interface is built, and the first testers can start: [`docs/alpha.md`](docs/alpha.md) says how to install it, what it reads and keeps, and how to report a problem.
What is still missing for that is in [#83](https://github.com/katonukushi/nook/issues/83).

Progress: [milestones](https://github.com/katonukushi/nook/milestones) and
[issues](https://github.com/katonukushi/nook/issues).

## How it works

```
 terminal                         your machine                         browser tab
┌───────────────┐  writes   ┌──────────────────────────────┐  reads  ┌──────────────────┐
│ claude        │ ────────▶ │ ~/.claude/projects/<folder>/ │ ◀────── │ nook <folder>    │
│ (you work     │           │   <session>.jsonl            │         │ server on        │
│  here)        │           │ ~/.claude/sessions/<pid>.json│         │ 127.0.0.1        │
└───────────────┘           └──────────────────────────────┘         │ + front end      │
        ▲                                                             └────────┬─────────┘
        └──────────────── claude --resume <ID>  (copied from nook) ◀──────────┘
```

- **One workspace is one folder.** nook reads the sessions Claude Code stores for that folder,
  shows which one is **running**, which are **ended**, and which are **archived** (deleted by
  Claude Code's 30-day cleanup but kept in nook's backup).
- **Everything that changes something happens in the terminal:** continue a session with
  `claude --resume <ID>`, bring an archived one back with `nook restore <ID>`. nook shows both
  commands to copy.
- **The front end is "dead" by design:** it draws what the server sends. The contract between
  them is [`contract/src/contract.ts`](contract/src/contract.ts), explained in [`docs/api.md`](docs/api.md).

## Quick start

Tools come from Nix (`flake.nix`), commands from the [`justfile`](justfile):

```
just up [folder]  # nook server on FOLDER (default: this repo) + mock front end
just down         # stop both
just test     # Vitest, or `just test <filter>`
just check    # lint, typecheck, builds: the same as CI
just browsers # the front end in Chromium, WebKit and Firefox, with an accessibility check
just screenshots  # every scenario into web/screenshots/
```

`just up` prints two links: the mock at http://localhost:5173 and the server link with
its token. Try the mock with `?scenario=running`, `archived` or `tools`.

### Install the `nook` command

[`docs/alpha.md`](docs/alpha.md) has it for Nix and for Node. From a clone:

```
nix profile add .            # or run it once: nix run . -- <folder>
nook                         # the current folder, or nook <folder>; prints the link to open
nook restore <ID>            # the command nook shows for an archived session
```

In a Nix configuration, take the flake as an input and add `packages.<system>.nook`.

## Project layout

```
contract/   @nook/contract: API types and runtime decoders, shared by both sides
web/        @nook/web, front end: TypeScript, Preact, Vite
  src/api/    mock and HTTP adapters
  src/core/   the view in the URL, time and number formats
  src/ui/     components, one per Figma element
  scripts/    Cloudflare post-processing, screenshots
docs/       alpha (for testers), glossary, design, api, context, session-format, registry, backup, deploy; headless.md is retired
server/     @nook/server: `nook [folder]`, reads Claude Code's files, Node, no build step, no dependencies
```

## Design

The interface is designed in Figma and the code follows the frozen version **v2 spec
(frozen)**. Every element is a feature, and its variants are its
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

- nook never starts `claude`, never sends anything to Claude, and never writes into Claude
  Code's folders, except `nook restore`, which you run yourself in a terminal.
- Never read, store or forward sign-in tokens.
- Never expose nook beyond `127.0.0.1`.
- Never put "Claude" in the product name.

nook reads Claude Code's files; it is not made by or affiliated with Anthropic.

## Licence

[MIT](LICENSE)
