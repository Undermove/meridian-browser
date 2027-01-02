"""Dexter on a live page in a headless tab, without the planner: a real click lands, a wait ends when the
page has drawn, a target that isn't there is given up in seconds. No real screen, no Claude.

usage: python check_live.py <dexter model dir>
"""
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from cdp import Tab, TabActuator  # noqa: E402

from meridian_hands import ocr  # noqa: E402
from meridian_hands.engine import Engine  # noqa: E402
from meridian_hands.model import load_runner  # noqa: E402
from meridian_hands.planner import Round, Task  # noqa: E402

PAGE = """<body style="font:20px system-ui;padding:60px"><h1>Orders</h1>
<button id=b style="font:20px system-ui;padding:14px 26px" onclick="n=(window.n||0)+1;setTimeout(()=>{
document.querySelector('main').innerHTML='<h2>Report</h2>'+'<p>Line of the report</p>'.repeat(12)},600)">Show report</button>
<button style="font:20px system-ui;padding:14px 26px">Cancel</button><main></main></body>"""


def main():
    page = Path(tempfile.mkdtemp()) / "page.html"
    page.write_text(PAGE)
    while not ocr.ready():
        time.sleep(0.1)
    engine, tab, bad = Engine(load_runner(Path(sys.argv[1]))), Tab(), 0
    try:
        tab.goto(page.as_uri())
        engine.warm(tab)
        task = Task("check", engine, tab, TabActuator(tab), ask=lambda p, i: "{}")
        for step, good in (({"tool": "pointer", "instruction": 'Click the "Show report" button'}, lambda r, s: tab.eval("window.n") == 1),
                           ({"tool": "wait", "seconds": 5}, lambda r, s: "settled" in r and s < 3),
                           ({"tool": "pointer", "instruction": 'Click the "Archive" button'},
                            lambda r, s: tab.eval("window.n") == 1 and s < 12)):
            t = time.perf_counter()
            said = task.run_step(step)
            took = time.perf_counter() - t
            ok = good(said, took)
            bad += not ok
            print("ok " if ok else "BAD", f"{took:.1f} s", step.get("instruction") or "wait 5", "->", said)
        # The next decision is made on the page the click led to, which here comes 0.6 s later.
        tab.goto(page.as_uri())
        t = time.perf_counter()
        task.step_and_report({"tool": "pointer", "instruction": 'Click the "Show report" button'}, Round("", []))
        task.let_it_draw()
        ok = bool(tab.eval("!!document.querySelector('main h2')"))
        bad += not ok
        print("ok " if ok else "BAD", f"{time.perf_counter() - t:.1f} s", "the report is there before the next look")
    finally:
        tab.close()
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()
