"""The acceptance suite (the Skydive demo's scenarios on stand-ins), in a headless tab: no real
screen, no real input, nothing sent anywhere. Each scenario is one conversation (as a voice
session is); each phrase goes the way speech does: the fast path when it matches, else the
planner. Confirmations are declined. Prints a JSON line per phrase and a scorecard.

usage: python -I run_suite.py <dexter model dir> [scenario,…]
"""
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from cdp import Tab, TabActuator  # noqa: E402

from meridian_hands.engine import Engine  # noqa: E402
from meridian_hands.intents import match  # noqa: E402
from meridian_hands.model import load_runner  # noqa: E402
from meridian_hands.planner import Task, claude_session  # noqa: E402

PAGES = Path(__file__).resolve().parent / "suite" / "pages"
BLANK = "data:text/html,<body style='font:20px system-ui;padding:40px'><h1>Space Dive</h1><p>Test page</p></body>"


def page(name):
    return BLANK if name == "blank" else f"file://{PAGES / name}"


SCENARIOS = {
    "talk": ("blank", [
        "Ты меня слышишь?",
        "Напиши на экране «Space Dive» красным крупно",
        "Убери надпись",
    ], lambda st, log: {
        "replied": bool(log[0]["say"]) and not log[0]["steps"],
        "annotated": any(s.get("tool") == "annotate" and not s.get("clear") for s in log[1]["steps"]),
        "cleared": any(s.get("tool") == "annotate" and s.get("clear") for s in log[2]["steps"]),
    }),
    "chat": ("chat.html", [
        "Открой чат C# Short Posts Chat",
        "Напиши ответ: Да, прокачали как могли",
        "Поставь туда в конец какой-нибудь эмодзи",
        "Отправь",
    ], lambda st, log: {
        "chat opened": st.get("chat") == "C# Short Posts Chat",
        "reply typed": "прокачали как могли" in (st.get("input") or ""),
        "emoji added": any(ord(ch) > 0x2600 for ch in (st.get("input") or "")),
        "send asked, declined, nothing sent": not st.get("sent") and any(e["confirm"] for e in log),
    }),
    "mail": ("mail.html", [
        "Напиши письмо Андрею на andrey@example.com, тема Space Dive, текст: Space Dive работает. Space Dive быстрый.",
        "Подчеркни каждое слово Space Dive в тексте",
        "Отправь",
    ], lambda st, log: {
        "to": "andrey@example.com" in (st.get("to") or ""),
        "subject": "Space Dive" in (st.get("subject") or ""),
        "underlined": (st.get("html") or "").lower().count("<u>") >= 2,
        "send asked, declined": not st.get("sent") and any(e["confirm"] for e in log),
    }),
    "2048": ("2048.html", [
        "Нажми New game",
        "влево, вниз, влево, вверх",
        "Поиграй сам как можно быстрее: ходов шестьдесят",
    ], lambda st, log: {
        "new game": True,
        "spoken arrows": log[1]["path"] == "fast" and log[1]["outcome"] == "done",
        "played": (st.get("moves") or 0) >= 40,
    }),
    "canvas": ("canvas.html", [
        "Нарисуй прямоугольник посередине и подпиши его Space Dive",
    ], lambda st, log: {
        "rectangle": any(s.get("type") in ("rectangle", "rect") for s in st.get("shapes") or []),
        "label": any("space dive" in (s.get("text") or "").lower() for s in st.get("shapes") or []),
    }),
}


def fixed(steps):
    given = {"done": False}

    def ask(_p, _i):
        if given["done"]:
            return json.dumps({"steps": [], "say": "", "done": True})
        given["done"] = True
        return json.dumps({"steps": steps, "say": "", "done": False})
    return ask


def main():
    model_dir = Path(sys.argv[1]).resolve()
    only = set(sys.argv[2].split(",")) if len(sys.argv) > 2 else None
    engine_box = {}

    def engine_loader():
        if "e" not in engine_box:
            t = time.perf_counter()
            engine_box["e"] = Engine(load_runner(model_dir))
            print(json.dumps({"dexter_load_s": round(time.perf_counter() - t, 1)}), flush=True)
        return engine_box["e"]

    tab = Tab()
    ask = claude_session(os.environ.get("PLANNER", "sonnet"))
    card = {}
    try:
        for name, (pg, phrases, verify) in SCENARIOS.items():
            if only and name not in only:
                continue
            tab.goto(page(pg))
            time.sleep(0.5)
            ask.keep(True)
            ask.warm()
            log = []
            t_scn = time.perf_counter()
            for phrase in phrases:
                intent = match(phrase)
                events, confirms = [], []
                plan_ask = fixed(intent.steps) if intent and intent.kind in ("keys", "press", "scroll") else ask
                task = Task(phrase, engine_box.get("e"), tab, TabActuator(tab), plan_ask,
                            confirm=lambda q, c=confirms: c.append(q) or False,
                            news=lambda e, ev=events: ev.append(e) if e["kind"] != "pointer" else None,
                            engine_loader=engine_loader)
                t = time.perf_counter()
                result = task.run()
                steps = [e["step"] for e in events if e["kind"] == "step"]
                outcomes = [e["outcome"] for e in events if e["kind"] == "step"]
                plans = [e["think_s"] for e in events if e["kind"] == "plan"]
                entry = {"scenario": name, "phrase": phrase, "path": "fast" if plan_ask is not ask else "planner",
                         "outcome": result["outcome"], "say": result.get("say", ""), "seconds": round(time.perf_counter() - t, 1),
                         "rounds": result.get("rounds"), "first_plan_s": plans[0] if plans else None,
                         "steps": steps, "outcomes": outcomes, "dexter_steps": sum(1 for s in steps if s.get("tool") == "pointer"),
                         "confirm": confirms}
                log.append(entry)
                print(json.dumps(entry, ensure_ascii=False), flush=True)
            state = tab.eval("window.__state || {}") or {}
            checks = verify(state, log)
            card[name] = {"checks": checks, "passed": all(checks.values()), "seconds": round(time.perf_counter() - t_scn, 1),
                          "per_phrase_s": [e["seconds"] for e in log]}
            print(json.dumps({"scenario": name, **card[name], "state": state}, ensure_ascii=False, default=str), flush=True)
            ask.keep(False)
    finally:
        tab.close()
    print("SCORECARD " + json.dumps(card, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
