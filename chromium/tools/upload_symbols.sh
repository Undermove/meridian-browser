#!/bin/bash
# Release step after package.sh (macOS) or package_win.sh (Windows): uploads the build's debug
# symbols to Meridian's Sentry project, so crash reports there (crash_reports.h) show Meridian's
# functions, not bare addresses. macOS: a dSYM for every Mach-O in the app (the build's own, or
# made here with dsymutil). Windows: the build's .pdb files.
#   chromium/tools/upload_symbols.sh [build dir, default out/Release]
# Needs sentry-cli (https://docs.sentry.io/cli/installation/: `brew install getsentry/tools/sentry-cli`
# on the Mac, `npm i -g @sentry/cli` anywhere), the organization and project in
# chromium/sentry.properties, and an auth token in ~/.config/meridian/sentry-token (one line, with
# the scope README.md's "Crash reports" names). The token goes to sentry-cli in its
# environment, never on a command line or in the output. Without the token file the step is
# skipped (exit 0) and says so.
set -euo pipefail
DIR="${CHROMIUM_DIR:-$HOME/repos/chromium}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
. "$HERE/tools/platform.sh"
OUT="${1:-$DIR/src/out/Release}"
TOKEN_FILE="$HOME/.config/meridian/sentry-token"
PROPS="$HERE/sentry.properties"

if [ ! -s "$TOKEN_FILE" ]; then
  echo "Symbols: skipped, no Sentry auth token in $TOKEN_FILE (crash reports in Sentry will show"
  echo "addresses instead of function names for this build). Put the token there and run this again."
  exit 0
fi
prop() { sed -n "s/^defaults\.$1=\(.*\)$/\1/p" "$PROPS" 2>/dev/null | tr -d '[:space:]'; }
ORG="$(prop org)"; PROJECT="$(prop project)"
if [ -z "$ORG" ] || [ -z "$PROJECT" ]; then
  echo "Symbols: skipped, no organization or project in $PROPS (defaults.org=…, defaults.project=…)." >&2
  exit 1
fi
command -v sentry-cli >/dev/null 2>&1 || {
  echo "Symbols: sentry-cli isn't installed (brew install getsentry/tools/sentry-cli, or npm i -g @sentry/cli)." >&2
  exit 1
}
[ -d "$OUT" ] || { echo "Symbols: no build at $OUT" >&2; exit 1; }

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/meridian-symbols.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT

case "$MERIDIAN_OS" in
  mac)
    APP="$OUT/Meridian.app"
    [ -d "$APP" ] || { echo "Symbols: no $APP; build first" >&2; exit 1; }
    # The build's own dSYMs (args.gn enable_dsyms = true), else one per Mach-O made here. With
    # symbol_level = 0 these hold the symbol tables (function names), not line numbers.
    found=0
    for d in "$OUT"/*.dSYM; do [ -d "$d" ] && { cp -R "$d" "$STAGE/"; found=1; }; done
    if [ "$found" = 0 ]; then
      while IFS= read -r -d '' f; do
        if file -b "$f" | grep -q 'Mach-O'; then
          dsymutil "$f" -o "$STAGE/$(basename "$f")-$(printf '%s' "$f" | shasum | cut -c1-8).dSYM" 2>/dev/null || true
        fi
      done < <(find "$APP" -type f \( -perm -u+x -o -name '*.dylib' \) -print0)
    fi
    ;;
  win)
    for f in "$OUT"/*.pdb; do [ -f "$f" ] && cp "$f" "$STAGE/"; done
    # The binaries too: Sentry matches a crash's modules to the .pdb through them.
    for f in "$OUT"/chrome.exe "$OUT"/chrome.dll "$OUT"/chrome_elf.dll "$OUT"/chrome_wer.dll; do
      [ -f "$f" ] && cp "$f" "$STAGE/"
    done
    ;;
  *) echo "Symbols: macOS and Windows only" >&2; exit 1 ;;
esac

if [ -z "$(ls -A "$STAGE")" ]; then
  echo "Symbols: nothing to upload in $OUT (on Windows the build makes .pdb files with symbol_level = 1 in args.gn)." >&2
  exit 1
fi
echo "Symbols: uploading $(find "$STAGE" -maxdepth 1 -mindepth 1 | wc -l | tr -d ' ') files to Sentry ($ORG/$PROJECT)…"
SENTRY_AUTH_TOKEN="$(tr -d '[:space:]' < "$TOKEN_FILE")" \
  sentry-cli debug-files upload --org "$ORG" --project "$PROJECT" --wait "$(native_path "$STAGE")"
echo "Symbols: uploaded."
