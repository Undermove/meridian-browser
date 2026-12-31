"""Dexter that finds nothing to press gives up in seconds, and the planner is told what to do instead."""

import threading
import types

import numpy as np
from PIL import Image

from meridian_hands import engine as engine_mod
from meridian_hands.actuators import NullActuator
from meridian_hands.engine import IDLE_S, Engine, Result
from meridian_hands.frames import ImageSource
from meridian_hands.planner import Task

SCREEN = ImageSource(Image.new("RGB", (1280, 800), "white"))


def engine(monkeypatch, row):
    """An engine whose model always answers with this row."""
    class State:
        def __init__(self, *_): pass
        def begin(self, *_): pass
        def observe(self, *_): pass
        def take_call(self): return types.SimpleNamespace(fire=None)

    monkeypatch.setattr(engine_mod, "ConnectionState", State)
    answer = types.SimpleNamespace(actions=np.array([row] * 6, dtype=float), task_status=(1.0, 0.0, 0.0))
    return Engine(types.SimpleNamespace(run=lambda _: answer,
                                        checkpoint=types.SimpleNamespace(control_hz=30, chunk_size=6, action_offset=2)))


def test_no_press_ends_early(monkeypatch):
    result, _ = engine(monkeypatch, [0.5, 0.5, 0, 0, 0]).play('Click "Nope"', SCREEN, NullActuator())
    assert result.outcome == "idle" and result.press is None
    assert result.virtual_s <= IDLE_S + 0.05


def test_a_held_button_or_a_scroll_plays_on(monkeypatch):
    for row in ([0.5, 0.5, 1, 0, 0], [0.5, 0.5, 0, 0, 1]):
        result, _ = engine(monkeypatch, row).play("Drag or scroll", SCREEN, NullActuator(), timeout_s=2)
        assert result.outcome == "timeout"


def step(instruction, outcome="idle"):
    eng = types.SimpleNamespace(play=lambda *a, **k: (Result(outcome), types.SimpleNamespace(x=1, y=1)))
    task = Task("x", eng, SCREEN, NullActuator(), ask=lambda p, i: "{}")
    task.stop = threading.Event()
    return task.run_step({"tool": "pointer", "instruction": instruction})


def test_the_planner_hears_that_nothing_was_found():
    assert step('Click "Nope"').startswith("failed: found nothing")
    assert step("Hover over the chart") == "pointer moved"
    assert step('Click "Save"', "released") == "released"
