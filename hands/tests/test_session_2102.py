"""The owner's live session of 16.12, 21:02–21:10."""
import threading
import time

from meridian_hands import planner
from meridian_hands.actuators import NullActuator
from meridian_hands.planner import Task, settle
from meridian_hands.ui import is_command


def _task():
    return Task("x", None, None, NullActuator(), ask=lambda p, i: "{}")


# 5 — a stop is acknowledged during a wait (it used to sleep the whole wait: «not acknowledged in 500 ms»)
def test_wait_returns_at_once_on_stop():
    stop = threading.Event()
    threading.Timer(0.15, stop.set).start()
    t = time.monotonic()
    assert settle(4.0, real=False, stop=stop) == "stopped"
    assert time.monotonic() - t < 0.5


def test_wait_step_honours_the_task_stop(monkeypatch):
    t = _task()
    monkeypatch.setattr(planner, "session_problem", lambda: None)
    threading.Timer(0.15, t.stop.set).start()
    start = time.monotonic()
    t._run_step({"tool": "wait", "seconds": 4})
    assert time.monotonic() - start < 0.5


# 1 — with a browser in front, a link opens in a new tab of that window
def test_open_goes_to_the_front_browser(monkeypatch):
    t = _task()
    monkeypatch.setattr(planner, "front_browser", lambda: "Meridian")
    monkeypatch.setattr(planner, "settle", lambda *a, **k: "waited")
    monkeypatch.setattr(t, "on_real_screen", lambda: True)
    out = t._run_step({"tool": "open", "target": "https://docs.new"})
    assert "new tab of the front Meridian window" in out
    assert t.actuator.log == [("keys", ("cmd", "t")), ("type", "https://docs.new"), ("keys", ("return",))]


def test_open_without_a_browser_in_front_uses_macos(monkeypatch):
    t = _task()
    monkeypatch.setattr(planner, "front_browser", lambda: "")
    monkeypatch.setattr(planner, "open_target", lambda target: f"macos opened {target}")
    monkeypatch.setattr(t, "on_real_screen", lambda: True)
    assert t._run_step({"tool": "open", "target": "https://docs.new"}) == "macos opened https://docs.new"
    assert t.actuator.log == []


def test_browser_names():
    assert planner.BROWSERS.match("Meridian") and planner.BROWSERS.match("Google Chrome") and planner.BROWSERS.match("Safari")
    assert not planner.BROWSERS.match("Telegram") and not planner.BROWSERS.match("Notes")


# 2 — praise and comments don't stop a running task; requests do
def test_praise_is_not_a_command():
    for said in ("Ага, супер, отлично…", "Прекрасно…", "Блин, какой вообще просто ничего не понимает.", "Yeah, nice", "Мм"):
        assert not is_command(said), said


def test_requests_are_commands():
    for said in ("Ты можешь в том браузере открыть новую вкладку?", "Открой соседний рабочий стол", "сделай жирным",
                 "Ага, супер, теперь вставь стих", "scroll down"):
        assert is_command(said), said


# 1/2/4 — what the planner is told
def test_prompt_carries_places_remarks_and_rules(monkeypatch):
    t = _task()
    monkeypatch.setattr(t, "on_real_screen", lambda: True)
    monkeypatch.setattr(planner, "front_browser", lambda: "Meridian")
    t.places_text = "was on another desktop (Space 935; back = ⌃←)"
    t.remarks = ["Ага, супер, отлично", "и сделай заголовок побольше"]
    p = t.prompt()
    assert "Space 935" in p and "previous place" in p
    assert "и сделай заголовок побольше" in p
    assert "«This browser» = this front window" in p
    assert "never guess the app's keyboard shortcuts" in p
    assert "mishearings" in p
