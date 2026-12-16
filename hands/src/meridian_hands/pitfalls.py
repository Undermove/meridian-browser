"""The small macOS traps around computer use, each checked from system state.

- awake(): the display stays on while a task runs (caffeinate -d), never while idle.
- session(): a locked screen, a screensaver or another user on the console pauses the task.
- secure_input(): Secure Event Input (a password field, Terminal's Secure Keyboard Entry): our
  event tap goes blind and typing would be refused; the task hands over.
- not_a_picture(): a press must land on a real control of a real app, not on a picture of a
  screen (a video, a screenshot, a screen share or remote desktop, a notification banner).
- key_for(): physical keycodes and the shift flag for typed characters on a US keyboard
  (the layout the person uses doesn't matter: the text goes as a unicode string too).
"""

from __future__ import annotations

import ctypes
import logging
import os
import subprocess

log = logging.getLogger(__name__)


class Awake:
    """`caffeinate -d -w <our pid>` while a task runs: no display sleep or lock mid-task."""

    def __init__(self) -> None:
        self.proc = None

    def __enter__(self):
        try:
            self.proc = subprocess.Popen(["/usr/bin/caffeinate", "-d", "-w", str(os.getpid())],
                                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            self.proc = None
        return self

    def __exit__(self, *exc):
        if self.proc is not None:
            self.proc.terminate()
            self.proc = None
        return False


def session_problem(info: dict | None = None) -> str | None:
    """Why the person's session can't be driven now, or None."""
    if info is None:
        import Quartz  # noqa: PLC0415

        info = dict(Quartz.CGSessionCopyCurrentDictionary() or {})
    if not info:
        return "нет активного сеанса"
    if info.get("CGSSessionScreenIsLocked"):
        return "экран заблокирован — разблокируйте"
    if info.get("kCGSSessionOnConsoleKey") is False:
        return "за Маком другой пользователь"
    return None


def secure_input() -> bool:
    """Secure Event Input on (a password field, Secure Keyboard Entry)."""
    try:
        carbon = ctypes.CDLL("/System/Library/Frameworks/Carbon.framework/Carbon")
        carbon.IsSecureEventInputEnabled.restype = ctypes.c_bool
        return bool(carbon.IsSecureEventInputEnabled())
    except (OSError, AttributeError):
        return False


# Apps whose windows show pictures of screens: only their real controls are targets.
PICTURE_APPS = frozenset({"QuickTime Player", "Preview", "zoom.us", "Screen Sharing", "AnyDesk", "TeamViewer",
                          "IINA", "VLC", "Photos", "FaceTime", "Microsoft Teams", "Google Meet", "Movist Pro",
                          "Infuse", "TV", "Parsec", "Jump Desktop", "Microsoft Remote Desktop", "Windows App"})
COVERS = frozenset({"NotificationCenter", "Notification Center"})
REAL_CONTROLS = frozenset({"AXButton", "AXMenuItem", "AXMenuBarItem", "AXSlider", "AXCheckBox", "AXRadioButton",
                           "AXPopUpButton", "AXTextField", "AXTextArea", "AXComboBox", "AXLink", "AXTab",
                           "AXDisclosureTriangle", "AXIncrementor", "AXScrollBar", "AXMenuButton", "AXSearchField"})


class NotATarget(Exception):
    """The press would land on something that isn't real UI: the planner re-plans."""


def judge_target(owner: str | None, role: str) -> None:
    """Raises NotATarget for a picture of a screen or a banner over the target."""
    if owner in COVERS:
        raise NotATarget("a notification covers the target: wait or close it")
    if owner in PICTURE_APPS and role not in REAL_CONTROLS:
        raise NotATarget(f"that spot is inside {owner} (a picture or video, not real UI): aim at the real thing")


# US-keyboard keycodes for typed characters, with shift when needed (the text also goes as unicode).
_US = "a0s1d2f3h4g5z6x7c8v9b11q12w13e14r15y16t17o31u32i34p35l37j38k40n45m46"
LETTERS = {ch: int(code) for ch, code in zip(_US[0::1], [])}  # filled below
LETTERS = {}
_i = 0
while _i < len(_US):
    ch = _US[_i]
    _j = _i + 1
    while _j < len(_US) and _US[_j].isdigit():
        _j += 1
    LETTERS[ch] = int(_US[_i + 1:_j])
    _i = _j
DIGITS = {"1": 18, "2": 19, "3": 20, "4": 21, "5": 23, "6": 22, "7": 26, "8": 28, "9": 25, "0": 29}
OTHER = {" ": 49, "-": 27, "=": 24, "[": 33, "]": 30, ";": 41, "'": 39, ",": 43, ".": 47, "/": 44, "\\": 42, "`": 50}


def key_for(ch: str) -> tuple[int, bool]:
    """(keycode, shift) for a character: the real key when it's on a US keyboard, else (0, False)."""
    low = ch.lower()
    if low in LETTERS:
        return LETTERS[low], ch != low
    if ch in DIGITS:
        return DIGITS[ch], False
    if ch in OTHER:
        return OTHER[ch], False
    return 0, False
