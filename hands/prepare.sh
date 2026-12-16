#!/bin/bash
# "Space Dive готовится": installs Space Dive's runtime and model. Meridian runs it.
#
#   /bin/bash prepare.sh <H> <SRC>
#
# H   the hands home, e.g. ~/Library/Application Support/Meridian/hands (may contain spaces)
# SRC the bundled read-only hands project: pyproject.toml, uv.lock, README.md, src/,
#     model_files.tsv, prepare.sh
#
# Layout under H:
#   uv/uv                    pinned uv binary (sha256-checked download)
#   python/                  UV_PYTHON_INSTALL_DIR (a pinned CPython)
#   cache/                   UV_CACHE_DIR
#   app/                     copy of SRC's pyproject.toml, uv.lock, README.md, model_files.tsv, src/
#   venv/                    UV_PROJECT_ENVIRONMENT (run: venv/bin/python -I -m meridian_hands.ui ...)
#   models/<model dir>/      the models (Dexter-1-0.8B for the pointer, parakeet-tdt-0.6b-v3-mlx-8bit
#                            for dictation, Qwen2.5-0.5B-Instruct-4bit for voice commands), every file sha256-checked against model_files.tsv:
#                            <model dir>\t<relative path>\t<size>\t<sha256>, each dir at a pinned HF revision
#   prepare.json             progress, rewritten atomically at least every second:
#                            {"phase":"runtime"|"model"|"done"|"error","done":<bytes>,"total":<bytes>,"error":"<text>"}
#   prepare.log              details (everything this script and its tools print)
#   ready                    written last on success; holds the manifest version (sha256 of model_files.tsv + uv.lock)
#
# Steps (a-c run in parallel with d; both are network bound):
#   a) uv: download the pinned tarball, check sha256, extract to H/uv/uv
#   b) uv python install of the pinned CPython into H/python
#   c) copy SRC -> H/app, uv sync --frozen --no-dev --no-editable into H/venv
#   d) model: per file, resumable curl to <file>.part, sha256, atomic mv
#
# Exit codes: 0 done; 1 failed (phase "error", see prepare.log); 75 another run holds the lock;
# 143 stopped (SIGTERM/SIGINT, or Meridian went away). Rerun resumes: .part files are kept.
# "ready" exists only after a complete successful run; a new run removes it first.
#
# Environment (all optional; dev/test shortcuts are harmless when unset):
#   MERIDIAN_PARENT_PID=<pid>   stop the whole run (curl, uv too) once that process is gone
#   MERIDIAN_HANDS_NAME=<name>  the product name in error texts (default "Space Dive")
#   MERIDIAN_HANDS_SEED=<dir>   a dir holding model dirs: each file is first cloned from
#                               $SEED/<model dir>/<rel> (cp -c, APFS clone) when its size matches, then
#                               sha-checked as usual; for Dexter-1-0.8B also $SEED/<rel> (the old layout)
#   MERIDIAN_HANDS_UV_CACHE=<dir>  use it as UV_CACHE_DIR instead of H/cache
#   MERIDIAN_HANDS_UV=<uv binary>  copy it instead of downloading (its version must still be the pin)
#   MERIDIAN_HANDS_VENV_SEED=<venv> when H/venv doesn't exist yet, clone this venv there (cp -c -R) and
#                               point it at H/python, so uv sync only swaps the differences (its
#                               console scripts keep the seed's shebangs; Meridian runs python -m)
#
# Only macOS built-ins (bash 3.2, curl, shasum, tar, du, stat, rsync, cp, mktemp, pgrep, df, awk).

set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: /bin/bash prepare.sh <hands home> <bundled hands source>" >&2
  exit 2
fi
H="$1"
SRC="$2"

