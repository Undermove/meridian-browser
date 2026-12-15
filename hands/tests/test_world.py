"""The screen as text: ax steps by id, success checks without an extra round, skills, routing."""

import json
import threading

from meridian_hands import planner
from meridian_hands.actuators import NullActuator
from meridian_hands.ax import Snapshot
from meridian_hands.skills import Skills, key


class FakeWorld:
    def __init__(self):
        self.state = {"chat": "", "input": ""}
        self.acted = []

    def snapshot(self):
        items = {"e1": {"role": "TextField", "label": "Search chats", "frame": (0, 0, 100, 20), "el": 1},
                 "e2": {"role": "Option", "label": "C# Short Posts Chat", "frame": (0, 30, 100, 20), "el": 2}}
        if self.state["chat"]:
            items["e3"] = {"role": "Heading", "label": self.state["chat"], "frame": (200, 0, 100, 20), "el": 3}
        return Snapshot(items, "Chat", "Browser")

    def act(self, snap, eid, do, value="", actuator=None, origin=(0, 0)):
        self.acted.append((eid, do, value))
        if eid == "e2":
            self.state["chat"] = "C# Short Posts Chat"
        return "clicked"


class FakeSource:
    origin = (0.0, 0.0)

    def grab(self):
        from PIL import Image
        return Image.new("RGB", (800, 500))


def script_ask(replies):
    calls = []

    def ask(prompt, image):
        calls.append(prompt)
        yield json.dumps(replies[min(len(calls) - 1, len(replies) - 1)])

    ask.streams = True
    return ask, calls


def test_a_script_with_an_expectation_needs_one_planner_call(tmp_path):
    world = FakeWorld()
    ask, calls = script_ask([{"steps": [{"tool": "ax", "id": "e2", "do": "click"}], "say": "Открыл",
                              "done": False, "expect": {"text": "C# Short Posts Chat"}}])
    skills = Skills(tmp_path / "skills.json")
    task = planner.Task("Открой чат C# Short Posts Chat", None, FakeSource(), NullActuator(), ask,
                        world=world, skills=skills)
    result = task.run()
    assert result["outcome"] == "done" and len(calls) == 1
    assert "[e2] Option «C# Short Posts Chat»" in calls[0]
    assert skills.find("Открой чат C# Short Posts Chat", "Browser")["steps"][0]["label"] == "C# Short Posts Chat"


def test_a_skill_replays_without_the_planner(tmp_path):
    world = FakeWorld()
    skills = Skills(tmp_path / "skills.json")
    skills.save("открой чат C# Short Posts Chat", "Browser", [{"tool": "ax", "label": "C# Short Posts Chat", "do": "click"}],
                {"text": "C# Short Posts Chat"})
    smart, calls = script_ask([{"steps": [], "say": "", "done": True}])
    ask = planner.routed("Открой чат C# Short Posts Chat", None, smart,
                         skills.find("Открой чат C# Short Posts Chat", "Browser"))
    task = planner.Task("Открой чат C# Short Posts Chat", None, FakeSource(), NullActuator(), ask, world=world)
    assert task.run()["outcome"] == "done"
    assert calls == []  # no planner at all
    assert world.acted == [("e2", "click", "")]


def test_short_requests_go_to_the_fast_model_first():
    fast, fcalls = script_ask([{"steps": [], "say": "ok", "done": True}])
    smart, scalls = script_ask([{"steps": [], "say": "ok", "done": True}])
    list(planner.routed("Открой Telegram", fast, smart)("p", "i"))
    assert len(fcalls) == 1 and not scalls
    long_goal = "Напиши Андрею письмо о том что созвон переносится на пятницу и приложи отчёт"
    list(planner.routed(long_goal, fast, smart)("p", "i"))
    assert len(scalls) == 1


def test_skill_keys_ignore_politeness():
    assert key("Можешь, пожалуйста, открыть чат", "Telegram") == key("открыть чат", "Telegram")
    s = Skills.__new__(Skills)
    s.lock = threading.Lock()


def test_real_mac_steps_never_run_from_a_stand_in():
    task = planner.Task.__new__(planner.Task)
    task.actuator = NullActuator()
    task.stop = threading.Event()
    task.source = FakeSource()
    for step in ({"tool": "app", "name": "Finder"}, {"tool": "open", "target": "https://example.com"},
                 {"tool": "windows"}, {"tool": "display", "index": 1}):
        assert task.run_step(step).startswith("failed"), step


def test_send_is_always_asked_even_if_the_planner_forgets():
    asked = []
    task = planner.Task("Отправь", None, FakeSource(), NullActuator(), lambda p, i: "",
                        confirm=lambda q: asked.append(q) or False, world=FakeWorld())
    task.snap = Snapshot({"e9": {"role": "Button", "label": "Send", "frame": (0, 0, 10, 10), "el": 9},
                          "e10": {"role": "TextField", "label": "Message", "frame": (0, 20, 10, 10), "el": 10}})
    assert task.run_step({"tool": "ax", "id": "e9", "do": "press"}) == "declined"
    assert task.run_step({"tool": "key", "keys": ["return"]}) == "declined"
    assert task.run_step({"tool": "pointer", "instruction": 'Click "Удалить навсегда"'}) == "declined"
    assert len(asked) == 3
    assert task.run_step({"tool": "ax", "id": "e10", "do": "click"}) != "declined"
