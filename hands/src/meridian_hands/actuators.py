"""Where the model's mouse goes. All coordinates are source points (see frames.py).

- NullActuator: nothing happens (dry runs, tests).
- HidActuator: the real pointer, like a person's mouse (foreground mode).
- PidActuator: events posted to one app's process for one window, the person's
  pointer stays where it is (background mode for agents). Apps differ in what
  they accept this way; see REPORT.md 2.4.
Events we post carry EVENT_TAG in their user data, so the takeover watch can
tell them from the person's own input.
"""

from __future__ import annotations

import time
from typing import Protocol

EVENT_TAG = 0x4D484E44  # "MHND"


class Actuator(Protocol):
    def move(self, x: float, y: float, buttons: frozenset[str]) -> None: ...

    def press(self, x: float, y: float, button: str, clicks: int) -> None: ...

    def release(self, x: float, y: float, button: str, clicks: int) -> None: ...

    def scroll(self, x: float, y: float, ticks: int) -> None: ...

    def type_text(self, text: str) -> None: ...

    def keys(self, names: list[str]) -> None: ...


class NullActuator:
    def __init__(self) -> None:
        self.log: list[tuple] = []

    def move(self, x, y, buttons):
        self.log.append(("move", round(x), round(y)))

    def press(self, x, y, button, clicks):
        self.log.append(("press", round(x), round(y), button, clicks))

    def release(self, x, y, button, clicks):
        self.log.append(("release", round(x), round(y), button, clicks))

    def scroll(self, x, y, ticks):
        self.log.append(("scroll", round(x), round(y), ticks))

    def type_text(self, text):
        self.log.append(("type", text))

    def keys(self, names):
        self.log.append(("keys", tuple(names)))


KEYCODES = {
    "enter": 36, "return": 36, "tab": 48, "space": 49, "delete": 51, "backspace": 51, "escape": 53, "esc": 53,
    "left": 123, "right": 124, "down": 125, "up": 126, "home": 115, "end": 119, "pageup": 116, "pagedown": 121,
    "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13,
    "e": 14, "r": 15, "y": 16, "t": 17, "o": 31, "u": 32, "i": 34, "p": 35, "l": 37, "j": 38, "k": 40, "n": 45,
    "m": 46, "1": 18, "2": 19, "3": 20, "4": 21, "5": 23, "6": 22, "7": 26, "8": 28, "9": 25, "0": 29,
    "-": 27, "=": 24, "[": 33, "]": 30, ";": 41, "'": 39, ",": 43, ".": 47, "/": 44, "\\": 42, "`": 50,
    "forwarddelete": 117, "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100,
    "f9": 101, "f10": 109, "f11": 103, "f12": 111,
}
KEY_ALIASES = {"leftbracket": "[", "rightbracket": "]", "bracketleft": "[", "bracketright": "]", "minus": "-",
               "equal": "=", "comma": ",", "period": ".", "slash": "/", "semicolon": ";", "quote": "'",
               "backslash": "\\", "grave": "`", "arrowup": "up", "arrowdown": "down", "arrowleft": "left",
               "arrowright": "right", "pgup": "pageup", "pgdn": "pagedown", "del": "delete"}
MODIFIERS = {"cmd": "kCGEventFlagMaskCommand", "command": "kCGEventFlagMaskCommand", "shift": "kCGEventFlagMaskShift",
             "alt": "kCGEventFlagMaskAlternate", "option": "kCGEventFlagMaskAlternate", "ctrl": "kCGEventFlagMaskControl",
             "control": "kCGEventFlagMaskControl"}


ARROWS = (123, 124, 125, 126)
FN_KEYS = (115, 116, 119, 121, 117, 122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111)  # home…, F1–F12


def fn_flags(keycode: int, Q) -> int:
    """What a real keyboard adds to these keys: arrows carry Fn and NumericPad, the function and
    navigation keys Fn. Without them a shortcut such as ⌃→ (move a Space) doesn't match."""
    if keycode in ARROWS:
        return Q.kCGEventFlagMaskSecondaryFn | Q.kCGEventFlagMaskNumericPad
    if keycode in FN_KEYS:
        return Q.kCGEventFlagMaskSecondaryFn
    return 0


