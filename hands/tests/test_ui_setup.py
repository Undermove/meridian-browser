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


class FakeHands:
    name = "Space Dive"
    ui = None


def test_setup_ui_builds_the_bar_and_keeps_the_controller(monkeypatch):
    from meridian_hands import ui

    monkeypatch.setattr(ui, "NSEvent", FakeEvent)
    hands = FakeHands()
    controller = ui.setup_ui(hands)
    assert controller in ui._ALIVE
    assert isinstance(hands.ui, ui.BarHook)
    assert not controller.bar.isVisible()
    assert not controller.overlay.isVisible()
    assert any(kind == "global" for kind, _ in FakeEvent.added)
