#!/bin/bash
# How many test files run side by side: MERIDIAN_TEST_JOBS, else 3 (each is a browser; more takes
# the owner's Mac from him while he works). One when the disk has under 15 GB free: every browser
# keeps a profile of ~100 MB and more in the temp folder while it runs.
free_kb=$(df -k "${TMPDIR:-/tmp}" | awk 'NR==2 {print $4}')
if [ "${free_kb:-0}" -lt $((15 * 1024 * 1024)) ]; then
  echo "jobs.sh: under 15 GB free on the disk: one test file at a time" >&2
  echo 1; exit 0
fi
echo "${MERIDIAN_TEST_JOBS:-3}"