UV_VERSION="0.9.5"
UV_URL="https://github.com/astral-sh/uv/releases/download/0.9.5/uv-aarch64-apple-darwin.tar.gz"
UV_SHA256="dc098ff224d78ed418e121fd374f655949d2c7031a70f6f6604eaf016a130433"
PY="cpython-3.13.9-macos-aarch64-none"
# Each model dir in model_files.tsv comes from one Hugging Face repo at a pinned revision.
hf_base() {
  case "$1" in
    Dexter-1-0.8B) echo "https://huggingface.co/SteelmanLabs/Dexter-1-0.8B/resolve/145b45ae6225c1623f0da38c93705b7cb0a6a4c6" ;;
    parakeet-tdt-0.6b-v3-mlx-8bit) echo "https://huggingface.co/animaslabs/parakeet-tdt-0.6b-v3-mlx-8bit/resolve/18498133db8b4c8753bf98b3c5b6639b2a791be3" ;;
    Qwen2.5-0.5B-Instruct-4bit) echo "https://huggingface.co/mlx-community/Qwen2.5-0.5B-Instruct-4bit/resolve/a5339a4131f135d0fdc6a5c8b5bbed2753bbe0f3" ;;
    *) return 1 ;;
  esac
}
RUNTIME_WEIGHT=1700000000
NAME="${MERIDIAN_HANDS_NAME:-Space Dive}"

MODELS="$H/models"
STATE="$H/.prepare.state"
LOCK="$H/.prepare.lock"
UVBIN="$H/uv/uv"
CURL=(/usr/bin/curl --silent --show-error --fail --location --connect-timeout 20 --speed-limit 2048 --speed-time 60)

mkdir -p "$H"
log() { echo "$(date '+%Y-%m-%d %H:%M:%S') [$$] $*"; }

# --- one run at a time ------------------------------------------------------------------------
OWN_LOCK=0
take_lock() {
  local other
  if mkdir "$LOCK" 2>/dev/null; then
    echo $$ >"$LOCK/pid"
    OWN_LOCK=1
    return 0
  fi
  other="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [ -n "$other" ] && kill -0 "$other" 2>/dev/null; then
    echo "another run ($other) holds $LOCK" >&2
    exit 75
  fi
  if [ -z "$other" ]; then
    # Its owner may be between mkdir and writing the pid; give it a moment.
    sleep 1
    other="$(cat "$LOCK/pid" 2>/dev/null || true)"
    if [ -n "$other" ] && kill -0 "$other" 2>/dev/null; then
      echo "another run ($other) holds $LOCK" >&2
      exit 75
    fi
  fi
  rm -rf "$LOCK"
  if ! mkdir "$LOCK" 2>/dev/null; then
    echo "lost the race for $LOCK" >&2
    exit 75
  fi
  echo "took over a stale lock (pid ${other:-none})" >"$LOCK/takeover"
  echo $$ >"$LOCK/pid"
  OWN_LOCK=1
}
take_lock
exec >>"$H/prepare.log" 2>&1

PIDS=""
FINISHED=0
stop_children() {
  local p all=""
  for p in $PIDS; do all="$all $p $(tree "$p")"; done
  for p in $all; do kill -TERM "$p" 2>/dev/null || true; done
}
on_term() {
  trap - TERM INT
  log "stopped"
  stop_children
  write_json error "$(model_bytes 2>/dev/null || echo 0)" "${TOTAL:-0}" "Подготовка $NAME остановлена" || true
  FINISHED=1
  exit 143
}
on_exit() {
  local rc=$?
  stop_children
  if [ $FINISHED -eq 0 ]; then
    write_json error "$(model_bytes 2>/dev/null || echo 0)" "${TOTAL:-0}" "Не удалось подготовить $NAME. Подробности в журнале." || true
  fi
  rm -f "$H"/prepare.json.tmp.* 2>/dev/null || true
  if [ $OWN_LOCK -eq 1 ]; then rm -rf "$LOCK"; fi
  log "exit $rc"
}
trap on_exit EXIT
trap on_term TERM INT

# --- helpers ----------------------------------------------------------------------------------
fsize() { stat -f %z "$1" 2>/dev/null || echo 0; }
sha256() { /usr/bin/shasum -a 256 "$1" | awk '{print $1}'; }
fail() { # fail <friendly text> <log detail>
  log "ERROR: $2"
  printf '%s' "$1" >"$STATE/error.tmp" && mv -f "$STATE/error.tmp" "$STATE/error"
  exit 1
}

