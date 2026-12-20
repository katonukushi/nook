# Deploying the preview to Cloudflare

Every push to `main` builds the static site into `dist/` and deploys it to
Cloudflare Workers (static assets). Pull requests get their own preview version,
and the live site stays untouched.

**What is deployed:** only the browser UI, as a static preview with sample data.
Today that is `prototype/`; once `web/` exists (#7), the build serves `web/` at `/` and
keeps the prototype at `/prototype/`. The nook server, which runs Claude Code on
your machine, is never deployed, because it must stay on localhost.

## One-time setup

1. **Create an API token** in the Cloudflare dashboard: *My Profile → API Tokens →
   Create Token*, template **Edit Cloudflare Workers**. Limit it to your account.
2. **Find your account ID**: *Workers & Pages → Overview*, right-hand column.
3. **Add both as GitHub secrets** in `katonukushi/nook` under *Settings → Secrets and
   variables → Actions → New repository secret*:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
4. Push to `main` (or run the workflow by hand from the *Actions* tab).
   The site appears at `https://nook.<your-subdomain>.workers.dev`.

Until the secrets exist, the workflow still builds and then skips the deploy with a
notice, so it never fails red.

## Files

| File | Purpose |
|---|---|
| `wrangler.jsonc` | Worker name `nook`, serves `dist/` as static assets |
| `scripts/build.mjs` | Copies `prototype/` (later `web/`) into `dist/`, adds `_headers` and `404.html` |
| `.github/workflows/deploy.yml` | Build on every push and PR; deploy on `main`; preview version on PRs |
| `package.json` | Pins Wrangler 4 and the `build`, `preview`, `deploy` scripts |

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
