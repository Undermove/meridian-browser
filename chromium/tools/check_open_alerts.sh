#!/bin/bash
# Before a release is published: no open security alert of any kind on the repository.
#   - code scanning (CodeQL, Scorecard, the rest). Alert #7 is Scorecard's summary: it closes by
#     itself once the alerts it sums up are fixed, so it is no exception;
#   - Dependabot (a vulnerable dependency in any lockfile, fuzz/ included);
#   - secret scanning.
# Exits 1 when any is open, or when an API can't be read (gh not signed in, no access): a release
# is not published on an unknown state. Lists what is open.
#   chromium/tools/check_open_alerts.sh            MERIDIAN_GH_REPO=<owner/repo> for another repo
set -uo pipefail
repo="${MERIDIAN_GH_REPO:-Undermove/meridian-browser}"
fail=0

check() {  # kind, API path, jq line per alert
  local kind="$1" api="$2" line="$3" open
  if ! open="$(gh api --paginate "repos/$repo/$api?state=open&per_page=100" --jq ".[] | $line" 2>&1)"; then
    echo "$kind: couldn't read the alerts of $repo (gh auth status?): $open"
    fail=1
    return
  fi
  if [ -n "$open" ]; then
    echo "$kind: $(printf '%s\n' "$open" | wc -l | tr -d ' ') open"
    printf '%s\n' "$open" | sed 's/^/  /'
    fail=1
  else
    echo "$kind: none open"
  fi
}

check "code scanning" code-scanning/alerts \
  '"#\(.number) \(.rule.id) \(.most_recent_instance.location.path):\(.most_recent_instance.location.start_line)"'
check "Dependabot" dependabot/alerts \
  '"#\(.number) \(.dependency.package.name) (\(.security_advisory.severity)) \(.dependency.manifest_path)"'
check "secret scanning" secret-scanning/alerts \
  '"#\(.number) \(.secret_type_display_name // .secret_type) \(.html_url)"'

if [ $fail -ne 0 ]; then
  echo "Open alerts: don't publish. Fix them (or, once a person has checked one is a false positive, dismiss it on GitHub with the reason), then run this again."
  exit 1
fi
echo "No open alerts: the release may be published."