json_escape() { local s="$1"; s="${s//\\/\\\\}"; s="${s//\"/\\\"}"; printf '%s' "$s"; }
write_json() { # write_json <phase> <done> <total> <error>
  local tmp="$H/prepare.json.tmp.$$"
  printf '{"phase":"%s","done":%s,"total":%s,"error":"%s"}\n' "$1" "$2" "$3" "$(json_escape "$4")" >"$tmp" &&
    mv -f "$tmp" "$H/prepare.json"
}

# children (and theirs) of a pid, deepest last
tree() {
  local c
  for c in $(pgrep -P "$1" 2>/dev/null || true); do
    echo "$c"
    tree "$c"
  done
}

# --- what we are installing -------------------------------------------------------------------
for f in pyproject.toml uv.lock README.md model_files.tsv; do
  [ -f "$SRC/$f" ] || { mkdir -p "$STATE"; write_json error 0 0 "Не удалось подготовить $NAME: нет файлов установки"; log "ERROR: missing $SRC/$f"; FINISHED=1; exit 1; }
done
VERSION="$(cat "$SRC/model_files.tsv" "$SRC/uv.lock" | /usr/bin/shasum -a 256 | awk '{print $1}')"
TRUSTED=0
if [ -f "$H/ready" ] && [ "$(cat "$H/ready")" = "$VERSION" ]; then TRUSTED=1; fi
rm -f "$H/ready"
rm -rf "$STATE"
mkdir -p "$STATE" "$MODELS"
cp "$SRC/model_files.tsv" "$STATE/model_files.tsv"
MODEL_TOTAL=0
while IFS=$'\t' read -r dir rel size sha; do
  [ -n "$dir" ] || continue
  if ! hf_base "$dir" >/dev/null || [ -z "$rel" ] || [ -z "$sha" ]; then
    write_json error 0 0 "Не удалось подготовить $NAME: файлы установки повреждены"
    log "ERROR: bad manifest line: $dir $rel"
    FINISHED=1
    exit 1
  fi
  MODEL_TOTAL=$((MODEL_TOTAL + size))
done <"$STATE/model_files.tsv"
TOTAL=$((MODEL_TOTAL + RUNTIME_WEIGHT))
log "start: H=$H SRC=$SRC version=$VERSION trusted=$TRUSTED"

# --- progress ---------------------------------------------------------------------------------
model_bytes() {
  local n=0 dir rel size sha f
  while IFS=$'\t' read -r dir rel size sha; do
    [ -n "$dir" ] || continue
    f="$MODELS/$dir/$rel"
    if [ -f "$f" ]; then
      n=$((n + $(fsize "$f")))
    elif [ -f "$f.part" ]; then
      n=$((n + $(fsize "$f.part")))
    fi
  done <"$STATE/model_files.tsv"
  echo "$n"
}

runtime_bytes() { # cheap except for the du, which the caller throttles
  local venv_kb="$1" rt=0
  if [ -f "$STATE/runtime.done" ]; then echo "$RUNTIME_WEIGHT"; return; fi
  [ -f "$STATE/uv.done" ] && rt=$((RUNTIME_WEIGHT / 40))
  if [ -f "$STATE/python.done" ]; then
    rt=$((RUNTIME_WEIGHT / 20 + venv_kb * 1024))
    [ "$rt" -le "$RUNTIME_WEIGHT" ] || rt=$RUNTIME_WEIGHT
  fi
  echo "$rt"
}

progress_writer() {
  local tick=0 venv_kb=0 phase
  trap 'exit 0' TERM
  while :; do
    if [ $((tick % 3)) -eq 0 ] && [ -f "$STATE/python.done" ] && [ ! -f "$STATE/runtime.done" ] && [ -d "$H/venv" ]; then
      venv_kb="$(du -sk "$H/venv" 2>/dev/null | awk '{print $1}')" || venv_kb=0
      venv_kb="${venv_kb:-0}"
    fi
    phase=model
    [ -f "$STATE/runtime.done" ] || phase=runtime
    local mb rb
    mb="$(model_bytes 2>/dev/null)"; rb="$(runtime_bytes "$venv_kb" 2>/dev/null)"
    write_json "$phase" $(( ${mb:-0} + ${rb:-0} )) "$TOTAL" ""
    tick=$((tick + 1))
    sleep 1
  done
}

