"""The stop: the brake, the input watch's decisions, the watchdog (no screen, no real events)."""

import threading
import time

import pytest

from meridian_hands import safety
from meridian_hands.actuators import Stopped, _Quartz


class Recorder(_Quartz):
    def __init__(self):  # no Quartz needed for post()
        self.sent = []

    def post_raw(self, event):
        self.sent.append(event)


@pytest.fixture(autouse=True)
def brake_off():
    safety.BRAKE.release()
    yield
    safety.BRAKE.release()


def test_brake_drops_every_event_after_a_stop():
    r = Recorder()
    r.post("a")
    safety.BRAKE.engage("Esc Esc")
    with pytest.raises(Stopped):
        r.post("b")
    assert r.sent == ["a"]
    safety.BRAKE.release()
    r.post("c")
    assert r.sent == ["a", "c"]


def make_watch():
    calls = []
    w = safety.InputWatch(lambda: calls.append("esc2"), lambda: calls.append("hotkey"),
                          lambda why: calls.append(("person", why)))
    return w, calls


def test_esc_twice_within_a_second_stops():
    w, calls = make_watch()
    w.handle("key", safety.ESC, False, False, 10.0)
    w.handle("key", safety.ESC, False, False, 10.5)
    assert "esc2" in calls


def test_esc_twice_too_slow_is_two_single_presses():
    w, calls = make_watch()
    w.handle("key", safety.ESC, False, False, 10.0)
    w.handle("key", safety.ESC, False, False, 11.5)
    assert "esc2" not in calls


def test_our_own_events_never_count():
    w, calls = make_watch()
    for _ in range(3):
        w.handle("key", safety.ESC, False, True, 10.0)
        w.handle("mouse", 0, False, True, 10.0)
    assert calls == []


def test_the_persons_mouse_and_keys_take_over():
    w, calls = make_watch()
    w.handle("mouse", 0, False, False, 1.0)
    w.handle("key", 0, False, False, 2.0)
    assert ("person", "вы двигаете мышь") in calls
    assert ("person", "вы печатаете") in calls


def test_hotkey():
    w, calls = make_watch()
    w.handle("key", safety.SPACE, True, False, 1.0)
    assert calls == ["hotkey"]


def test_watchdog_abandons_a_stuck_task_and_then_exits():
    released, exited = [], []
    stuck = threading.Event()
    t = threading.Thread(target=stuck.wait, daemon=True)
    t.start()
    old = safety.ABANDON_S
    safety.ABANDON_S = 0.3
    try:
        safety.Watchdog(exit_process=exited.append).watch(t, lambda: released.append(True), "test")
        time.sleep(1.2)
    finally:
        safety.ABANDON_S = old
        stuck.set()
    assert released == [True]
    assert exited == [75]


def test_watchdog_is_quiet_when_the_task_ends_in_time():
    released, exited = [], []
    t = threading.Thread(target=time.sleep, args=(0.1,), daemon=True)
    t.start()
    safety.Watchdog(exit_process=exited.append).watch(t, lambda: released.append(True), "test")
    time.sleep(0.8)
    assert released == [] and exited == []


def test_keys_refuse_to_go_into_our_own_bar(monkeypatch):
    import os

    from meridian_hands import actuators

    monkeypatch.setattr(actuators, "frontmost_pid", lambda: os.getpid())
    with pytest.raises(RuntimeError, match="Space Dive bar"):
        Recorder().not_into_ourselves()
    monkeypatch.setattr(actuators, "frontmost_pid", lambda: 1)
    Recorder().not_into_ourselves()


def test_arrows_carry_fn_like_a_real_keyboard():
    import Quartz as Q

    from meridian_hands.actuators import fn_flags

    assert fn_flags(124, Q) & Q.kCGEventFlagMaskSecondaryFn
    assert fn_flags(124, Q) & Q.kCGEventFlagMaskNumericPad
    assert fn_flags(0, Q) == 0


def test_a_space_switch_that_changes_nothing_fails(monkeypatch):
    import types

    from meridian_hands import mac
    from meridian_hands.planner import Task

    pressed = []
    act = types.SimpleNamespace(key_code=lambda k, f: pressed.append((k, f)), keys=lambda ks: pressed.append(ks))
    task = Task.__new__(Task)
    task.actuator = act
    monkeypatch.setattr(mac, "space_hotkey", lambda d: (124, 0x840000))
    monkeypatch.setattr(mac, "active_space", lambda: 7)
    assert task.switch_space("right").startswith("failed")
    assert pressed == [(124, 0x840000)]
    spaces = iter([7, 8, 8, 8])
    monkeypatch.setattr(mac, "active_space", lambda: next(spaces))
    assert task.switch_space("right") == "moved to the next Space"
