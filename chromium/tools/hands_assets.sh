#!/bin/bash
# Copies the Space Dive sidecar's installable sources (hands/) into a folder: what prepare.sh
# needs to set up the runtime and the model in ~/Library/Application Support/Meridian/hands.
# No runtime and no model ship in the app. Usage: hands_assets.sh <dest>
# (Meridian.app/Contents/Resources/hands in a macOS build.)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
hands="$(cd "$here/.." && pwd)/hands"
dest="$1"

rm -rf "$dest.tmp"
mkdir -p "$dest.tmp"
for f in pyproject.toml uv.lock README.md model_files.tsv prepare.sh; do
  cp "$hands/$f" "$dest.tmp/$f"
done
chmod 755 "$dest.tmp/prepare.sh"
# src/ without bytecode caches (a run of the tests leaves them next to the sources).
(cd "$hands" && find src -type d -name __pycache__ -prune -o -type f ! -name '*.pyc' ! -name '.DS_Store' -print) |
  while IFS= read -r f; do
    mkdir -p "$dest.tmp/$(dirname "$f")"
    cp "$hands/$f" "$dest.tmp/$f"
  done
test -s "$dest.tmp/src/meridian_hands/server.py"
# When these sources were committed: prepare.sh never replaces a newer installed runtime with an older bundle.
(cd "$hands" && git log -1 --format=%ct -- . 2>/dev/null || date +%s) >"$dest.tmp/BUILD_STAMP"
rm -rf "$dest"
mv "$dest.tmp" "$dest"
echo "hands assets: $dest"