# --- a-c: the runtime -------------------------------------------------------------------------
uv_ok() { [ -x "$1" ] && [ "$("$1" --version 2>/dev/null | awk '{print $2}')" = "$UV_VERSION" ]; }

runtime_worker() {
  export UV_CACHE_DIR="${MERIDIAN_HANDS_UV_CACHE:-$H/cache}"
  export UV_PYTHON_INSTALL_DIR="$H/python"
  export UV_PYTHON_BIN_DIR="$H/python/bin"
  export UV_PROJECT_ENVIRONMENT="$H/venv"
  export UV_PYTHON_DOWNLOADS=manual
  export UV_NO_CONFIG=1
  export UV_LINK_MODE=clone
  export UV_MANAGED_PYTHON=1
  export UV_NO_PROGRESS=1
  export UV_HTTP_TIMEOUT=60
  unset VIRTUAL_ENV CONDA_PREFIX PYTHONPATH PYTHONHOME UV_INDEX_URL UV_EXTRA_INDEX_URL PIP_INDEX_URL || true

  # a) uv
  mkdir -p "$H/uv"
  if ! uv_ok "$UVBIN"; then
    rm -f "$UVBIN.tmp"
    if [ -n "${MERIDIAN_HANDS_UV:-}" ]; then
      log "uv: copying $MERIDIAN_HANDS_UV"
      cp "$MERIDIAN_HANDS_UV" "$UVBIN.tmp"
    else
      local dl try=1
      dl="$(mktemp -d "$H/uv/dl.XXXXXX")"
      log "uv: downloading $UV_URL"
      until "${CURL[@]}" --retry 5 -o "$dl/uv.tar.gz" "$UV_URL" </dev/null; do
        [ $try -lt 6 ] || { rm -rf "$dl"; fail "Не удалось скачать файлы $NAME. Проверьте интернет и попробуйте ещё раз." "uv download failed"; }
        sleep $((try * 5)); try=$((try + 1))
      done
      [ "$(sha256 "$dl/uv.tar.gz")" = "$UV_SHA256" ] || { rm -rf "$dl"; fail "Не удалось скачать файлы $NAME. Попробуйте ещё раз." "uv tarball sha256 mismatch"; }
      tar -xzf "$dl/uv.tar.gz" -C "$dl"
      mv -f "$dl/uv-aarch64-apple-darwin/uv" "$UVBIN.tmp"
      rm -rf "$dl"
    fi
    chmod 755 "$UVBIN.tmp"
    uv_ok "$UVBIN.tmp" || fail "Не удалось подготовить $NAME. Подробности в журнале." "uv is not $UV_VERSION: $("$UVBIN.tmp" --version 2>&1 || true)"
    mv -f "$UVBIN.tmp" "$UVBIN"
  fi
  : >"$STATE/uv.done"
  log "uv: $("$UVBIN" --version)"

  # b) python
  log "python: install $PY"
  "$UVBIN" python install --no-bin "$PY" </dev/null ||
    fail "Не удалось скачать файлы $NAME. Проверьте интернет и попробуйте ещё раз." "uv python install $PY failed"
  : >"$STATE/python.done"

  if [ -n "${MERIDIAN_HANDS_VENV_SEED:-}" ] && [ ! -e "$H/venv" ] && [ -f "$MERIDIAN_HANDS_VENV_SEED/pyvenv.cfg" ]; then
    log "venv: cloning $MERIDIAN_HANDS_VENV_SEED"
    rm -rf "$H/venv.tmp"
    cp -c -R "$MERIDIAN_HANDS_VENV_SEED" "$H/venv.tmp"
    sed -i '' "s|^home = .*|home = $H/python/$PY/bin|" "$H/venv.tmp/pyvenv.cfg"
    ln -sfn "$H/python/$PY/bin/python3.13" "$H/venv.tmp/bin/python"
    mv "$H/venv.tmp" "$H/venv"
  fi

  # c) the app and its venv: never older than what is installed (a newer runtime stays as it is)
  mkdir -p "$H/app"
  local bundle_stamp installed_stamp
  bundle_stamp="$(cat "$SRC/BUILD_STAMP" 2>/dev/null || echo 0)"
  installed_stamp="$(cat "$H/app/BUILD_STAMP" 2>/dev/null || echo 0)"
  if [ "$installed_stamp" -gt 0 ] && [ "$installed_stamp" -ge "$bundle_stamp" ] &&
     "$H/venv/bin/python" -I -c "import meridian_hands.server" </dev/null 2>/dev/null; then
    log "sync: kept the installed runtime (stamp $installed_stamp >= bundle $bundle_stamp)"
    : >"$STATE/runtime.done"
    log "runtime: done"
    return 0
  fi
  for f in pyproject.toml uv.lock README.md model_files.tsv; do
    rsync -a "$SRC/$f" "$H/app/$f"
  done
  rsync -a --delete --exclude __pycache__ "$SRC/src/" "$H/app/src/"
  # The app's own package always goes in again: uv would otherwise keep an older build when only src/ changed.
  log "sync: $H/venv"
  "$UVBIN" sync --project "$H/app" --frozen --no-dev --no-editable --reinstall-package meridian-hands --python "$PY" </dev/null ||
    fail "Не удалось установить $NAME. Проверьте интернет и попробуйте ещё раз." "uv sync failed"
  "$H/venv/bin/python" -I -c "import meridian_hands.server" </dev/null ||
    fail "Не удалось установить $NAME. Подробности в журнале." "the venv does not import meridian_hands"
  echo "$bundle_stamp" >"$H/app/BUILD_STAMP"
  : >"$STATE/runtime.done"
  log "runtime: done"
}

