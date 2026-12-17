#!/bin/bash
# Real-app suite: ONLY on the coordinator's GO. The helper runs only the sidecar and the recorder;
# the harness, its checks and the cleanup run from this shell.
E=$(cd "$(dirname "$0")" && pwd)
: "${SD:?set SD to the Space Dive scratch dir (probe/, owner-profile/)}"; H=$SD/owner-profile/hands
export MERIDIAN_HANDS_PLAN_ONCE=$([ "${MODE:-loop}" = plan_once ] && echo 1 || echo 0)
TOOL="$H/Meridian Space Dive.app/Contents/MacOS/Meridian Space Dive"
OUT=$SD/e2e/real-${MODE:-loop}-$(date +%H%M%S); mkdir -p "$OUT"
export MERIDIAN_HANDS_INTENT_MODEL=$H/models/Qwen2.5-0.5B-Instruct-4bit
"$SD/probe/disclaim" "$TOOL" --run -- "$H/venv/bin/python" -I -u -m meridian_hands.ui --model "$H/models/Dexter-1-0.8B" \
  --socket "$OUT/hands.sock" --parent-pid $$ > "$OUT/sidecar.log" 2>&1 &
for i in $(seq 1 40); do grep -q "event tap on" "$OUT/sidecar.log" && break; sleep 0.5; done
"$SD/probe/disclaim" "$TOOL" --run -- /usr/local/bin/ffmpeg -hide_banner -loglevel error -f avfoundation -capture_cursor 1 \
  -capture_mouse_clicks 1 -framerate 15 -i "Capture screen 0:none" -vf scale=1440:-2 -c:v h264_videotoolbox -b:v 3M -t 1200 \
  "$OUT/suite.mp4" < /dev/null > /dev/null 2>&1 &
python3 -I "$E/real_suite.py" "$OUT" "$OUT/sidecar.log" "${1:-}"
pkill -INT -f "$OUT/suite.mp4"; sleep 2
pkill -f "$OUT/hands.sock"
python3 -I "$E/cleanup.py" "$OUT" "Space Dive test 2026-12-16"
echo "OUT=$OUT"
