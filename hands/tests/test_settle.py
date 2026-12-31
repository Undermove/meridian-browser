"""A wait ends when the screen has changed and stopped changing, by its windows or by its picture."""

import threading
import time

from PIL import Image, ImageDraw

from meridian_hands.planner import settle

BLANK = Image.new("RGB", (1280, 800), "white")


def page(n=0):
    im = BLANK.copy()
    ImageDraw.Draw(im).rectangle((100, 100 + 40 * n, 900, 500 + 40 * n), fill="black")
    return im


def screen(*parts):
    """parts: (until second, image); the last one stays."""
    t0 = time.monotonic()
    return lambda: next((im for until, im in parts if time.monotonic() - t0 < until), parts[-1][1])


def timed(*args, **kw):
    t = time.monotonic()
    return settle(*args, real=False, **kw), time.monotonic() - t


def test_a_page_that_drew_ends_the_wait():
    said, took = timed(1.5, look=screen((0.2, BLANK), (0, page())))
    assert "settled" in said and took < 1.1


def test_nothing_changes_waits_in_full():
    said, took = timed(0.6, look=lambda: page())
    assert said == "waited" and took >= 0.6


def test_a_caret_is_not_a_change():
    caret = BLANK.copy()
    ImageDraw.Draw(caret).rectangle((300, 300, 302, 320), fill="black")
    said, _ = timed(0.6, look=screen((0.2, BLANK), (0, caret)))
    assert said == "waited"


def test_a_moving_picture_is_not_settled():
    n = iter(range(1000))
    said, _ = timed(0.9, look=lambda: page(next(n) % 7))
    assert said == "waited"


def test_a_long_wait_sits_through_a_blank_page():
    said, took = timed(4.0, look=screen((0.2, page()), (0.9, BLANK), (0, page(3))))
    assert "settled" in said and 1.8 < took < 3.0


def test_stop_ends_it_at_once():
    stop = threading.Event()
    threading.Timer(0.2, stop.set).start()
    said, took = timed(4.0, look=lambda: BLANK, stop=stop)
    assert said == "stopped" and took < 0.6
