# Repo contract (developer plugin, skill repo-contract): the same six commands in every repo.
# Full output lands in .just/<command>.log; the terminal shows failures and a summary.
set shell := ["bash", "-euo", "pipefail", "-c"]
set quiet

nix := "nix develop --quiet -c"
port := "5173"

# Start the front end (Vite, mock back end) in the background and print its URL.
up: _deps
    #!/usr/bin/env bash
    set -euo pipefail
    url="http://localhost:{{port}}"
    if curl -sf -o /dev/null "$url"; then echo "$url"; exit 0; fi
    nohup {{nix}} npm run dev -w @nook/web -- --port {{port}} --strictPort > .just/up.log 2>&1 &
    echo $! > .just/up.pid
    for _ in $(seq 30); do curl -sf -o /dev/null "$url" && { echo "$url"; exit 0; }; sleep 1; done
    echo "Vite did not start: .just/up.log" >&2; exit 1

# Stop what `just up` started.
down:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ ! -f .just/up.pid ]; then echo "not running"; exit 0; fi
    pkill -P "$(cat .just/up.pid)" 2>/dev/null || true
    kill "$(cat .just/up.pid)" 2>/dev/null || true
    pkill -f "vite --port {{port}}" 2>/dev/null || true
    rm -f .just/up.pid
    echo "stopped"

# No data yet: the session backup and its SQLite index arrive with the server (#4, #11).
reset:
    echo "no data yet: the front end runs on in-memory sample data (server: #4, backup: #11)"

# Run the Vitest suite of every workspace, or only test files whose path contains FILTER.
test filter="": _deps
    #!/usr/bin/env bash
    set -uo pipefail
    if {{nix}} npx vitest run {{filter}} > .just/test.log 2>&1; then
      grep -E '^ +Tests ' .just/test.log | sed 's/^ *//' || echo "ok"
    else
      grep -E 'FAIL|Error|×|No test files found' .just/test.log | head -n 20
      echo "tests failed: .just/test.log" >&2; exit 1
    fi

# Recent errors from the dev server.
logs:
    if [ ! -f .just/up.log ]; then echo "no log yet: just up starts the dev server"; \
    elif ! grep -iqE 'error|exception' .just/up.log; then echo "no errors in .just/up.log"; \
    else grep -iE 'error|exception' .just/up.log | tail -n 20; fi

# No data store yet: the SQLite session index arrives with #11.
q query="":
    echo "no data store yet: the SQLite session index arrives with #11"

# Lint, typecheck, both builds of the front end and the Cloudflare dry run (CI: fullstack.yml).
check: _deps
    #!/usr/bin/env bash
    set -uo pipefail
    : > .just/check.log
    for step in "npm run lint" "npm run typecheck" "npm run build -w @nook/web" "npm run build:preview -w @nook/web" "npx wrangler deploy --dry-run --config web/wrangler.jsonc"; do
      if ! {{nix}} $step >> .just/check.log 2>&1; then
        tail -n 30 .just/check.log; echo "check failed at '$step': .just/check.log" >&2; exit 1
      fi
    done
    echo "ok: lint, typecheck, builds (server, preview), wrangler dry run"

# Screenshots of every mock scenario into web/screenshots/ (CI: frontend.yml).
screenshots: _deps
    #!/usr/bin/env bash
    set -uo pipefail
    : > .just/screenshots.log
    for step in "npx playwright install chromium" "npm run build:preview -w @nook/web" "npm run screenshots -w @nook/web"; do
      if ! {{nix}} $step >> .just/screenshots.log 2>&1; then
        tail -n 30 .just/screenshots.log; echo "screenshots failed at '$step': .just/screenshots.log" >&2; exit 1
      fi
    done
    echo "ok: web/screenshots/"

# Install npm packages when node_modules is missing or older than the lockfile.
_deps:
    mkdir -p .just
    if [ ! -d node_modules ] || [ package-lock.json -nt node_modules ]; then \
      {{nix}} npm ci > .just/deps.log 2>&1 || { tail -n 20 .just/deps.log; exit 1; }; \
    fi
