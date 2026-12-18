#!/bin/bash
# Runs the E2E tests against the built Meridian and the C++ unit tests: most files side by side
# (jobs.sh, under nice), those of serial.txt one at a time after them.
#   chromium/tests/run.sh [name-pattern]
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="${CHROMIUM_DIR:-$HOME/repos/chromium}"
. "$HERE/../tools/platform.sh"
OUT="$DIR/src/out/Release"
fail=0
# Some tests copy links, and searching on a page writes the system's find
# pasteboard (⌘E/⌘G in every app): both come back afterwards.
clip="$(mktemp)"; pbpaste > "$clip" 2>/dev/null || true
find_clip="$(mktemp)"; pbpaste -pboard find > "$find_clip" 2>/dev/null || true
trap 'pbcopy < "$clip" 2>/dev/null; pbcopy -pboard find < "$find_clip" 2>/dev/null; rm -f "$clip" "$find_clip"' EXIT
# The Workbench page (chrome://workbench) from the current UI sources.
"$HERE/../tools/workbench_assets.sh" "$(meridian_resources "$OUT")/workbench" >/dev/null || fail=1
"$OUT/meridian_unittests" --gtest_brief=1 2>&1 | tail -2 || fail=1
cd "$HERE" || exit 1
args=(--test --test-force-exit --test-timeout=90000)
[ $# -gt 0 ] && args+=(--test-name-pattern="$1")
# shellcheck disable=SC2046  # file names without spaces
nice -n 10 node "${args[@]}" --test-concurrency="$(./jobs.sh)" $(./suite.sh parallel-1) $(./suite.sh parallel-2) || fail=1
# shellcheck disable=SC2046
node "${args[@]}" --test-concurrency=1 $(./suite.sh serial) || fail=1
"$HERE/../tools/clean_temp.sh" || true
exit $fail
