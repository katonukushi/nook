# nook

What nook is, its milestones and ground rules: [README.md](README.md).
The words to use (running, ended, archived, resume, restore): [docs/glossary.md](docs/glossary.md).

**nook is a read-only viewer.** It shows the Claude Code sessions of one folder and never starts `claude`, sends anything to Claude, or writes into Claude Code's folders (only `nook restore`, a CLI command, does). Work with Claude happens in the terminal.
The commands to drive it: [justfile](justfile) (`just up`, `test`, `check`, ...).

## Architecture

- The front end in `web/` is "dead" by design: it draws what the server sends and sends nothing back. There are only GET requests.
  Only visual state (search, opening a diff, the screen in the URL's hash) stays in the browser.
- Events only say *what* changed (`session.changed {id}`); the front end reads it again. Keep it that way: it needs no merging and survives a lost connection.
- [`contract/`](contract/src/contract.ts) (`@nook/contract`) is the single source of truth between front end and server, explained in [`docs/api.md`](docs/api.md).
  `web/` imports it only as `@nook/contract`; it has no dependencies and no DOM or Node types.
- The back end is chosen at build time with `VITE_NOOK_BACKEND` (`mock` or `server`), never by a silent default.
- **The finished design is nook 1.0**: [`docs/design-1.0.md`](docs/design-1.0.md) says where a new feature goes, what stays fixed, and the tokens. Do not invent a new kind of window or element.
- [`docs/design.md`](docs/design.md) maps every element to its states and issue.
  Figma leads now: change the design there first, then the code.
  The front end is nook 1.0 (#64), 720 px next to a terminal included: every change is checked at both widths, light and dark (`just screenshots`).
  Colours and type come from the Figma variables in `web/src/styles/tokens.css`, light and dark: do not hand-pick values, `tokens.test.ts` checks it.

## Code quality

- Strictest TypeScript, and ESLint forbids `any`, type assertions, non-null assertions, `@ts-ignore` and inline disables.
  Fix the types instead of working around them.
- Data from the network is decoded field by field before the app uses it.
- Files of Claude Code are read with the guards in [`server/src/json.ts`](server/src/json.ts): an unknown shape is skipped, never an error.

## Where things are

- `server/src/sessions/`: transcripts to conversation (`parse.ts`), to numbers (`facts.ts`), what stopped a tool call (`outcome.ts`), running sessions (`registry.ts`), one folder's sessions (`store.ts`), the workspace with its subfolders (`workspaceStore.ts`).
- `server/src/context/`: which Markdown files Claude reads (`files.ts`) and the report behind Context in the sidebar (`report.ts`), explained in [`docs/context.md`](docs/context.md).
  `everywhere.ts` is the only code that looks beyond the open folder: only names and numbers may leave it.
- `server/src/live.ts` polls for changes; `restore.ts` is `nook restore`.
- `server/src/settings.ts` reports what the settings screen shows; choices about the view (`web/src/core/preference.ts`) and what you have seen (`lastSeen.ts`) stay in the browser.
- Cloudflare stays as the preview of the front end on the mock back end, so the UI can be polished without the server (#26).
  The contract keeps both sides honest: change it first, then the mock, the HTTP adapter and the server.

## Gotchas

- The version is in `server/package.json` only; the Nix package, `nook --version` and Settings read it there.
  Raise it with every release for testers, and tag the commit `v<version>`.
  [`docs/alpha.md`](docs/alpha.md) is what testers read: keep its limits and the table of what nook reads and keeps true.
- Tools come from `flake.nix`; the justfile runs everything through `nix develop -c`, and so does CI.
- Two pipelines ([`docs/deploy.md`](docs/deploy.md)): `fullstack.yml` gates `main` with `just check` and `just test`, and runs `just browsers`, which is not required but has to be green before a merge; `frontend.yml` only takes screenshots and runs for front-end paths.
  Do not add lint or tests to `frontend.yml`.
- No native npm modules anywhere: Cloudflare runs `npm ci` for the whole repo. The server uses Node's built-in `node:sqlite`.
- `contract/` imports with `.ts` extensions so Node can run it unbuilt.
- `just up` runs Vite (mock) and the nook server detached; `just down` stops both.
  Output goes to `.just/up.log` and `.just/server.log`; the server log holds the launch link with its token, so `just logs` masks it.
- Every request to the server must pass the gate in [`server/src/security.ts`](server/src/security.ts) (#8): own Host, token cookie.
  Do not add a route before that check, and never log the token.
- Claude Code's session files are internal and change between versions: the parser skips what it does not know, and every line with a `uuid` links the conversation tree.
  Never check in a real session: the fixture is synthetic, because sessions hold private conversations.
- The server runs as TypeScript through Node's type stripping: erasable syntax only, imports with `.ts` extensions, no build step.
- `web/dist/` is the mock build for Cloudflare, `web/dist-server/` the build the server serves; `npm run build -w @nook/web` writes the latter.
- `just browsers` runs the front end in Chromium, WebKit (Safari) and Firefox with an accessibility check.
  Playwright's Firefox does not start on macOS 27: use `just browsers chromium webkit` there, CI runs all three.
  Its CI job is the only one without Nix: on Linux, WebKit and Firefox do not run inside the Nix shell. Keep its steps the same as the recipe in the justfile, and its Node version the same as in `flake.nix`.
  What scrolls without a control inside takes `{...scrollable}` (`web/src/core/scrollable.ts`).
- Tests never run the real `claude`. The rules in `context/files.ts` were checked against real runs; when Claude Code changes them, the "Checked" line under Instructions turns red. Repeat the probe in `docs/context.md` then.
- `Agent` transcripts (`<id>/subagents/`) count for tool use and friction, but are not listed as sessions.
- Suggested settings must stay narrow: never a rule for a program that can run anything (`rm`, `curl`, shells, interpreters), never a way around a safety check or auto mode.
- Do not read `~/.claude.json` or the `.key` files in `~/.claude/sessions/`: they can hold secrets.
