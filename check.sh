#!/bin/sh
# Every check in one command.
#   ./check.sh            types, lint, unit and integration tests (about 30 s)
#   ./check.sh --browser  also the two-player browser test (about 1 min more)
#   ./check.sh --rgnv     also the fast RGNV suites, one run per stage (a few minutes; needs a committed tree)
#   ./check.sh --requirements  also the requirements table: every decision with its state (about 10 s)
set -eu
cd "$(dirname "$0")"
step() { printf '\n== %s\n' "$1"; }
esm="--experimental-vm-modules"

step "backend: types, lint, unit, integration, build"
( cd backend
  ./node_modules/.bin/tsc --noEmit
  ./node_modules/.bin/eslint "src/**/*.ts" "test/**/*.ts"
  ./node_modules/.bin/jest --silent
  ./node_modules/.bin/jest --silent --config test/jest-e2e.json
  ./node_modules/.bin/nest build )

step "frontend: types, lint, unit"
( cd frontend
  ./node_modules/.bin/tsc -p tsconfig.json
  ./node_modules/.bin/eslint .
  NODE_OPTIONS=$esm ./node_modules/.bin/jest --silent --selectProjects unit )

for arg in "$@"; do
  case "$arg" in
    --browser) step "browser"; ( cd frontend && NODE_OPTIONS=$esm ./node_modules/.bin/jest --selectProjects e2e --runInBand ) ;;
    --rgnv) step "rgnv (fast suites)"
            node rgnv/run.mjs --suite backend-unit --runs 1
            node rgnv/run.mjs --suite frontend-unit --runs 1 ;;
    --requirements) step "requirements"; node requirements/report.mjs ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done
printf '\nall checks passed\n'
