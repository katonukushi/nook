# nook

What nook is, its milestones and ground rules: [README.md](README.md).
The words to use (running, ended, archived, resume, restore): [docs/glossary.md](docs/glossary.md).

**nook is a read-only viewer.** It shows the Claude Code sessions of one folder and never starts `claude`, sends anything to Claude, or writes into Claude Code's folders (only `nook restore`, a CLI command, does). Work with Claude happens in the terminal.
The code still contains the composer and the runner for `claude`: they are being removed (#40). Do not build on them.
The commands to drive it: [justfile](justfile) (`just up`, `test`, `check`, ...).

## Architecture

- The front end in `web/` is "dead" by design: it draws state and turns every action that asks for work into a typed command through `dispatch()`.
  Only visual state (typing, dictation waveform, opening a diff) stays in the browser.
- [`contract/`](contract/src/contract.ts) (`@nook/contract`) is the single source of truth between front end and server, explained in [`docs/api.md`](docs/api.md).
  `web/` imports it only as `@nook/contract`; it has no dependencies and no DOM or Node types.
- The back end is chosen at build time with `VITE_NOOK_BACKEND` (`mock` or `server`), never by a silent default.
- The UI follows the Figma **v2 spec (frozen)**, the read-only viewer; the code still shows v1 until #40. [`docs/design.md`](docs/design.md) maps every element to its states and issue.
  Figma leads now: change the design there first, then the code.
  Colours and type come from the Figma variables in `web/src/styles/tokens.css`: do not hand-pick values.

## Code quality

- Strictest TypeScript, and ESLint forbids `any`, type assertions, non-null assertions, `@ts-ignore` and inline disables.
  Fix the types instead of working around them.
- Data from the network is decoded field by field before the app uses it.

## Where this is heading

- `nook <folder>` ([`server/`](server/src/app.ts)) serves the front end on `127.0.0.1` (#4) and reads the folder's Claude Code sessions ([`docs/session-format.md`](docs/session-format.md), #5).
- Next, in order: design v2 in Figma (#39), then remove the composer, commands and `runs/` (#40), then the live view from file watching and Claude Code's live-session registry (#38, #41), the error marker (#16), the session backup and SQLite index (#11), and `nook restore` (#17).
- Cloudflare stays as the preview of the front end on the mock back end, so the UI can be polished without the server (#26).
  The contract keeps both sides honest: change it first, then the mock, the HTTP adapter and the server.

## Gotchas

- Tools come from `flake.nix`; the justfile runs everything through `nix develop -c`, and so does CI.
- Two pipelines ([`docs/deploy.md`](docs/deploy.md)): `fullstack.yml` gates `main` with `just check` and `just test`; `frontend.yml` only takes screenshots and runs for front-end paths.
  Do not add lint or tests to `frontend.yml`.
- No native npm modules anywhere: Cloudflare runs `npm ci` for the whole repo. The server uses Node's built-in `node:sqlite`.
- `contract/` imports with `.ts` extensions so Node can run it unbuilt.
- `just up` runs Vite (mock) and the nook server detached; `just down` stops both.
  Output goes to `.just/up.log` and `.just/server.log`; the server log holds the launch link with its token, so `just logs` masks it.
- Every request to the server must pass the gate in [`server/src/security.ts`](server/src/security.ts) (#8): own Host, token cookie, own Origin for commands.
  Do not add a route before that check, and never log the token.
- Claude Code's session files are internal and change between versions: the parser skips what it does not know, and every line with a `uuid` links the conversation tree.
  Never check in a real session: the fixture is synthetic, because sessions hold private conversations.
- The server runs as TypeScript through Node's type stripping: erasable syntax only, imports with `.ts` extensions, no build step.
- `web/dist/` is the mock build for Cloudflare, `web/dist-server/` the build the server serves; `npm run build -w @nook/web` writes the latter.
- Tests never run the real `claude`: [`server/src/runs/fake-claude.ts`](server/src/runs/fake-claude.ts) speaks its stream-json protocol and writes session lines (`NOOK_CLAUDE` points the server at it).
  When the real `claude` changes its protocol, update the fake together with `turn.ts`.
- The session file stays the source of truth while a chat runs: the runner only adds what is not on disk yet (the reply being streamed, the approval card, a failure) and re-reads the file after each step.
