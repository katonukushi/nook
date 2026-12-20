# Deploying the preview to Cloudflare

The repository is connected to Cloudflare **Workers Builds**. Every push to `main`
builds the site into `dist/` and deploys it to the Worker `nook`. Every other branch
gets a preview build with its own URL, and Cloudflare posts the preview link on the
pull request.

**What is deployed:** only the front end from `web/`, running against the mock back end
with sample data. The nook server, which runs Claude Code on your machine, is never
deployed, because it must stay on localhost.

## Cloudflare settings

*Workers & Pages → nook → Settings → Build*

| Setting | Value |
|---|---|
| Git repository | `katonukushi/nook` |
| Production branch | `main` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Builds for non-production branches | on |
| Non-production branch deploy command | `npx wrangler versions upload` (default) |

The Worker name in Cloudflare must match `"name": "nook"` in `wrangler.jsonc`.
Wrangler's version comes from `package.json`.

## Files

| File | Purpose |
|---|---|
| `wrangler.jsonc` | Worker name `nook`, serves `dist/` as static assets; the empty `previews` block is required by `wrangler preview` (branch previews) |
| `scripts/build.mjs` | Runs after `vite build`: adds `_headers` and `404.html` to `dist/` |
| `package.json` | Pins Wrangler 4 and the `build`, `preview`, `deploy` scripts |
| `.github/workflows/deploy.yml` | Build check only (no deploy): build plus `wrangler deploy --dry-run` on every push and PR |

## Locally

```
npm install
npm run preview   # build + wrangler dev at http://localhost:8787
npm run deploy    # build + deploy, after `npx wrangler login`
```

## Keeping it private

Branch previews sit behind Cloudflare Access: opening one asks you to sign in.
The production `workers.dev` address is marked `noindex`; to make it private as well,
add it to Cloudflare Access (*Zero Trust → Access → Applications*).
