"""OpenSkydive-style batches: streaming, edit by id, look, area, starting on a partial phrase."""
import json
import threading

from PIL import Image

from meridian_hands import planner
from meridian_hands.actuators import NullActuator
from meridian_hands.planner import AreaActuator, AreaSource, Task, apply_edit


class Src:
    origin = (100.0, 50.0)

    def grab(self):
        return Image.new("RGB", (1600, 1000))


def streamed(replies, calls, hook=None):
    def ask(prompt, image):
        calls.append(prompt)
        reply = replies[min(len(calls) - 1, len(replies) - 1)]
        text = json.dumps(reply, ensure_ascii=False)
        for i in range(0, len(text), 7):
            yield text[i:i + 7]
        if hook:
            hook(len(calls))
    ask.streams = True
    return ask


def test_apply_edit_replaces_appends_and_removes_by_id():
    q = [{"sid": "s2", "tool": "type", "text": "a"}, {"sid": "s3", "tool": "key", "keys": ["enter"]}]
    out = apply_edit(q, {"set": [{"sid": "s2", "tool": "type", "text": "b"}, {"sid": "s9", "tool": "wait"}],
                         "remove": ["s3"]})
    assert out == [{"sid": "s2", "tool": "type", "text": "b"}, {"sid": "s9", "tool": "wait"}]
    assert apply_edit(q, {}) == q


def test_a_correction_while_steps_play_edits_the_queue_without_a_restart():
    calls, act = [], NullActuator()
    task = None

    def type_text(text, act=act):
        act.log.append(("type", text))
        if text == "привет":  # the person corrects themself while the first step plays
            task.tell("нет, напиши «пока»")
    act.type_text = type_text
    replies = [
        {"steps": [{"sid": "s1", "tool": "type", "text": "привет"}, {"sid": "s2", "tool": "type", "text": "мир"},
                   {"sid": "s3", "tool": "key", "keys": ["enter"]}], "say": "", "done": False},
        {"edit": {"set": [{"sid": "s2", "tool": "type", "text": "пока"}], "remove": ["s3"]}, "say": "Исправляю"},
        {"steps": [], "say": "Готово", "done": True},
    ]
    task = Task("Напиши привет мир", None, Src(), act, ask=streamed(replies, calls))
    out = task.run()
    typed = [e[1] for e in act.log if e[0] == "type"]
    assert out["outcome"] == "done" and typed == ["привет", "пока"]
    assert not any(e[0] == "keys" for e in act.log)  # the removed Return never played
    assert "YOUR STEPS ARE PLAYING" in calls[1] and '"sid": "s2"' in calls[1] and "пока" in calls[1]
    assert task.steers == 1


def test_a_steer_that_stops_plans_again_from_a_new_image():
    calls, act = [], NullActuator()
    task = None

    def type_text(text, act=act):
        act.log.append(("type", text))
        task.tell("стой, не туда")
    act.type_text = type_text
    replies = [{"steps": [{"sid": "s1", "tool": "type", "text": "a"}, {"sid": "s2", "tool": "type", "text": "b"}],
                "say": "", "done": False},
               {"stop": True, "say": "Понял"},
               {"steps": [], "say": "Остановился", "done": True}]
    task = Task("t", None, Src(), act, ask=streamed(replies, calls))
    out = task.run()
    assert out["outcome"] == "done" and [e[1] for e in act.log if e[0] == "type"] == ["a"]
    assert "стой, не туда" in calls[2]  # the next round sees what was said


def test_look_crops_the_next_frame_and_maps_clicks_back():
    calls, act = [], NullActuator()
    replies = [{"steps": [], "look": {"x": 100, "y": 100, "w": 200, "h": 100}, "say": "", "done": False},
               {"steps": [{"tool": "click", "x": 384, "y": 192}], "say": "", "done": False},
               {"steps": [], "say": "ok", "done": True}]
    task = Task("проверь жирный", None, Src(), act, ask=streamed(replies, calls))
    task.run()
    # first image: 1600 px wide at 768 → k = 1600/768; the look area is (208..625, 208..417) of the frame,
    # shown 768 wide; the click at its centre lands at the centre of that area.
    press = next(e for e in act.log if e[0] == "press")
    assert abs(press[1] - 417) <= 2 and abs(press[2] - 313) <= 2


def test_area_limits_dexter_to_part_of_the_screen():
    src = Src()
    task = Task("t", None, src, NullActuator(), ask=lambda p, i: "{}")
    task.planner_scale = 0.5
    box = task.area_box({"x": 10, "y": 20, "w": 100, "h": 50})
    assert box == (20.0, 40.0, 200.0, 100.0)
    assert task.area_box({"x": 0, "y": 0, "w": 5, "h": 5}) is None
    a = AreaSource(src, box)
    assert a.grab().size == (200, 100) and a.origin == (120.0, 90.0)
    act = NullActuator()
    AreaActuator(act, 20, 40).press(5, 5, "left", 1)
    assert act.log[-1] == ("press", 25, 45, "left", 1)


def test_impossible_pointer_ends_the_batch(monkeypatch):
    class Eng:
        def play(self, *a, **k):
            from meridian_hands.engine import Pointer, Result
            return Result("impossible"), Pointer(NullActuator(), (0, 0))

        def warm(self, s):
            return 0
    calls, act = [], NullActuator()
    replies = [{"steps": [{"tool": "pointer", "instruction": "Click \"Nope\""}, {"tool": "type", "text": "x"}],
                "say": "", "done": False},
               {"steps": [], "say": "не нашёл", "done": False, "failed": True}]
    task = Task("t", Eng(), Src(), act, ask=streamed(replies, calls))
    monkeypatch.setattr(planner, "settle", lambda *a, **k: "settled")
    task.run()
    assert not any(e[0] == "type" for e in act.log)


def test_started_on_a_partial_it_waits_for_the_rest():
    calls, act = [], NullActuator()
    task = Task("Открой чат", None, Src(), act, ask=None)
    task.speaking = True

    def hook(n):
        if n == 1:
            threading.Timer(0.2, lambda: task.tell("Открой чат инфраструктура и напиши привет")).start()
    replies = [{"steps": [], "say": "", "done": False},
               {"steps": [{"sid": "s1", "tool": "type", "text": "привет"}], "say": "", "done": False},
               {"steps": [], "say": "Готово", "done": True}]
    task.ask = streamed(replies, calls, hook)
    out = task.run()
    assert "STILL SPEAKING" in calls[0] and "STILL SPEAKING" not in calls[1]
    assert "Открой чат инфраструктура и напиши привет" in calls[1]
    assert out["outcome"] == "done" and ("type", "привет") in act.log
