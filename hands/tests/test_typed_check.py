"""«Typed» is said only when the field took the text, or when nobody can tell."""

from PIL import Image

from meridian_hands.actuators import NullActuator
from meridian_hands.frames import ImageSource
from meridian_hands.planner import Task, typed_check


def reads(*values):
    left = list(values)
    return lambda: left.pop(0) if len(left) > 1 else left[0]


def test_a_field_that_took_the_text():
    assert typed_check("hello", "", reads("hello"), 0.2) == "typed"


def test_a_field_that_is_slow_to_show_it():
    assert typed_check("hello", "", reads("", "", "hello"), 1.0) == "typed"


def test_an_unchanged_field_is_a_failure_and_warns_against_typing_twice():
    out = typed_check("hello", "", reads(""), 0.2)
    assert out.startswith("failed:") and "without typing it again" in out


def test_nothing_is_claimed_when_the_field_cannot_be_read():
    assert typed_check("hello", None, reads(None), 0.2) == "typed"
    assert typed_check("hello", "", reads(None), 0.2) == "typed"


def test_the_same_words_over_themselves():
    assert typed_check("hello", "say hello", reads("say hello"), 0.2) == "typed"


class Field(NullActuator):
    """A screen with one field, which takes the text or doesn't."""

    def __init__(self, takes):
        self.takes, self.value, self.pressed = takes, "", []

    def type_text(self, text):
        self.value += text if self.takes else ""

    def keys(self, keys): self.pressed.append(keys)


def run(takes):
    act = Field(takes)
    task = Task("write hello", None, ImageSource(Image.new("RGB", (640, 400))), act, ask=lambda p, i: "{}")
    task.world = type("W", (), {"focused_value": lambda self: act.value})()
    task.on_real_screen = lambda: True
    return task._run_step({"tool": "type", "text": "hello"})


def test_the_step_itself(monkeypatch):
    monkeypatch.setattr("meridian_hands.planner.session_problem", lambda: None)
    assert run(True) == "typed"
    assert run(False).startswith("failed:")
