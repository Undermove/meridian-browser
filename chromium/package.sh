#!/bin/bash
# Release packaging (macOS, this Mac's architecture). Signs the built app with Meridian's Developer ID,
# has Apple notarize it, then writes to chromium/dist/:
#   Meridian-<version>-mac-<arch>.dmg   drag to Applications
#   Meridian-<version>-mac-<arch>.zip   for install.sh and the in-app updater
#   Meridian-<old>-to-<version>-mac-<arch>.delta   updates from the last few releases (upload them too)
#   SHA256SUMS.txt                      checked by both
#   SHA256SUMS.txt.sig                  the updater trusts no checksum without it (upload it too)
#   Meridian-mac-<arch>.dmg             the same .dmg for the site's download button
# Every release must be signed with the same certificate: the updater only takes an app signed like
# the one running, and the Keychain's "Always Allow" survives updates. Since 1.0 that is the Developer
# ID, so anything else stops here: 1.11.0 first went out self-signed and no Mac could update to it.
# MERIDIAN_SIGN_ID: another identity; not the Developer ID only with MERIDIAN_NOT_A_RELEASE=1.
# MERIDIAN_NOTARY_PROFILE: the notarytool profile (default meridian-notary).
#   chromium/package.sh [--unsigned]   (--unsigned: an ad-hoc build, for trying the packaging only)
set -euo pipefail
DIR="${CHROMIUM_DIR:-$HOME/repos/chromium}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$DIR/src/out/Release/Meridian.app"
RELEASE_TEAM=323MYL73WD
ID="${MERIDIAN_SIGN_ID:-Developer ID Application: Dmitrii Afonchenko ($RELEASE_TEAM)}"
NOTARY="${MERIDIAN_NOTARY_PROFILE:-meridian-notary}"
VERSION="$(sed -n 's/.*kVersion\[\] = "\(.*\)";/\1/p' "$DIR/src/chrome/browser/meridian/update_check.h")"
ARCH="$(uname -m)"; [ "$ARCH" = x86_64 ] && ARCH=x64
NAME="Meridian-$VERSION-mac-$ARCH"
OUT="$HERE/dist"
[ -n "$VERSION" ] || { echo "No version in update_check.h" >&2; exit 1; }
[ -d "$SRC" ] || { echo "Build first: $SRC is missing" >&2; exit 1; }
if [ "${1:-}" != "--unsigned" ] && [ -z "${MERIDIAN_NOT_A_RELEASE:-}" ]; then
  case "$ID" in
    "Developer ID Application:"*"($RELEASE_TEAM)") ;;
    *) echo "\"$ID\" isn't Meridian's Developer ID: no installed Meridian would take this update." >&2; exit 1 ;;
  esac
fi

rm -rf "$OUT"
mkdir -p "$OUT/stage/dmg"
APP="$OUT/stage/dmg/Meridian.app"
ditto "$SRC" "$APP"
# The version, sealed by the signature below: the updater refuses an app whose file doesn't say the
# release's version, or isn't newer than the running one (no older build passed off as a new one).
printf '%s\n' "$VERSION" > "$APP/Contents/Resources/meridian-version"

