# Pipelines and the Cloudflare preview

nook has two pipelines.
The contract in `contract/` is what lets them run apart: as long as the mock and the server both honour it, the front end can move ahead on Cloudflare alone.

| Pipeline | Runs when | Does | Deploys |
|---|---|---|---|
| **Front end** | `web/`, `contract/`, `package.json` or the lockfile change | Cloudflare builds the front end with the mock back end; `frontend.yml` saves screenshots of every scenario as the `ui-screenshots` artifact | Cloudflare preview (Workers Builds) |
| **Full stack** | every change | `fullstack.yml`: `just check` and `just test` through Nix, exactly as locally | nothing: it is the required check for `main` |

Once the server exists (#4–#6), the full-stack pipeline also gets server tests, contract conformance (every server response decoded with `@nook/contract`) and end-to-end tests with a fake `claude` that replays recorded output.
The real `claude` never runs in CI.

## What is deployed

Only the front end from `web/`, built with `VITE_NOOK_BACKEND=mock`.
The nook server, which runs Claude Code on your machine, is never deployed, because it must stay on localhost.

## Cloudflare settings

*Workers & Pages → nook → Settings → Build*

| Setting | Value |
|---|---|
| Git repository | `katonukushi/nook` |
| Production branch | `main` |
| Root directory | `/` (the repo root: `npm ci` needs the workspace lockfile) |
| Build command | `npm run build:preview -w @nook/web` |
| Deploy command | `npx wrangler deploy --config web/wrangler.jsonc` |
| Builds for non-production branches | on |
| Non-production branch deploy command | `npx wrangler preview --config web/wrangler.jsonc` |
| Build watch paths, include | `web/*`, `contract/*`, `package.json`, `package-lock.json` |
| Build watch paths, exclude | (none) |

The Worker name in Cloudflare must match `"name": "nook"` in `web/wrangler.jsonc`.
Wrangler's version comes from `web/package.json`.

**No native modules**, in any workspace: Cloudflare installs the whole repo with `npm ci` and must never compile server-only code.
For the session index (#11) the server uses Node's built-in `node:sqlite`.

## Files

| File | Purpose |
|---|---|
| `web/wrangler.jsonc` | Worker name `nook`, serves `web/dist/` as static assets; the empty `previews` block is required by `wrangler preview` (branch previews) |
| `web/scripts/build.mjs` | Runs after the preview build: adds `_headers` and `404.html` to `web/dist/` |
| `web/scripts/screenshots.mjs` | Serves `web/dist/` and saves every mock scenario at 1280×800 into `web/screenshots/` |
| `.github/workflows/fullstack.yml` | The gate: `just check` and `just test` on every push and PR |
| `.github/workflows/frontend.yml` | Screenshots for front-end changes, uploaded as `ui-screenshots` |

## Locally

```
just check          # what fullstack.yml runs, plus `just test`
just screenshots    # what frontend.yml runs
npm run preview -w @nook/web   # preview build + wrangler dev at http://localhost:8787
npm run deploy -w @nook/web    # preview build + deploy, after `npx wrangler login`
```

## Keeping it private

Branch previews sit behind Cloudflare Access: opening one asks you to sign in.
The production `workers.dev` address is marked `noindex`; to make it private as well, add it to Cloudflare Access (*Zero Trust → Access → Applications*).

