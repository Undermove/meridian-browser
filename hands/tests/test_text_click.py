"""A label written on the screen exactly once is clicked where it is; anything less certain is Dexter's."""

import time

import pytest
from PIL import Image, ImageDraw, ImageFont

from meridian_hands import ocr
from meridian_hands.actuators import NullActuator
from meridian_hands.frames import ImageSource
from meridian_hands.planner import Task


def screen(*texts):
    im = Image.new("RGB", (1280, 800), "white")
    for x, y, text in texts:
        ImageDraw.Draw(im).text((x, y), text, fill="black", font=ImageFont.load_default(22))
    return im


@pytest.fixture(scope="module", autouse=True)
def _warm():
    for _ in range(600):
        if ocr.ready():
            return
        time.sleep(0.1)
    pytest.skip("text recognition did not get ready")


class Mouse(NullActuator):
    def __init__(self):
        self.did = []

    def move(self, *a): pass
    def press(self, x, y, button, n): self.did.append((round(x), round(y), button, n))
    def release(self, *a): pass


def click(instruction, *texts):
    mouse = Mouse()
    task = Task("x", None, ImageSource(screen(*texts)), mouse, ask=lambda p, i: "{}")
    return task.text_click(instruction), mouse.did


def test_the_words_are_the_target():
    said, did = click('Click the "Archive" button', (300, 400, "Archive"), (600, 400, "Delete"))
    assert said == "released (text)" and len(did) == 1
    assert 300 < did[0][0] < 400 and 400 < did[0][1] < 430 and did[0][2:] == ("left", 1)


def test_double_and_right_click():
    assert [d[2:] for d in click('Double-click "Notes"', (300, 400, "Notes"))[1]] == [("left", 1), ("left", 2)]
    assert [d[2:] for d in click('Right-click "Notes"', (300, 400, "Notes"))[1]] == [("right", 1)]


def test_any_doubt_is_for_dexter():
    twice = ((300, 400, "Reply"), (300, 600, "Reply"))
    assert click('Click the "Reply" button', *twice) == (None, [])
    assert click('Click the "Send" button', (300, 400, "Archive")) == (None, [])
    assert click('Click the "Save" button', (300, 400, "Remember to Save your work before you leave")) == (None, [])
    assert click('Click the "Save" button', (300, 400, "Save"), (300, 600, "Remember to Save your work")) == (None, [])


def test_what_only_has_a_label_beside_it_is_for_dexter():
    for text in ('Click the "Email" field', 'Click the "Agree" checkbox', 'Click the "Wi-Fi" switch', 'Hover over "Email"',
                 'Click the icon next to "Email"', 'Drag "Email" to the trash', 'Click the "Email" text field'):
        assert ocr.CLICK_ON_TEXT.match(text) is None, text


def test_whole_words_only():
    assert ocr.spots("Reopen", "open", True) == []
    assert ocr.spots("Открыть ещё", "открыть еще", False) == [(0, 11)]
