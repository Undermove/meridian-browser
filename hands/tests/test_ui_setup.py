"""run_ui's setup, headless: the bar, the overlay and the hooks are built (nothing is shown).

The global key and mouse monitors are stubbed, so the test never asks macOS for anything.
"""

import sys

import pytest

pytestmark = pytest.mark.skipif(sys.platform != "darwin", reason="AppKit")


class FakeEvent:
    added: list = []

    @classmethod
    def addGlobalMonitorForEventsMatchingMask_handler_(cls, mask, handler):
        cls.added.append(("global", mask))
        return object()

    @classmethod
    def addLocalMonitorForEventsMatchingMask_handler_(cls, mask, handler):
        cls.added.append(("local", mask))
        return object()


class FakeWatch:
    def __init__(self, *callbacks):
        self.callbacks = callbacks

    def start(self):
        return True


class FakeHands:
    name = "Space Dive"
    ui = None


def test_setup_ui_builds_the_bar_and_keeps_the_controller(monkeypatch):
    from meridian_hands import ui

    from meridian_hands import mac

    monkeypatch.setattr(ui, "NSEvent", FakeEvent)
    monkeypatch.setattr("meridian_hands.safety.InputWatch", FakeWatch)
    monkeypatch.setattr(mac, "permissions", lambda: {"screen": True, "ax": True})
    FakeEvent.added = []
    hands = FakeHands()
    controller = ui.setup_ui(hands)
    assert controller in ui._ALIVE
    assert isinstance(hands.ui, ui.BarHook)
    assert not controller.bar.isVisible()
    assert not controller.overlay.isVisible()
    assert isinstance(controller.input_watch, FakeWatch)


def test_no_key_watch_until_accessibility_is_on(monkeypatch):
    """Without Accessibility the sidecar asks nothing and watches nothing; it checks again later."""
    from meridian_hands import mac, ui

    monkeypatch.setattr(ui, "NSEvent", FakeEvent)
    monkeypatch.setattr("meridian_hands.safety.InputWatch", FakeWatch)
    monkeypatch.setattr(mac, "permissions", lambda: {"screen": False, "ax": False})
    later = []
    monkeypatch.setattr(ui.AppHelper, "callLater", lambda delay, fn, *a: later.append(delay))
    monkeypatch.setattr(mac, "request", lambda kind: pytest.fail("must not ask macOS"))
    FakeEvent.added = []
    controller = ui.setup_ui(FakeHands())
    assert controller.input_watch is None
    assert not controller.watching
    assert later == [2.0]


def test_permissions_from_many_threads_at_once():
    """PyObjC's lazy lookup raced (KeyError: 'CGPreflightScreenCaptureAccess') in the status thread."""
    import threading

    from meridian_hands import mac

    errors = []

    def check():
        try:
            mac.permissions()
        except Exception as e:  # noqa: BLE001
            errors.append(e)

    threads = [threading.Thread(target=check) for _ in range(16)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert errors == []


def test_the_bar_can_take_the_keys(monkeypatch):
    """A borderless panel refuses key status unless told otherwise: the field never got the keys."""
    from meridian_hands import mac, ui

    monkeypatch.setattr(ui, "NSEvent", FakeEvent)
    monkeypatch.setattr("meridian_hands.safety.InputWatch", FakeWatch)
    monkeypatch.setattr(mac, "permissions", lambda: {"screen": True, "ax": True})
    controller = ui.setup_ui(FakeHands())
    assert controller.bar.canBecomeKeyWindow()
    # What present() does, minus putting a window on screen: the field is the first responder.
    assert controller.bar.makeFirstResponder_(controller.field)
    assert controller.bar.firstResponder() in (controller.field, controller.field.currentEditor())


class FakeOrb:
    def __init__(self):
        self.calls = []

    def __getattr__(self, name):
        return lambda *a, **k: self.calls.append((name, *a))


def test_typed_tasks_use_the_orb_not_the_bar(monkeypatch):
    import threading

    from meridian_hands import mac, ui

    monkeypatch.setattr(ui, "NSEvent", FakeEvent)
    monkeypatch.setattr("meridian_hands.safety.InputWatch", FakeWatch)
    monkeypatch.setattr(mac, "permissions", lambda: {"screen": True, "ax": True})
    c = ui.setup_ui(FakeHands())
    c.orb = FakeOrb()
    c.typed = True
    c.say("Открываю Календарь")
    assert ("say", "Открываю Календарь") in c.orb.calls and not c.bar.isVisible()
    c.ask_confirm("Удалить?")
    assert any(x[0] == "confirm" for x in c.orb.calls)
    assert any(x[0] == "say" and "Значок — да" in x[1] for x in c.orb.calls)
    assert not c.bar.isVisible()
    box, done = {"ok": None}, threading.Event()
    c.pending_confirm = (box, done)
    c.orb_stop()  # Stop on the pill = «Нет»
    assert box["ok"] is False and done.is_set()
    box, done = {"ok": None}, threading.Event()
    c.pending_confirm = (box, done)
    c.orb_clicked(False)  # the orb = «Да»
    assert box["ok"] is True


def test_back_goes_where_the_session_was(monkeypatch):
    from meridian_hands import mac, ui

    monkeypatch.setattr(ui, "NSEvent", FakeEvent)
    monkeypatch.setattr("meridian_hands.safety.InputWatch", FakeWatch)
    monkeypatch.setattr(mac, "permissions", lambda: {"screen": True, "ax": True})
    c = ui.setup_ui(FakeHands())
    monkeypatch.setattr(c, "place_now", lambda: {"app": "Telegram", "space": 2})
    c.remember_move({"app": "Telegram", "space": 1}, [{"tool": "key", "keys": ["ctrl", "right"]}])
    assert c.back_steps() == ([{"tool": "key", "keys": ["ctrl", "left"]}], "Рабочий стол ←")
    c.places = [{"kind": "app", "app": "Notes"}]
    assert c.back_steps()[0] == [{"tool": "app", "name": "Notes"}]
    assert c.back_steps() is None


def test_orb_sits_below_the_menu_bar_and_the_notch():
    from AppKit import NSMakeRect

    from meridian_hands.orb import orb_area

    class Insets:
        top = 38.0

    class NotchedScreen:
        def frame(self):
            return NSMakeRect(0, 0, 1512, 982)

        def visibleFrame(self):
            return NSMakeRect(0, 0, 1512, 945)  # below a 37 pt menu bar

        def safeAreaInsets(self):
            return Insets()

    a = orb_area(NotchedScreen())
    assert a.origin.y + a.size.height <= 982 - 38
