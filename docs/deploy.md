# Deploying the preview to Cloudflare

The repository is connected to Cloudflare **Workers Builds**. Every push to `main`
builds the site into `dist/` and deploys it to the Worker `nook`. Every other branch
gets a preview build with its own URL, and Cloudflare posts the preview link on the
pull request.

**What is deployed:** only the browser UI, as a static preview with sample data.
Today that is `prototype/`; once `web/` exists (#7), the build serves `web/` at `/` and
keeps the prototype at `/prototype/`. The nook server, which runs Claude Code on
your machine, is never deployed, because it must stay on localhost.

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
| `wrangler.jsonc` | Worker name `nook`, serves `dist/` as static assets |
| `scripts/build.mjs` | Copies `prototype/` (later `web/`) into `dist/`, adds `_headers` and `404.html` |
| `package.json` | Pins Wrangler 4 and the `build`, `preview`, `deploy` scripts |
| `.github/workflows/deploy.yml` | Build check only (no deploy): build plus `wrangler deploy --dry-run` on every push and PR |

## Locally

```
npm install
npm run preview   # build + wrangler dev at http://localhost:8787
npm run deploy    # build + deploy, after `npx wrangler login`
```

## Keeping it private

The `workers.dev` address is public. Pages are marked `noindex`, but anyone with the
link can open them. To limit who can see the preview, put it behind
Cloudflare Access (*Zero Trust → Access → Applications*).
