"""End to end in a headless tab: planner (claude -p) + Dexter-1 + lockstep, no real screen.

usage: python -I e2e_tab.py <model_dir> <pages_dir>
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from cdp import Tab, TabActuator  # noqa: E402

from meridian_hands.engine import Engine  # noqa: E402
from meridian_hands.model import load_runner  # noqa: E402
import os  # noqa: E402

from meridian_hands.planner import Task, claude_ask, claude_session, claude_stream  # noqa: E402

TASKS = [
    ("form", 4, "Create the account: full name Dmitry Petrov, email dmitry@example.com, agree to the terms, then submit.",
     "(() => { const v = s => document.querySelector(`[data-id=${s}]`); return { name: v('name').value, email: v('email').value, agree: v('agree').checked, submitted: window.__events.some(e => e.kind === 'click' && e.id === 'submit') }; })()"),
    ("search", 5, "Search the store for nordic and open the Nordic cabinet result.",
     "(() => ({ query: window.__state.query, opened: window.__events.some(e => e.kind === 'click' && e.id === 'r:Nordic cabinet') }))()"),
    ("dropdown", 6, "Set the shipping country to Uruguay.",
     "(() => ({ country: window.__state.country }))()"),
]


def main():
    model_dir, pages = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
    engine = Engine(load_runner(model_dir))
    tab = Tab()
    model = os.environ.get('PLANNER', 'haiku')
    mode = os.environ.get('PLANNER_MODE', 'stream')
    ask = claude_session(model) if mode == 'session' else claude_stream(model) if os.environ.get('PIPELINE', '1') == '1' else claude_ask(model)
    if mode == 'session':
        ask.warm()  # as the bar opening does
    print('planner', model, 'pipelined', getattr(ask, 'streams', False), flush=True)
    try:
        only = set(sys.argv[3].split(',')) if len(sys.argv) > 3 else None
        for scene, seed, goal, check in TASKS:
            if only and scene not in only:
                continue
            tab.goto(f"file://{pages}/test.html?scene={scene}&seed={seed}")
            engine.warm(tab)
            if mode == 'session':
                ask.warm()
            events = []
            task = Task(goal, engine, tab, TabActuator(tab), ask, confirm=lambda q: True,
                        news=lambda e: events.append(e) if e["kind"] != "pointer" else None)
            t = time.perf_counter()
            result = task.run()
            state = tab.eval(check)
            plans = [e for e in events if e["kind"] == "plan"]
            print(json.dumps({"scene": scene, "result": result, "state": state,
                              "think_s": [p["think_s"] for p in plans],
                              "steps": [(e["step"].get("instruction") or e["step"].get("text") or e["step"].get("keys"), e["outcome"])
                                        for e in events if e["kind"] == "step"],
                              "wall_s": round(time.perf_counter() - t, 1)}, ensure_ascii=False), flush=True)
    finally:
        tab.close()


if __name__ == "__main__":
    main()
