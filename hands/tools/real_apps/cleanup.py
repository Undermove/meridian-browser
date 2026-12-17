"""After the suite, OUTSIDE Space Dive: delete only the throwaway items carrying the exact test TAG
and restore the appearance. Never prompts: an app we may not automate without asking is skipped
and reported as a leftover. usage: python3 -I cleanup.py <out dir> <tag>"""
import os, subprocess, sys
OUT, TAG = sys.argv[1], sys.argv[2]
HERE = os.path.dirname(os.path.abspath(__file__))
def log(m):
    print("CLEANUP", m, flush=True); open(os.path.join(OUT, "suite.log"), "a").write("CLEANUP " + m + "\n")
def perm(bid):
    return subprocess.run([sys.executable, "-I", os.path.join(HERE, "ae_perm.py"), bid], capture_output=True, text=True).stdout.strip()
def osa(bid, script):
    p = perm(bid)
    if p == "not_running":
        return "not running (nothing to clean)"
    if p != "granted":
        return f"SKIPPED ({p}): leftover for the owner"
    r = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=60)
    return f"rc={r.returncode} {r.stdout.strip()} {r.stderr.strip()[:160]}"
log("notes: " + osa("com.apple.Notes", f'tell application "Notes" to delete (every note whose name contains "{TAG}")'))
log("calendar: " + osa("com.apple.iCal", f'''tell application "Calendar"
  repeat with c in calendars
    try
      delete (every event of c whose summary contains "{TAG}")
    end try
  end repeat
  if exists calendar "{TAG}" then delete calendar "{TAG}"
end tell'''))
import shutil
d = os.path.expanduser(f"~/Desktop/{TAG}")
if os.path.isdir(d):
    shutil.rmtree(d); log("desktop folder removed")
want = open(os.path.join(OUT, "was_dark")).read().strip() == "1" if os.path.exists(os.path.join(OUT, "was_dark")) else None
now = subprocess.run(["defaults", "read", "-g", "AppleInterfaceStyle"], capture_output=True, text=True).stdout.strip() == "Dark"
if want is not None and now != want:
    log("appearance: " + osa("com.apple.systemevents", 'tell application "System Events" to tell appearance preferences to set dark mode to ' + ("true" if want else "false")))
else:
    log(f"appearance as before (dark={now})")
