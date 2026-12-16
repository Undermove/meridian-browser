"""Fast tests, no model, no screen: the pointer policy, the canvas fit, plan parsing, the plan loop."""
import json
import threading

import pytest
from PIL import Image

from meridian_hands.actuators import NullActuator
from meridian_hands.engine import Pointer, presses_twice
from meridian_hands.frames import CANVAS_H, CANVAS_W, Fit, compose
from meridian_hands.planner import PLANNER_MAX_SIDE, Task, parse_reply


def test_fit_letterboxes_and_maps_back():
    fit = Fit.of(900, 560)  # a window wider than 16:10
    assert fit.scale == pytest.approx(min(CANVAS_W / 900, CANVAS_H / 560))
    cx, cy = fit.to_canvas(450, 280)
    assert fit.to_source(cx, cy) == pytest.approx((450, 280))
    assert fit.to_source(-50, -50) == (0, 0)  # clamped into the window


def test_compose_draws_pointer_in_a_model_frame():
    jpeg, fit, canvas = compose(Image.new("RGB", (640, 400), "white"), (640, 400))
    assert canvas.size == (CANVAS_W, CANVAS_H)
    assert canvas.getpixel((642, 405))[0] < 60  # the arrow's dark body
    assert jpeg[:2] == b"\xff\xd8"


def test_pointer_click_press_then_release_ends_gesture():
    act = NullActuator()
    p = Pointer(act, (0, 0))
    fit = Fit.of(CANVAS_W, CANVAS_H)
    assert not p.apply([0.5, 0.5, 0.0, 0.0, 0.0], fit, 0.0)
    assert not p.apply([0.5, 0.5, 0.9, 0.0, 0.0], fit, 0.03)
    assert p.apply([0.5, 0.5, 0.1, 0.0, 0.0], fit, 0.07)
    kinds = [e[0] for e in act.log]
    assert kinds == ["move", "press", "release"]
    assert p.first_press == (640.0, 400.0, "left")


def test_double_press_counts_clicks_and_detects_double():
    act = NullActuator()
    p = Pointer(act, (640, 400))
    fit = Fit.of(CANVAS_W, CANVAS_H)
    for t, left in [(0, .9), (.03, .1), (.06, .9), (.1, .1)]:
        p.apply([0.5, 0.5, left, 0, 0], fit, t)
    presses = [e for e in act.log if e[0] == "press"]
    assert [e[4] for e in presses] == [1, 2]
    assert presses_twice([[0, 0, .9, 0, 0], [0, 0, .1, 0, 0], [0, 0, .9, 0, 0], [0, 0, .1, 0, 0]])


def test_scroll_accumulates_ticks_and_reports():
    act = NullActuator()
    p = Pointer(act, (640, 400))
    fit = Fit.of(CANVAS_W, CANVAS_H)
    p.apply([0.5, 0.5, 0, 0, -1.0], fit, 0)
    assert ("scroll", 640, 400, -1) in act.log
    assert p.state()[4] == -1.0 and p.state()[4] == 0.0


def test_parse_reply_takes_the_json_and_caps_steps():
    text = 'Sure:\n{"say":"ok","done":false,"steps":[' + ",".join(['{"tool":"wait"}'] * 15) + "]}"
    reply = parse_reply(text)
    assert len(reply["steps"]) == 12 and reply["done"] is False
    with pytest.raises(ValueError):
        parse_reply("no json here")


class FakeEngine:
    def __init__(self):
        self.played = []

    def play(self, instruction, source, actuator, **kw):
        self.played.append((instruction, kw.get("end")))

        class R:
            outcome = "released"
        class P:
            x, y = 1, 2
        return R(), P()


def test_task_loop_runs_plan_then_stops_when_planner_says_done():
    replies = iter([
        {"say": "Filling", "done": False, "steps": [{"tool": "pointer", "instruction": "Click \"Name\""},
                                                     {"tool": "type", "text": "Ann"}]},
        {"say": "Done", "done": True, "steps": []},
    ])
    act = NullActuator()
    eng = FakeEngine()
    task = Task("fill", eng, type("S", (), {"grab": lambda self: Image.new("RGB", (10, 10))})(), act,
                ask=lambda p, i: json.dumps(next(replies)))
    out = task.run()
    assert out["outcome"] == "done" and eng.played == [('Click "Name"', "release")]
    assert ("type", "Ann") in act.log


