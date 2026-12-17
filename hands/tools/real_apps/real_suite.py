"""Real apps, unseen, no app-specific hacks. Runs ONLY on the coordinator's GO.
Runs from the shell, NOT under the Space Dive helper: every check and file operation uses tools that
already have permission (file system, `defaults`, AppleScript only where macOS already allows it,
checked first with ae_perm.py, which never prompts). The helper only runs the sidecar and the recorder.
Rules: never act in an already-open user document — each task first gets its own new throwaway
container with the unique TAG, or it is skipped. Confirmations are always declined (the product
has no way to say yes from the socket). A stop from the person (the product's input watch) aborts the run.
usage: python3 -I real_suite.py <out dir> <sidecar log> [task,…]"""
import json, os, socket, subprocess, sys, time

OUT, LOG = sys.argv[1], sys.argv[2]
ONLY = set(sys.argv[3].split(",")) if len(sys.argv) > 3 and sys.argv[3] else None
TAG = "Space Dive test 2026-12-16"
HERE = os.path.dirname(os.path.abspath(__file__))


def note(m):
    line = f"{time.strftime('%T')} SUITE {m}"
    print(line, flush=True)
    open(os.path.join(OUT, "suite.log"), "a").write(line + "\n")


def sock(req):
    s = socket.socket(socket.AF_UNIX); s.settimeout(5)
    s.connect(os.path.join(OUT, "hands.sock")); s.sendall((json.dumps(req) + "\n").encode())
    return json.loads(s.makefile().readline())


def perm(bid):
    return subprocess.run([sys.executable, "-I", os.path.join(HERE, "ae_perm.py"), bid], capture_output=True, text=True).stdout.strip()


def osa(bid, script):
    """AppleScript only where it can't prompt. Returns stdout, or None when not allowed."""
    if perm(bid) not in ("granted",):
        return None
    r = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=60)
    return r.stdout.strip() if r.returncode == 0 else None


def dark():
    return subprocess.run(["defaults", "read", "-g", "AppleInterfaceStyle"], capture_output=True, text=True).stdout.strip() == "Dark"


def log_lines(n0=0):
    return open(LOG, encoding="utf-8", errors="replace").read().splitlines()[n0:]


def person_stopped(lines):
    return any("stop requested" in ln and "suite" not in ln for ln in lines)


# ---- tasks: (name, prepare -> bool (False = skip), goal, check -> True/False/None) ----
DESK = os.path.expanduser(f"~/Desktop/{TAG}")


def cal_prepare():
    # A throwaway calendar of our own; the event goes there.
    # Needs Calendar already running (no app launches from the harness).
    return osa("com.apple.iCal", f'tell application "Calendar" to if not (exists calendar "{TAG}") then make new calendar with properties {{name:"{TAG}"}}') is not None


def cal_check():
    out = osa("com.apple.iCal", f'tell application "Calendar" to count (every event of calendar "{TAG}" whose summary contains "{TAG}")')
    return None if out is None else int(out or 0) > 0


TASKS = [
    ("finder", lambda: not os.path.exists(DESK), f"Создай папку «{TAG}» на рабочем столе", lambda: os.path.isdir(DESK)),
    ("calendar", cal_prepare, f"Добавь в календарь «{TAG}» встречу «{TAG}» завтра в 15:00", cal_check),
    # Notes: skipped until the owner allows automating Notes (needed to check and to clean up without a prompt).
    ("notes", lambda: perm("com.apple.Notes") == "granted", f"Создай новую заметку с текстом «{TAG}: купить хлеб»", lambda: None),
    ("browser", lambda: True, "Открой новую вкладку, найди «Meridian browser Arc alternative» и открой первую ссылку", lambda: None),
    ("dark", lambda: not dark(), "Включи тёмную тему", dark),
    ("light", lambda: dark(), "Верни светлую тему", lambda: not dark()),
    # Holst: only in a new board titled TAG that the task creates itself; deleting it later is the owner's call.
    ("holst", lambda: os.environ.get("SUITE_HOLST") == "1",
     f"В Холсте создай новую пустую доску «{TAG}», а в ней новый фрейм", lambda: None),
]


def run_one(goal, timeout=180):
    n0 = len(log_lines())
    t0 = time.monotonic()
    sock({"op": "task", "goal": goal})
    while time.monotonic() - t0 < timeout:
        lines = log_lines(n0)
        if any("task thread ended" in ln for ln in lines) or person_stopped(lines):
            break
        try:
            if sock({"op": "status"}).get("confirm_open"):
                note("confirmation asked: declined")
                sock({"op": "decline"})
        except Exception:
            pass
        time.sleep(0.5)
    lines = log_lines(n0)
    steps = [ln for ln in lines if "planner step:" in ln]
    end = next((ln for ln in lines if "task end:" in ln), "")
    return time.monotonic() - t0, end, {
        "rounds": sum("planner asked" in ln for ln in lines) or None,
        "claude_calls": sum("planner asked" in ln for ln in lines) + sum("plan once: verified" in ln for ln in lines),
        "steps": len(steps), "ax": sum('"tool": "ax"' in ln for ln in steps),
        "dexter": sum('"tool": "pointer"' in ln for ln in steps),
        "blind": sum('"tool": "click"' in ln or '"tool": "drag"' in ln for ln in steps),
    }, person_stopped(lines)


card = {}
open(os.path.join(OUT, "was_dark"), "w").write("1" if dark() else "0")
for name, prepare, goal, check in TASKS:
    if ONLY and name not in ONLY:
        continue
    if not prepare():
        note(f"{name}: skipped (no own throwaway container, or it can't be checked/cleaned without a prompt)")
        card[name] = {"ok": "skipped"}
        continue
    note(f"{name}: {goal}")
    secs, end, stats, stopped = run_one(goal)
    if stopped:
        note("ABORT: stopped by the person")
        card[name] = {"ok": "aborted"}
        break
    ok = check()
    card[name] = {"ok": ok, "seconds": round(secs, 1), **stats, "end": end[-160:]}
    note(f"{name}: ok={ok} {secs:.1f}s {stats}")
    time.sleep(1.5)
note("SCORECARD " + json.dumps(card, ensure_ascii=False))
