# nook

A minimal, per-workspace web chat for your local Claude Code sessions.

One folder = one workspace. Open a workspace in a browser tab and you see only
its sessions, its memory and its agents, nothing else. claude.ai stays your main
hub; nook is the small, focused room next to it.

## Idea

- **Workspace = folder.** Each workspace is a directory with its own
  `CLAUDE.md`, `.claude/agents`, skills and session history.
- **Separate memory.** Each workspace gets its own Claude Code config folder,
  so nothing global leaks in (to verify: `CLAUDE_CONFIG_DIR`).
- **Sidebar of sessions.** Past sessions are read from disk and listed as
  inactive. Click one to read the dialog; send a message to resume it.
- **Runs the real thing.** nook starts the unmodified `claude` program
  (`claude -p --resume <id> --output-format stream-json`) and signs in with your
  own subscription through Anthropic's own flow. No token handling, no API proxy.
- **Minimal.** One input box, one chat pane, one sidebar. Early-ChatGPT simple.

## Design

The interface is designed in Figma, and the interface is the spec: each element is a
feature, its states are the behaviour. See [`docs/design.md`](docs/design.md).

- [Figma file](https://www.figma.com/design/0w81gqYYSHGjk6naP4J1sD/nook-wireframes): wireframes, elements, HTA
- [Clickable prototype](https://www.figma.com/proto/0w81gqYYSHGjk6naP4J1sD/nook-wireframes?node-id=10-57&starting-point-node-id=10%3A57)
- [`prototype/index.html`](prototype/index.html): the first static HTML prototype

## Preview deploy

Every push to `main` builds the interface and deploys it to Cloudflare Workers as a static
preview; pull requests get their own preview version. Setup: [`docs/deploy.md`](docs/deploy.md).

## Non-goals

- Replacing claude.ai (artifacts, connectors, settings stay there)
- Exposing Claude as an API for other apps
- Multi-user hosting

## Planned layout

```
nook/
  server/      tiny local server: lists sessions, spawns claude, streams output
  web/         single-page UI: sidebar + chat pane + input
  workspaces/  example workspace folders (gitignored in real use)
```

## Usage (planned)

```
nook ~/workspaces/traveling   # opens http://localhost:<port> for that workspace
```

## Note

nook runs Claude Code; it is not made by or affiliated with Anthropic.
