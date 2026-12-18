#!/bin/bash
# The E2E files in groups: the ones that may run side by side (half 1, half 2) and the ones in
# serial.txt that run alone. Prints the files of a group, one per line.
#   suite.sh parallel-1 | parallel-2 | serial
# How many side by side: jobs.sh.
set -euo pipefail
cd "$(dirname "$0")"
serial=$(grep -v '^#' serial.txt | awk 'NF {print "./"$1}')
par=()
for f in ./*.test.mjs; do grep -qxF "$f" <<<"$serial" || par+=("$f"); done
half=$(( (${#par[@]} + 1) / 2 ))
case "${1:-}" in
  parallel-1) printf '%s\n' "${par[@]:0:$half}" ;;
  parallel-2) printf '%s\n' "${par[@]:$half}" ;;
  serial) for f in $serial; do [ -f "$f" ] && echo "$f"; done ;;
  *) echo "usage: suite.sh parallel-1|parallel-2|serial" >&2; exit 2 ;;
esac