# Signs inside out like Chrome's own signing: libraries, helper tools, helper apps (renderers and GPU
# may JIT), the framework, then the app (camera, microphone, location… as Chrome asks for them), all
# with the hardened runtime. A self-signed certificate has no Team ID, so library validation can't
# hold and is switched off; with a Developer ID it stays on and the result is notarized.
sign_all() {
  local id="$1" ent="$OUT/stage/entitlements" fw ver vd ts=()
  mkdir -p "$ent"
  fw="$APP/Contents/Frameworks/Meridian Framework.framework"
  ver="$(find "$fw/Versions" -mindepth 1 -maxdepth 1 ! -name Current -exec basename {} \; | head -1)"
  vd="$fw/Versions/$ver"
  cp "$DIR/src/chrome/app/app-entitlements.plist" "$ent/app.plist"
  cp "$DIR/src/chrome/app/helper-renderer-entitlements.plist" "$ent/jit.plist"
  /usr/libexec/PlistBuddy -c "Clear dict" "$ent/plain.plist" >/dev/null 2>&1 || \
    printf '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict/></plist>\n' > "$ent/plain.plist"
  # Meridian Agents is the responsible process of every Workbench agent (macOS asks about it, not
  # Meridian). Under the hardened runtime, an agent's Apple events (osascript, Automation) are refused
  # without a prompt unless it may send them.
  cp "$ent/plain.plist" "$ent/agents.plist"
  /usr/libexec/PlistBuddy -c "Add :com.apple.security.automation.apple-events bool true" "$ent/agents.plist"
  # Meridian Space Dive (Space Dive's own copy of the helper) listens for dictation: under the
  # hardened runtime the microphone is refused, with no prompt at all, without this.
  cp "$ent/agents.plist" "$ent/spacedive.plist"
  /usr/libexec/PlistBuddy -c "Add :com.apple.security.device.audio-input bool true" "$ent/spacedive.plist"
  if [ -z "$TEAM" ]; then
    for f in app jit plain agents spacedive; do
      /usr/libexec/PlistBuddy -c "Add :com.apple.security.cs.disable-library-validation bool true" "$ent/$f.plist"
    done
  else
    ts=(--timestamp)
  fi
  local cs=(codesign --force ${ts[@]+"${ts[@]}"} -s "$id")
  for lib in "$vd"/Libraries/*.dylib; do "${cs[@]}" "$lib"; done
  for tool in chrome_crashpad_handler app_mode_loader web_app_shortcut_copier; do
    [ -e "$vd/Helpers/$tool" ] && "${cs[@]}" --options runtime --entitlements "$ent/plain.plist" "$vd/Helpers/$tool"
  done
  # restrict: no DYLD_ variables, and @executable_path library paths only under library validation,
  # which a certificate without a Team ID can't have. So a helper that loads a library by such a
  # path goes without it then: the Aperitif helpers up to Chromium 159, and from 160 the Renderer
  # and GPU helpers themselves (libaperitif.dylib), whose pages never drew otherwise.
  local restrict exe
  for helper in "$vd"/Helpers/*.app; do
    restrict=restrict,
    exe="$helper/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$helper/Contents/Info.plist")"
    [ -z "$TEAM" ] && LC_ALL=C grep -q '@executable_path/' "$exe" && restrict=  # (not otool: it reads "(Renderer)" as an archive member)
    case "$(basename "$helper")" in
      *Renderer*|*GPU*) "${cs[@]}" --options "${restrict}kill,runtime" --entitlements "$ent/jit.plist" "$helper" ;;
      *" Agents.app") "${cs[@]}" --options runtime --entitlements "$ent/agents.plist" "$helper" ;;
      *" Space Dive.app") "${cs[@]}" --options runtime --entitlements "$ent/spacedive.plist" "$helper" ;;
      *) "${cs[@]}" --options runtime --entitlements "$ent/plain.plist" "$helper" ;;
    esac
  done
  "${cs[@]}" "$vd"
  "${cs[@]}" --options runtime --entitlements "$ent/app.plist" "$APP"
}

TEAM=""
if [ "${1:-}" = "--unsigned" ]; then
  echo "Unsigned (ad-hoc): only for trying the packaging; the updater won't take it."
  codesign --force --deep -s - "$APP"
else
  security find-identity -p codesigning | grep -q "\"$ID\"" || {
    echo "No \"$ID\" code-signing identity in the keychain." >&2; exit 1; }
  # A Developer ID certificate carries the Team ID: "Developer ID Application: Name (TEAMID)".
  case "$ID" in "Developer ID Application:"*) TEAM="$(echo "$ID" | sed -n 's/.*(\([A-Z0-9]*\))$/\1/p')" ;; esac
  sign_all "$ID"
fi
codesign --verify --deep --strict "$APP"
echo "Signature: $(codesign -d -r- "$APP" 2>&1 | sed -n 's/^designated => //p')"

# The zip: what install.sh and the updater unpack (ditto keeps the signature intact).
ditto -c -k --sequesterRsrc --keepParent "$APP" "$OUT/$NAME.zip"
# The disk image: the app and a link to Applications.
ln -s /Applications "$OUT/stage/dmg/Applications"
hdiutil create -quiet -volname "Meridian" -srcfolder "$OUT/stage/dmg" -ov -format UDZO "$OUT/$NAME.dmg"
rm -rf "$OUT/stage"

# Notarized (Developer ID only): MERIDIAN_NOTARY_PROFILE names a profile saved with
#   xcrun notarytool store-credentials <name> --apple-id … --team-id … --password <app-specific>
if [ -n "$TEAM" ]; then
  # The disk image carries its own signature, so Gatekeeper checks it before mounting.
  codesign --force --timestamp -s "$ID" "$OUT/$NAME.dmg"
  echo "Notarizing (a few minutes)…"
  xcrun notarytool submit "$OUT/$NAME.dmg" --keychain-profile "$NOTARY" --wait
  xcrun stapler staple "$OUT/$NAME.dmg"
  # The zip carries the app: staple it too and zip it again.
  T="$(mktemp -d)"; ditto -x -k "$OUT/$NAME.zip" "$T"
  xcrun stapler staple "$T/Meridian.app"
  rm "$OUT/$NAME.zip"; ditto -c -k --sequesterRsrc --keepParent "$T/Meridian.app" "$OUT/$NAME.zip"; rm -rf "$T"
fi

# Updates as the difference from the last few releases (tools/make_delta.py): an installed Meridian
# 0.6.13 or later downloads only Meridian-<its version>-to-<version>-mac-<arch>.delta, and the whole
# zip when there's none or it doesn't fit. Their zips are kept in ~/.cache/meridian-releases.
# MERIDIAN_DELTAS: how many earlier releases (default 3; 0: none).
DELTAS=()
if [ "${MERIDIAN_DELTAS:-3}" -gt 0 ] && command -v zstd >/dev/null && command -v gh >/dev/null; then
  CACHE="$HOME/.cache/meridian-releases"; mkdir -p "$CACHE"
  T="$(mktemp -d)"; ditto -x -k "$OUT/$NAME.zip" "$T/new"
  for tag in $(gh release list -R Undermove/meridian-browser --exclude-drafts --exclude-pre-releases \
                 -L 20 --json tagName -q '.[].tagName' | grep -vx "v$VERSION" | head -n "${MERIDIAN_DELTAS:-3}"); do
    from="${tag#v}"; zip="Meridian-$from-mac-$ARCH.zip"
    [ -f "$CACHE/$zip" ] || gh release download "$tag" -R Undermove/meridian-browser -p "$zip" -D "$CACHE" || continue
    rm -rf "$T/old"; ditto -x -k "$CACHE/$zip" "$T/old"
    delta="Meridian-$from-to-$VERSION-mac-$ARCH.delta"
    python3 "$HERE/tools/make_delta.py" "$T/old/Meridian.app" "$T/new/Meridian.app" "$OUT/$delta" && DELTAS+=("$delta")
  done
  rm -rf "$T"
else
  echo "No deltas (MERIDIAN_DELTAS=0, or zstd or gh missing): updates download the whole app."
fi

(cd "$OUT" && shasum -a 256 "$NAME.dmg" "$NAME.zip" ${DELTAS[@]+"${DELTAS[@]}"} > SHA256SUMS.txt)

# The checksums, signed with Meridian's release key (Ed25519; the private key never enters the repo).
# The updater only trusts SHA256SUMS.txt under this signature, checked with the public key built
# into it (kReleaseKey in update_check.h). Keep a backup of the key, since releases
# signed with any other key are refused by every installed Meridian.
# The key is in the Keychain: macOS asks each time. Press Allow, not Always Allow.
node "$HERE/tools/release_sign.mjs" "$OUT/SHA256SUMS.txt" "$DIR/src/chrome/browser/meridian/update_check.h"
# The site's download button links to releases/latest/download/Meridian-mac-<arch>.dmg: the same
# disk image under a name without the version (upload it too; it isn't in SHA256SUMS.txt).
cp "$OUT/$NAME.dmg" "$OUT/Meridian-mac-$ARCH.dmg"
ls -lh "$OUT"
cat "$OUT/SHA256SUMS.txt"