def test_consequential_step_needs_a_yes():
    reply = {"say": "", "done": False, "steps": [{"tool": "pointer", "instruction": "Click \"Send\"", "confirm": "Send it?"}]}
    eng = FakeEngine()
    task = Task("send", eng, type("S", (), {"grab": lambda self: Image.new("RGB", (10, 10))})(), NullActuator(),
                ask=lambda p, i: json.dumps(reply), confirm=lambda q: False)
    assert task.run()["outcome"] == "declined" and eng.played == []


def test_stop_before_a_round():
    task = Task("x", FakeEngine(), None, NullActuator(), ask=lambda p, i: "{}")
    task.stop.set()
    assert task.run()["outcome"] == "stopped"


def test_step_stream_yields_steps_as_they_complete():
    from meridian_hands.planner import StepStream

    s = StepStream()
    assert s.feed('{"steps":[{"tool":"pointer","instruction":"Click \\"A}\\" now"') == []
    got = s.feed('},{"tool":"type",')
    assert got == [{"tool": "pointer", "instruction": 'Click "A}" now'}]
    assert s.feed('"text":"x"}],"say":"ok","done":false}') == [{"tool": "type", "text": "x"}]
    assert s.feed("") == []


def test_streaming_task_runs_steps_while_planner_writes():
    from meridian_hands.planner import Task

    rounds = iter([['{"steps":[{"tool":"type",', '"text":"a"},{"tool":"type","text":"b"}],"say":"","done":false}'],
                   ['{"steps":[],"say":"done","done":true}']])

    def ask(prompt, image):
        yield from next(rounds)
    ask.streams = True
    act = NullActuator()
    task = Task("t", FakeEngine(), type("S", (), {"grab": lambda self: Image.new("RGB", (2000, 1000))})(), act, ask=ask)
    out = task.run()
    assert out["outcome"] == "done" and [e for e in act.log if e[0] == "type"] == [("type", "a"), ("type", "b")]
    assert task.planner_scale == PLANNER_MAX_SIDE / 2000


def test_a_double_click_is_not_cut_after_its_first_release():
    from meridian_hands.engine import presses_again

    rows = [[0, 0, .9, 0, 0], [0, 0, .1, 0, 0], [0, 0, .9, 0, 0], [0, 0, .1, 0, 0]]
    assert presses_again(rows[2:])      # after the first release, a second press follows
    assert not presses_again(rows[3:])  # after the second release, the gesture is over


def test_a_reply_can_say_the_goal_failed():
    from meridian_hands.planner import parse_reply

    r = parse_reply('{"steps":[],"say":"Второго монитора нет","done":false,"failed":true}')
    assert r["failed"] and not r["done"]
    assert parse_reply('{"steps":[],"say":"ok","done":true}')["failed"] is False


def _task_with(items, default=""):
    from meridian_hands.ax import Snapshot

    t = Task("x", FakeEngine(), None, NullActuator(), ask=lambda p, i: "{}")
    t.snap = Snapshot({f"e{i}": {"role": r, "label": lab, "frame": (0, 0, 9, 9), "el": None} for i, (r, lab) in enumerate(items)},
                      default_button=default)
    return t


def test_return_asks_only_when_it_can_send_or_hits_a_consequential_default():
    ret = {"tool": "key", "keys": ["enter"]}
    assert _task_with([("Button", "Delete"), ("TextField", "Title")]).consequential(ret) is None  # own event field
    assert _task_with([("Button", "Send")]).consequential(ret) == "Return here may send"
    assert _task_with([("Button", "Cancel")], default="Delete").consequential(ret) == "Delete"
    assert _task_with([("Button", "Delete")]).consequential({"tool": "ax", "id": "e0", "do": "press"}) == "Delete"


def test_open_takes_any_url_scheme():
    from meridian_hands.planner import is_url

    assert is_url("x-apple.systempreferences:com.apple.Appearance-Settings.extension")
    assert is_url("https://example.com") and is_url("mailto:a@b.c")
    assert not is_url("~/Desktop/x") and not is_url("/Users/x") and not is_url("C:\\x")
