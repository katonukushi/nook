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

Cloudflare Workers Builds deploys the interface as a static preview on every push to `main`;
other branches get their own preview URL. Setup: [`docs/deploy.md`](docs/deploy.md).

## Non-goals

- Replacing claude.ai (artifacts, connectors, settings stay there)
- Exposing Claude as an API for other apps
- Multi-user hosting

## Layout

```
nook/
  web/         front end: TypeScript + Preact, renders state, forwards every action
  server/      local server: lists sessions, runs claude, streams output (planned)
  prototype/   first static HTML prototype, served at /prototype/
  docs/        design.md (Figma ↔ code), api.md (contract), deploy.md
```

## Develop

```
npm install
npm run dev      # front end with the mock back end at http://localhost:5173
npm run check    # lint, typecheck, tests, build: what CI runs
```

The front end is "dead" by design: it shows what the back end sends and forwards
every action as a typed command. See [`docs/api.md`](docs/api.md).

## Usage (planned)

```
nook ~/workspaces/traveling   # opens http://localhost:<port> for that workspace
```

## Note

nook runs Claude Code; it is not made by or affiliated with Anthropic.
