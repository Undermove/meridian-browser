"""The next decision is made on what the action led to, not on the frame before it."""

import time

from PIL import Image, ImageDraw

from meridian_hands.actuators import NullActuator
from meridian_hands.planner import Task

BLANK = Image.new("RGB", (640, 400), "white")


def page(n=0):
    im = BLANK.copy()
    ImageDraw.Draw(im).rectangle((50, 20 + 30 * n, 500, 200 + 30 * n), fill="black")
    return im


class Screen:
    size = (640, 400)

    def __init__(self, look):
        self.grab = look


def waits(look, acted=True):
    task = Task("x", None, Screen(look), NullActuator(), ask=lambda p, i: "{}")
    if acted:
        task.acted_at = time.monotonic()
    t = time.monotonic()
    task.let_it_draw()
    return time.monotonic() - t


def test_no_action_no_wait():
    assert waits(lambda: BLANK, acted=False) < 0.05


def test_a_still_screen_costs_little():
    assert waits(lambda: BLANK) < 0.6


def test_a_page_being_drawn_is_waited_for():
    t0 = time.monotonic()
    shown = lambda: page(min(5, int((time.monotonic() - t0) / 0.1)))  # noqa: E731  done after 0.5 s
    waits(shown)
    assert time.monotonic() - t0 >= 0.5


def test_a_video_is_not_waited_out():
    n = iter(range(10_000))
    assert waits(lambda: page(next(n) % 6)) < 1.8


def test_a_stop_ends_it():
    task = Task("x", None, Screen(lambda: BLANK), NullActuator(), ask=lambda p, i: "{}")
    task.acted_at = time.monotonic()
    task.stop.set()
    t = time.monotonic()
    task.let_it_draw()
    assert time.monotonic() - t < 0.15
