#!/usr/bin/env bash
# Runs the full automated suite against the throwaway stack on port 3001 and
# always tears it down (down -v) — the workspace stack and its data are never
# touched. Docker is the only requirement; on first run the browser suites
# pull the Playwright image (~2 GB). Use --api-only to skip them.
set -u
cd "$(dirname "$0")/.."

COMPOSE="docker compose -p roughcut-test -f docker-compose.test.yml"
API_ONLY=0
[ "${1:-}" = "--api-only" ] && API_ONLY=1

cleanup() { $COMPOSE down -v --remove-orphans > /dev/null 2>&1; }
trap cleanup EXIT

echo "== isolated stack: build and start =="
$COMPOSE down -v --remove-orphans > /dev/null 2>&1
if ! $COMPOSE up --build -d --wait db web; then
  echo "FAIL the isolated stack did not come up"
  exit 1
fi

# --wait only means "container running"; wait until the server actually answers.
echo "== waiting for the app to answer =="
ready=0
for _ in $(seq 1 60); do
  if $COMPOSE exec -T web node -e "fetch('http://localhost:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" > /dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
if [ "$ready" != "1" ]; then
  echo "FAIL the app never answered on /api/health"
  exit 1
fi

api_pass=0; api_fail=0
br_pass=0; br_fail=0
failed_suites=""

# run <bucket> <label> <cmd...>: print the output, extract the suite's
# "N passed, M failed" line, accumulate. A suite that exits nonzero without a
# count line counts as one failure.
run() {
  local bucket="$1" label="$2"; shift 2
  echo ""
  echo "== ${label} =="
  local out rc=0
  out=$("$@" 2>&1) || rc=1
  echo "$out"
  [ "$rc" != "0" ] && echo "(suite exited nonzero)"
  local counts p f
  counts=$(printf '%s\n' "$out" | grep -Eo '[0-9]+ passed, [0-9]+ failed' | tail -1)
  if [ -n "$counts" ]; then
    p=${counts%% passed*}
    f=$(printf '%s' "$counts" | sed -E 's/.*, ([0-9]+) failed/\1/')
  elif [ "$rc" != "0" ]; then
    p=0; f=1
  else
    p=0; f=0
  fi
  if [ "$bucket" = "api" ]; then
    api_pass=$((api_pass + p)); api_fail=$((api_fail + f))
  else
    br_pass=$((br_pass + p)); br_fail=$((br_fail + f))
  fi
  [ "$f" != "0" ] && failed_suites="$failed_suites $label"
}

echo ""
echo "== API suites (in the app container) =="
for suite in test/api/*.mjs; do
  run api "api/$(basename "$suite" .mjs)" $COMPOSE exec -T web node "$suite"
done

if [ "$API_ONLY" = "1" ]; then
  echo ""
  echo "(--api-only: browser suites skipped)"
else
  echo ""
  echo "== browser suites (in the Playwright container) =="
  run api "browser/deps (npm ci)" $COMPOSE run --rm --quiet-pull browser \
    sh -c "npm ci --prefix /work/test --no-audit --no-fund --loglevel=error"
  for suite in test/browser/*.mjs; do
    run browser "browser/$(basename "$suite" .mjs)" $COMPOSE run --rm --quiet-pull \
      -e BASE=http://web:3000 -e EDITOR_PASSWORD=test-editor-password \
      browser node "$suite"
  done
fi

echo ""
if [ "$((api_fail + br_fail))" = "0" ]; then
  echo "API ${api_pass}/${api_pass} passed, Browser ${br_pass}/${br_pass} passed"
  exit 0
fi
echo "API ${api_pass} passed/${api_fail} failed, Browser ${br_pass} passed/${br_fail} failed (failed:${failed_suites})"
exit 1