# --- d: the model -----------------------------------------------------------------------------
download_part() { # download_part <url> <part> <size>
  local url="$1" part="$2" size="$3" have fails=0 before
  while :; do
    have="$(fsize "$part")"
    if [ "$have" -gt "$size" ]; then rm -f "$part"; have=0; fi
    [ "$have" -lt "$size" ] || return 0
    before=$have
    if "${CURL[@]}" --retry 5 -C - -o "$part" "$url" </dev/null; then
      continue
    fi
    if [ "$(fsize "$part")" -gt "$before" ]; then fails=0; else fails=$((fails + 1)); fi
    [ $fails -lt 8 ] || return 1
    log "model: retry $url in $((fails * fails * 2))s"
    sleep $((fails * fails * 2))
  done
}

seed_for() { # seed_for <dir> <rel> <size>: a seed file of the right size, if any
  local s="${MERIDIAN_HANDS_SEED:-}" old="" c
  [ -n "$s" ] || return 1
  if [ "$1" = Dexter-1-0.8B ]; then old="$s/$2"; fi
  for c in "$s/$1/$2" "$old"; do
    if [ -n "$c" ] && [ -f "$c" ] && [ "$(fsize "$c")" = "$3" ]; then echo "$c"; return 0; fi
  done
  return 1
}

fetch_file() { # fetch_file <dir> <rel> <size> <sha>
  local dir="$1" rel="$2" size="$3" sha="$4" f part attempt seed
  f="$MODELS/$dir/$rel"
  part="$f.part"
  for attempt in 1 2; do
    if [ $attempt -eq 1 ] && [ "$(fsize "$part")" != "$size" ] && seed="$(seed_for "$dir" "$rel" "$size")"; then
      rm -f "$part"
      cp -c "$seed" "$part" || rm -f "$part"
    fi
    download_part "$(hf_base "$dir")/$rel" "$part" "$size" ||
      fail "Не удалось скачать модель $NAME. Проверьте интернет и попробуйте ещё раз." "download failed: $dir/$rel"
    if [ "$(sha256 "$part")" = "$sha" ]; then
      mv -f "$part" "$f"
      log "model: ok $dir/$rel"
      return 0
    fi
    log "model: sha256 mismatch for $dir/$rel (attempt $attempt)"
    rm -f "$part"
  done
  fail "Модель $NAME скачалась с ошибкой. Попробуйте ещё раз." "sha256 mismatch twice: $dir/$rel"
}

