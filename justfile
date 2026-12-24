# Repo contract (developer plugin, skill repo-contract): the same six commands in every repo.
# Full output lands in .just/<command>.log; the terminal shows failures and a summary.
set shell := ["bash", "-euo", "pipefail", "-c"]
set quiet
set positional-arguments

nix := "nix develop --quiet -c"

port := "5173"
server_port := "4317"

# Start the nook server on FOLDER (default: this repo) and the mock front end (Vite), both in the background.
up folder=".": _deps
    #!/usr/bin/env bash
    set -euo pipefail
    mock="http://localhost:{{port}}"
    if ! curl -sf -o /dev/null "$mock"; then
      nohup {{nix}} npm run dev -w @nook/web -- --port {{port}} --strictPort > .just/up.log 2>&1 &
      echo $! > .just/up.pid
    fi
    if ! curl -s -o /dev/null "http://127.0.0.1:{{server_port}}/"; then
      {{nix}} npm run build -w @nook/web > .just/build.log 2>&1 || { tail -n 20 .just/build.log; exit 1; }
      nohup {{nix}} node server/src/cli.ts "{{folder}}" --port {{server_port}} > .just/server.log 2>&1 &
      echo $! > .just/server.pid
    fi
    for _ in $(seq 30); do
      if curl -sf -o /dev/null "$mock" && grep -q "token=" .just/server.log 2>/dev/null; then
        echo "mock:   $mock"
        echo "server: $(grep -o 'http://[^ ]*token=[^ ]*' .just/server.log)"
        exit 0
      fi
      sleep 1
    done
    echo "did not start: .just/up.log, .just/server.log" >&2; exit 1

# Stop what `just up` started.
down:
    #!/usr/bin/env bash
    set -euo pipefail
    for name in up server; do
      [ -f ".just/$name.pid" ] || continue
      pkill -P "$(cat ".just/$name.pid")" 2>/dev/null || true
      kill "$(cat ".just/$name.pid")" 2>/dev/null || true
      rm -f ".just/$name.pid"
    done
    pkill -f "vite --port {{port}}" 2>/dev/null || true
    pkill -f "server/src/cli.ts .* --port {{server_port}}" 2>/dev/null || true
    echo "stopped"

# Delete nook's search index; the next start rebuilds it from the backup. Never touches the backup itself.
reset: down
    #!/usr/bin/env bash
    set -euo pipefail
    index="$({{nix}} node server/src/dataFolder.ts)/index.sqlite"
    rm -f "$index" "$index-wal" "$index-shm"
    echo "index deleted: 'just up' rebuilds it from the backup files"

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

# Recent errors from the nook server and the dev server.
logs:
    #!/usr/bin/env bash
    for log in .just/server.log .just/up.log; do
      if [ ! -f "$log" ]; then echo "$log: no log yet (just up)";
      elif ! grep -iqE 'error|exception' "$log"; then echo "$log: no errors";
      else grep -iE 'error|exception' "$log" | sed 's/token=[^ ]*/token=…/' | tail -n 20; fi
    done

# Read-only SQL on nook's index, e.g. just q "SELECT title, updated_at FROM session".
q query="SELECT name FROM sqlite_master WHERE type = 'table'":
    {{nix}} node server/src/dataFolder.ts "$1"

# Lint, typecheck, both builds of the front end and the Cloudflare dry run (CI: fullstack.yml).
check: _deps
    #!/usr/bin/env bash
    set -uo pipefail
    : > .just/check.log
    for step in "npm run lint" "npm run typecheck" "npm run build -w @nook/web" "npm run build:preview -w @nook/web" "npx wrangler deploy --dry-run"; do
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

# The front end in real browsers (default: Chromium, Safari's WebKit and Firefox), with an accessibility check (CI: fullstack.yml).
browsers *names="chromium webkit firefox": _deps
    #!/usr/bin/env bash
    set -uo pipefail
    : > .just/browsers.log
    for step in "npx playwright install {{names}}" "npm run build:preview -w @nook/web"; do
      if ! {{nix}} $step >> .just/browsers.log 2>&1; then
        tail -n 30 .just/browsers.log; echo "browsers failed at '$step': .just/browsers.log" >&2; exit 1
      fi
    done
    {{nix}} npm run --silent browsers -w @nook/web -- {{names}} 2>&1 | tee -a .just/browsers.log

# Install npm packages when the lockfile changed. npm writes its own copy last, so an install that failed runs again.
_deps:
    mkdir -p .just
    if [ package-lock.json -nt node_modules/.package-lock.json ]; then \
      {{nix}} npm ci > .just/deps.log 2>&1 || { tail -n 20 .just/deps.log; exit 1; }; \
    fi