def frontmost_pid() -> int | None:
    from AppKit import NSWorkspace  # noqa: PLC0415

    front = NSWorkspace.sharedWorkspace().frontmostApplication()
    return int(front.processIdentifier()) if front is not None else None


class Stopped(Exception):
    """The brake is on: the step ends here."""


class _Quartz:
    """Shared CGEvent plumbing; `post` decides where an event goes."""

    def __init__(self, origin: tuple[float, float] = (0.0, 0.0)):
        import Quartz  # noqa: PLC0415

        self.Q = Quartz
        self.origin = origin
        self.source = Quartz.CGEventSourceCreate(Quartz.kCGEventSourceStateHIDSystemState)

    def screen(self, x: float, y: float) -> tuple[float, float]:
        return self.origin[0] + x, self.origin[1] + y

    def tag(self, event):
        self.Q.CGEventSetIntegerValueField(event, self.Q.kCGEventSourceUserData, EVENT_TAG)
        return event

    def mouse(self, kind, x, y, button, clicks=0):
        Q = self.Q
        event = Q.CGEventCreateMouseEvent(self.source, kind, self.screen(x, y), button)
        if clicks:
            Q.CGEventSetIntegerValueField(event, Q.kCGMouseEventClickState, clicks)
        return self.tag(event)

    def post(self, event) -> None:
        """Every event goes through the brake (safety.py): after a stop, nothing more goes out."""
        from .safety import BRAKE  # noqa: PLC0415

        if not BRAKE.allow():
            raise Stopped(BRAKE.reason or "stopped")
        self.post_raw(event)

    def post_raw(self, event) -> None:
        raise NotImplementedError

    def move(self, x, y, buttons):
        Q = self.Q
        if "left" in buttons:
            kind, button = Q.kCGEventLeftMouseDragged, Q.kCGMouseButtonLeft
        elif "right" in buttons:
            kind, button = Q.kCGEventRightMouseDragged, Q.kCGMouseButtonRight
        else:
            kind, button = Q.kCGEventMouseMoved, Q.kCGMouseButtonLeft
        self.post(self.mouse(kind, x, y, button))

    def press(self, x, y, button, clicks):
        Q = self.Q
        from .safety import GUARD  # noqa: PLC0415

        GUARD.check_press(*self.screen(x, y))  # never answers a system permission prompt for the person
        GUARD.check_target(*self.screen(x, y))  # never clicks a picture of a screen or a banner
        hook = getattr(self, "on_press", None)
        if hook is not None:
            hook(*self.screen(x, y))  # the overlay's click ring and the orb's kick, in step
        kind, number = (Q.kCGEventLeftMouseDown, Q.kCGMouseButtonLeft) if button == "left" else (
            Q.kCGEventRightMouseDown, Q.kCGMouseButtonRight)
        self.post(self.mouse(kind, x, y, number, clicks))
        from .safety import BRAKE  # noqa: PLC0415

        BRAKE.held_buttons.add(button)

    def release(self, x, y, button, clicks):
        Q = self.Q
        kind, number = (Q.kCGEventLeftMouseUp, Q.kCGMouseButtonLeft) if button == "left" else (
            Q.kCGEventRightMouseUp, Q.kCGMouseButtonRight)
        from .safety import BRAKE  # noqa: PLC0415

        # A release always goes out, even after a stop: nothing stays pressed.
        self.post_raw(self.mouse(kind, x, y, number, clicks))
        BRAKE.held_buttons.discard(button)

    def scroll(self, x, y, ticks):
        Q = self.Q
        event = Q.CGEventCreateScrollWheelEvent(self.source, Q.kCGScrollEventUnitLine, 1, int(ticks))
        Q.CGEventSetLocation(event, self.screen(x, y))
        self.post(self.tag(event))

    def not_into_ourselves(self) -> None:
        """Keys never go to Space Dive's own bar: if it's frontmost, the step fails instead."""
        import os  # noqa: PLC0415

        if frontmost_pid() == os.getpid():
            raise RuntimeError("the keys would go to the Space Dive bar, not the app")

    def type_text(self, text):
        """Each character as a unicode string on its real key (keycode, shift), so apps that look at
        the key see a real one: a run of keycode-0 events lost characters (a capital after a space)."""
        from .pitfalls import key_for  # noqa: PLC0415
        from .safety import GUARD  # noqa: PLC0415

        Q = self.Q
        self.not_into_ourselves()
        GUARD.check_keys(None)
        for ch in text:
            if ch in "\n\r":
                # A line break is the Return key itself: web/canvas editors (Google Docs) drop a "\n" string.
                for down in (True, False):
                    self.post(self.tag(Q.CGEventCreateKeyboardEvent(self.source, 36, down)))
                time.sleep(0.02)
                continue
            code, shift = key_for(ch)
            for down in (True, False):
                event = Q.CGEventCreateKeyboardEvent(self.source, code, down)
                Q.CGEventSetFlags(event, Q.kCGEventFlagMaskShift if shift else 0)
                Q.CGEventKeyboardSetUnicodeString(event, len(ch.encode("utf-16-le")) // 2, ch)
                self.post(self.tag(event))
            time.sleep(0.006)

    def keys(self, names):
        Q = self.Q
        self.not_into_ourselves()
        from .safety import GUARD  # noqa: PLC0415

        GUARD.check_keys(list(names))
        flags = 0
        main = None
        for name in names:
            low = name.lower().strip()
            low = KEY_ALIASES.get(low, low)
            if low in MODIFIERS:
                flags |= getattr(Q, MODIFIERS[low])
            elif low in KEYCODES:
                main = KEYCODES[low]
            else:
                raise ValueError(f"unknown key {name!r}")
        if main is None:
            raise ValueError(f"no key besides modifiers in {names}")
        flags |= fn_flags(main, Q)
        for down in (True, False):
            event = Q.CGEventCreateKeyboardEvent(self.source, main, down)
            Q.CGEventSetFlags(event, flags)
            self.post(self.tag(event))


class HidActuator(_Quartz):
    """The real pointer and keyboard (needs Accessibility). Source points are offset by `origin`
    (the captured window's or display's top-left in global screen points)."""

    def key_code(self, keycode: int, flags: int) -> None:
        """One key with these exact flags (a system shortcut as the person set it)."""
        Q = self.Q
        self.not_into_ourselves()
        from .safety import GUARD  # noqa: PLC0415

        GUARD.check_keys(["shortcut"])
        for down in (True, False):
            event = Q.CGEventCreateKeyboardEvent(self.source, keycode, down)
            Q.CGEventSetFlags(event, flags)
            self.post(self.tag(event))

    def post_raw(self, event):
        self.Q.CGEventPost(self.Q.kCGHIDEventTap, event)


class PidActuator(_Quartz):
    """Events to one app (pid) aimed at one window, without moving the person's pointer."""

    def not_into_ourselves(self) -> None:  # posted to that app's pid, never to the frontmost
        return None

    def __init__(self, pid: int, window_id: int, origin: tuple[float, float]):
        super().__init__(origin)
        self.pid = pid
        self.window_id = window_id

    def mouse(self, kind, x, y, button, clicks=0):
        Q = self.Q
        event = super().mouse(kind, x, y, button, clicks)
        Q.CGEventSetIntegerValueField(event, Q.kCGMouseEventWindowUnderMousePointer, self.window_id)
        Q.CGEventSetIntegerValueField(event, Q.kCGMouseEventWindowUnderMousePointerThatCanHandleThisEvent,
                                      self.window_id)
        return event

    def post_raw(self, event):
        self.Q.CGEventPostToPid(self.pid, event)
