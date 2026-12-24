# Pipelines and the Cloudflare preview

nook has two pipelines.
The contract in `contract/` is what lets them run apart: as long as the mock and the server both honour it, the front end can move ahead on Cloudflare alone.

| Pipeline | Runs when | Does | Deploys |
|---|---|---|---|
| **Front end** | `web/`, `contract/`, `package.json`, `wrangler.jsonc` or the lockfile change | Cloudflare builds the front end with the mock back end; `frontend.yml` saves screenshots of every scenario as the `ui-screenshots` artifact | Cloudflare preview (Workers Builds) |
| **Full stack** | every change | `fullstack.yml`: `just check` and `just test` through Nix, exactly as locally, and `just browsers` on macOS | nothing: the job `fullstack` (check and test) is required for `main`; `browsers` is not, because macOS runners can wait long in the queue, so look at it before you merge |

The server's tests run in the same `just test`, and they decode every response with `@nook/contract`, so the server cannot drift from the contract.
With #6 the pipeline also gets end-to-end tests with a fake `claude` that replays recorded output.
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
| Build command | `npm run build` (root script: the mock build of `web/`) |
| Deploy command | `npx wrangler deploy` |
| Builds for non-production branches | on |
| Non-production branch deploy command | `npx wrangler versions upload` (default) |
| Build watch paths, include | `web/*`, `contract/*`, `package.json`, `package-lock.json`, `wrangler.jsonc` |
| Build watch paths, exclude | (none) |

The Worker name in Cloudflare must match `"name": "nook"` in `wrangler.jsonc`.
The build and deploy commands are Cloudflare's defaults on purpose: everything that defines the build lives in the repo, and only the watch paths are set in the dashboard.
Wrangler's version comes from the root `package.json`.

**No native modules**, in any workspace: Cloudflare installs the whole repo with `npm ci` and must never compile server-only code.
For the session index (#11) the server uses Node's built-in `node:sqlite`.

## Files

| File | Purpose |
|---|---|
| `wrangler.jsonc` | At the root so the default commands work: Worker name `nook`, serves `web/dist/` as static assets; the empty `previews` block is required by `wrangler preview` (branch previews) |
| `web/scripts/build.mjs` | Runs after the preview build: adds `_headers` and `404.html` to `web/dist/` |
| `web/scripts/screenshots.mjs` | Serves `web/dist/` and saves every mock scenario at 1280×800 into `web/screenshots/` |
| `.github/workflows/fullstack.yml` | The gate: `just check` and `just test` on every push and PR, `just browsers`, and `nix build` of the `nook` command |
| `.github/workflows/frontend.yml` | Screenshots for front-end changes, uploaded as `ui-screenshots` |

## Locally

```
just check          # what fullstack.yml runs, plus `just test` and `just browsers`
just screenshots    # what frontend.yml runs
npm run preview    # mock build + wrangler dev at http://localhost:8787
npm run deploy     # mock build + deploy, after `npx wrangler login`
```

## Keeping it private

Branch previews sit behind Cloudflare Access: opening one asks you to sign in.
The production `workers.dev` address is marked `noindex`; to make it private as well, add it to Cloudflare Access (*Zero Trust → Access → Applications*).