model_worker() {
  local dir rel size sha f
  while IFS=$'\t' read -r dir rel size sha; do
    [ -n "$dir" ] || continue
    f="$MODELS/$dir/$rel"
    mkdir -p "$(dirname "$f")"
    if [ -f "$f" ] && [ "$(fsize "$f")" = "$size" ]; then
      if [ $TRUSTED -eq 1 ] || [ "$(sha256 "$f")" = "$sha" ]; then continue; fi
      log "model: $dir/$rel changed; fetching again"
    fi
    rm -f "$f"
    fetch_file "$dir" "$rel" "$size" "$sha"
  done <"$STATE/model_files.tsv"
  : >"$STATE/model.done"
  log "model: done"
}

# --- run ----------------------------------------------------------------------------------------

if [ -n "${MERIDIAN_PARENT_PID:-}" ]; then
  (
    trap 'exit 0' TERM
    while kill -0 "$MERIDIAN_PARENT_PID" 2>/dev/null; do sleep 2; done
    kill -TERM $$ 2>/dev/null || true
  ) &
  PIDS="$PIDS $!"
fi

# Room on disk: the rest of the model plus the runtime if it is not there yet.
need=$((MODEL_TOTAL - $(model_bytes) + 200000000))
[ -z "${MERIDIAN_HANDS_SEED:-}" ] || need=200000000
[ -x "$H/venv/bin/python" ] || need=$((need + RUNTIME_WEIGHT + 300000000))
free_kb="$(df -k "$H" | awk 'NR==2{print $4}')"
if [ $((free_kb * 1024)) -lt "$need" ]; then
  gb=$(((need - free_kb * 1024) / 1000000000 + 1))
  log "ERROR: need $need bytes, free $((free_kb * 1024))"
  write_json error "$(model_bytes)" "$TOTAL" "Не хватает места на диске: освободите ещё $gb ГБ"
  FINISHED=1
  exit 1
fi

progress_writer &
WRITER=$!
PIDS="$PIDS $WRITER"
(trap 'echo $? >"$STATE/rt.rc"' EXIT; runtime_worker) &
RT=$!
(trap 'echo $? >"$STATE/mw.rc"' EXIT; model_worker) &
MW=$!
PIDS="$PIDS $RT $MW"

# Wait for both; the first failure stops the other (bash 3.2 has no wait -n).
rc_rt=""
rc_mw=""
while [ -z "$rc_rt" ] || [ -z "$rc_mw" ]; do
  if [ -z "$rc_rt" ] && { [ -f "$STATE/rt.rc" ] || ! kill -0 "$RT" 2>/dev/null; }; then
    rc_rt=0; wait "$RT" || rc_rt=$?
    [ $rc_rt -eq 0 ] || { [ -n "$rc_mw" ] || { kill -TERM "$MW" $(tree "$MW") 2>/dev/null || true; }; }
  fi
  if [ -z "$rc_mw" ] && { [ -f "$STATE/mw.rc" ] || ! kill -0 "$MW" 2>/dev/null; }; then
    rc_mw=0; wait "$MW" || rc_mw=$?
    [ $rc_mw -eq 0 ] || { [ -n "$rc_rt" ] || { kill -TERM "$RT" $(tree "$RT") 2>/dev/null || true; }; }
  fi
  if [ -z "$rc_rt" ] || [ -z "$rc_mw" ]; then sleep 1; fi
done
kill -TERM "$WRITER" 2>/dev/null || true
wait "$WRITER" 2>/dev/null || true

if [ $rc_rt -ne 0 ] || [ $rc_mw -ne 0 ] || [ ! -f "$STATE/runtime.done" ] || [ ! -f "$STATE/model.done" ]; then
  msg="$(cat "$STATE/error" 2>/dev/null || true)"
  log "failed: runtime=$rc_rt model=$rc_mw"
  write_json error "$(model_bytes)" "$TOTAL" "${msg:-Не удалось подготовить $NAME. Подробности в журнале.}"
  FINISHED=1
  exit 1
fi

printf '%s\n' "$VERSION" >"$H/ready.tmp" && mv -f "$H/ready.tmp" "$H/ready"
write_json done "$TOTAL" "$TOTAL" ""
FINISHED=1
rm -rf "$STATE"
log "done"
exit 0
