"""Does the planner slow down over a long voice session? 20 phrases in one conversation on the
chat stand-in (headless tab), first-plan time per phrase. usage: python -I bench_long.py"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from cdp import Tab, TabActuator, TabAX  # noqa: E402

from meridian_hands.planner import Task, claude_session  # noqa: E402

PHRASES = ["Открой чат Dodo Knowledge Base", "Напиши: привет", "Сотри это", "Открой чат C# Short Posts Chat",
           "Напиши: тест", "Добавь эмодзи", "Сотри всё", "Найди чат Design", "Открой его", "Напиши: ок"] * 2

tab = Tab()
tab.goto(f"file://{Path(__file__).resolve().parent / 'suite' / 'pages' / 'chat.html'}")
time.sleep(0.5)
ask = claude_session("sonnet")
ask.keep(True)
ask.warm()
out = []
for i, phrase in enumerate(PHRASES):
    events = []
    task = Task(phrase, None, tab, TabActuator(tab), ask, confirm=lambda q: False,
                news=lambda e, ev=events: ev.append(e) if e["kind"] == "plan" else None, world=TabAX(tab))
    t = time.perf_counter()
    r = task.run()
    first = events[0]["think_s"] if events else None
    out.append(first)
    print(json.dumps({"i": i + 1, "phrase": phrase, "first_plan_s": first, "total_s": round(time.perf_counter() - t, 1),
                      "outcome": r["outcome"]}, ensure_ascii=False), flush=True)
tab.close()
print("FIRST5", out[:5], "LAST5", out[-5:])
