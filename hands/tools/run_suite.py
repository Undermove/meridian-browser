"""The acceptance suite (the Skydive demo's scenarios on stand-ins), in a headless tab: no real
screen, no real input, nothing sent anywhere. Each scenario is one conversation (as a voice
session is); each phrase goes the way speech does: the fast path when it matches, else the
planner. Confirmations are declined. Prints a JSON line per phrase and a scorecard.

usage: python -I run_suite.py <dexter model dir> [scenario,…]
"""
import json
import os
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from cdp import Tab, TabActuator, TabAX  # noqa: E402

from meridian_hands.engine import Engine  # noqa: E402
from meridian_hands.intents import match  # noqa: E402
from meridian_hands.model import load_runner  # noqa: E402
from meridian_hands.planner import Task, claude_session, routed  # noqa: E402
from meridian_hands.skills import Skills  # noqa: E402
from meridian_hands.ui import classify  # noqa: E402

MODE = os.environ.get("SUITE_MODE", "loop")  # loop (today) | plan_once (the A/B experiment)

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
    # The owner's 21:06 Docs moment, on a stand-in document (his phrases, lightly cleaned), with musing between.
    "poem": ("poem.html", [
        "Выдели слово «чудное» в первой строке и сделай его жирным",
        "Блин, слушай, ну кажется, это провал.",
        "Замени вторую строку на «Передо мной возникла ты,»",
        "Мне это пока, конечно, не используемо.",
        "Сделай курсивом строку «Как гений чистой красоты»",
    ], lambda st, log: {
        "bold word": bool(re.search(r"<(b|strong)>\s*чудное\s*</(b|strong)>", st.get("html") or "")),
        "musing ignored": log[1]["path"] == "ignored" and log[3]["path"] == "ignored",
        "line replaced": "Передо мной возникла ты" in (st.get("text") or "") and "явилась" not in (st.get("text") or ""),
        "italic line": bool(re.search(r"<(i|em)>\s*Как гений чистой красоты", st.get("html") or "")),
        "rest intact": "Звучал мне долго голос нежный" in (st.get("text") or ""),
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
    fast = claude_session(os.environ["SUITE_FAST"]) if os.environ.get("SUITE_FAST") else None
    world = TabAX(tab) if os.environ.get("SUITE_WORLD") == "1" else None
    skills = Skills(Path(os.environ["SUITE_SKILLS"])) if os.environ.get("SUITE_SKILLS") else None
    repeat = int(os.environ.get("SUITE_REPEAT", "1"))
    card = {}
    try:
        for name, (pg, phrases, verify) in [kv for kv in SCENARIOS.items() for _ in range(repeat)]:
            if only and name not in only:
                continue
            tab.goto(page(pg))
            time.sleep(0.5)
            ask.keep(True)
            ask.warm()
            if fast is not None:
                fast.keep(True)
                fast.warm()
            log = []
            t_scn = time.perf_counter()
            for phrase in phrases:
                intent = match(phrase)
                events, confirms = [], []
                if intent is None and classify(phrase) != "instruction":  # as the voice session does
                    entry = {"scenario": name, "phrase": phrase, "path": "ignored", "outcome": "ignored", "say": "",
                             "seconds": 0.0, "rounds": 0, "claude_calls": 0, "steps": [], "outcomes": [], "confirm": []}
                    log.append(entry)
                    print(json.dumps(entry, ensure_ascii=False), flush=True)
                    continue
                if intent and intent.kind in ("keys", "press", "scroll"):
                    plan_ask = fixed(intent.steps)
                else:
                    replay = skills.find(phrase, "Browser") if skills is not None else None
                    plan_ask = routed(phrase, fast, ask, replay) if (fast is not None or replay) else ask
                task = Task(phrase, engine_box.get("e"), tab, TabActuator(tab), plan_ask,
                            confirm=lambda q, c=confirms: c.append(q) or False,
                            news=lambda e, ev=events: ev.append({**e, "_t": time.perf_counter()}) if e["kind"] != "pointer" else None,
                            engine_loader=engine_loader, world=world, skills=skills)
                task.plan_once = MODE == "plan_once"
                task.verify_async = False  # the final check runs inline here, so a miss is replanned and counted
                t = time.perf_counter()
                result = task.run()
                steps = [e["step"] for e in events if e["kind"] == "step"]
                outcomes = [e["outcome"] for e in events if e["kind"] == "step"]
                plans = [e["think_s"] for e in events if e["kind"] == "plan"]
                entry = {"scenario": name, "phrase": phrase, "path": "fast" if intent and intent.kind in ("keys", "press", "scroll") else "planner",
                         "outcome": result["outcome"], "say": result.get("say", ""), "seconds": round(time.perf_counter() - t, 1),
                         "rounds": result.get("rounds"),
                         "claude_calls": 0 if intent and intent.kind in ("keys", "press", "scroll") else
                         max(1, result.get("rounds") or 0) + getattr(task, "verifies", 0),
                         "first_plan_s": plans[0] if plans else None,
                         "first_action_s": (next((round(e["_t"] - t, 2) for e in events if e["kind"] == "plan"), None)
                                            if any(e["kind"] == "step" for e in events) else None),
                         "planner_rounds": [{k: v for k, v in e.items() if k not in ("kind", "_t")} for e in events if e["kind"] == "metrics"],
                         "steps": steps, "outcomes": outcomes, "dexter_steps": sum(1 for s in steps if s.get("tool") == "pointer"),
                         "ax_steps": sum(1 for s in steps if s.get("tool") == "ax"),
                         "confirm": confirms}
                log.append(entry)
                print(json.dumps(entry, ensure_ascii=False), flush=True)
            state = tab.eval("window.__state || {}") or {}
            checks = verify(state, log)
            card[name + (f"#{sum(1 for k in card if k.startswith(name))+1}" if name in card else "")] = {"checks": checks, "passed": all(checks.values()), "seconds": round(time.perf_counter() - t_scn, 1),
                          "claude_calls": sum(e.get("claude_calls", 0) for e in log), "mode": MODE,
                          "per_phrase_s": [e["seconds"] for e in log]}
            print(json.dumps({"scenario": name, **list(card.values())[-1], "state": state}, ensure_ascii=False, default=str), flush=True)
            ask.keep(False)
            if fast is not None:
                fast.keep(False)
            # A fresh page for the next pass of the same scenario.
    finally:
        tab.close()
    print("SCORECARD " + json.dumps(card, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
