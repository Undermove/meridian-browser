"""The stop that always works.

- BRAKE: while it's on, no synthetic event leaves this process (every actuator posts through
  it). A stop puts it on at once, whatever the engine or the planner are doing; the next task
  takes it off.
- The person's own input is told from ours by EVENT_TAG (actuators.py); the watch is a
  listen-only CGEventTap at the session level (Esc twice, the hotkey, any mouse or key that
  isn't ours), so it works whichever app is in front.
- A watchdog: a task that doesn't end within ACK_S of a stop is abandoned (buttons and keys
  released, brake on); one still running after ABANDON_S ends the whole sidecar, which Meridian
  starts again.
"""

from __future__ import annotations

import logging
import os
import threading
import time

log = logging.getLogger(__name__)

ACK_S = 0.5
ABANDON_S = 10.0
DOUBLE_ESC_S = 1.0
ESC, SPACE = 53, 49


class Brake:
    def __init__(self) -> None:
        self._on = threading.Event()
        self._lock = threading.Lock()
        self.held_buttons: set[str] = set()
        self.reason = ""

    @property
    def on(self) -> bool:
        return self._on.is_set()

    def engage(self, reason: str) -> None:
        with self._lock:
            if not self._on.is_set():
                self.reason = reason
                self._on.set()
                log.info("brake on: %s", reason)

    def release(self) -> None:
        with self._lock:
            self._on.clear()
            self.reason = ""

    def allow(self, kind: str = "") -> bool:
        """Whether an event may go out now (actuators ask before each post)."""
        return not self._on.is_set()


BRAKE = Brake()


def release_held(post_raw) -> None:
    """Mouse buttons up and modifiers released, past the brake (post_raw ignores it)."""
    try:
        import Quartz as Q  # noqa: PLC0415

        from .actuators import EVENT_TAG  # noqa: PLC0415

        src = Q.CGEventSourceCreate(Q.kCGEventSourceStateHIDSystemState)
        loc = Q.CGEventGetLocation(Q.CGEventCreate(None))
        for kind, button in ((Q.kCGEventLeftMouseUp, Q.kCGMouseButtonLeft), (Q.kCGEventRightMouseUp, Q.kCGMouseButtonRight)):
            name = "left" if button == Q.kCGMouseButtonLeft else "right"
            if name in BRAKE.held_buttons:
                e = Q.CGEventCreateMouseEvent(src, kind, loc, button)
                Q.CGEventSetIntegerValueField(e, Q.kCGEventSourceUserData, EVENT_TAG)
                post_raw(e)
        BRAKE.held_buttons.clear()
        e = Q.CGEventCreate(src)
        Q.CGEventSetType(e, Q.kCGEventFlagsChanged)
        Q.CGEventSetFlags(e, 0)
        Q.CGEventSetIntegerValueField(e, Q.kCGEventSourceUserData, EVENT_TAG)
        post_raw(e)
        log.info("released held buttons and modifiers")
    except Exception:  # noqa: BLE001
        log.exception("releasing held input failed")


class Watchdog:
    """After a stop: the task's thread must end within ACK_S, else it's abandoned."""

    def __init__(self, exit_process=os._exit) -> None:
        self.exit_process = exit_process

    def watch(self, thread: threading.Thread | None, on_abandon, label: str) -> None:
        def run():
            t0 = time.monotonic()
            if thread is None or not thread.is_alive():
                log.info("stop %s: acknowledged (no task running)", label)
                return
            thread.join(ACK_S)
            if not thread.is_alive():
                log.info("stop %s: acknowledged in %.0f ms", label, (time.monotonic() - t0) * 1000)
                return
            log.warning("stop %s: not acknowledged in %.0f ms; task abandoned", label, ACK_S * 1000)
            on_abandon()
            thread.join(ABANDON_S)
            if thread.is_alive():
                log.error("stop %s: task still running after %.0f s; the sidecar exits (Meridian restarts it)", label, ABANDON_S)
                self.exit_process(75)

        threading.Thread(target=run, daemon=True, name="stop-watchdog").start()


class InputWatch:
    """A listen-only session event tap: Esc twice, the hotkey, the person's own input.

    Callbacks run on the tap's thread; keep them short (hop to the main thread for AppKit)."""

    def __init__(self, on_double_esc, on_hotkey, on_person) -> None:
        self.on_double_esc = on_double_esc
        self.on_hotkey = on_hotkey
        self.on_person = on_person
        self.last_esc = 0.0
        self.tap = None
        self.started = threading.Event()

    def handle(self, kind: str, keycode: int, flags_ctrl_alt: bool, ours: bool, now: float) -> None:
        """The decision, separate from Quartz (tested)."""
        if ours:
            return
        if kind == "key":
            if keycode == ESC:
                if now - self.last_esc < DOUBLE_ESC_S:
                    self.last_esc = 0.0
                    self.on_double_esc()
                    return
                self.last_esc = now
            elif keycode == SPACE and flags_ctrl_alt:
                self.on_hotkey()
                return
            self.on_person("вы печатаете")
        elif kind == "mouse":
            self.on_person("вы двигаете мышь")

    def start(self) -> bool:
        import Quartz as Q  # noqa: PLC0415

        from .actuators import EVENT_TAG  # noqa: PLC0415

        mouse_kinds = (Q.kCGEventMouseMoved, Q.kCGEventLeftMouseDown, Q.kCGEventRightMouseDown,
                       Q.kCGEventLeftMouseDragged, Q.kCGEventScrollWheel)
        mask = Q.CGEventMaskBit(Q.kCGEventKeyDown)
        for k in mouse_kinds:
            mask |= Q.CGEventMaskBit(k)
        ctrl_alt = Q.kCGEventFlagMaskControl | Q.kCGEventFlagMaskAlternate

        def callback(_proxy, etype, event, _refcon):
            try:
                if etype in (Q.kCGEventTapDisabledByTimeout, Q.kCGEventTapDisabledByUserInput):
                    Q.CGEventTapEnable(self.tap, True)
                    log.warning("event tap re-enabled")
                    return event
                ours = Q.CGEventGetIntegerValueField(event, Q.kCGEventSourceUserData) == EVENT_TAG
                if etype == Q.kCGEventKeyDown:
                    code = Q.CGEventGetIntegerValueField(event, Q.kCGKeyboardEventKeycode)
                    flags = Q.CGEventGetFlags(event)
                    self.handle("key", int(code), (flags & ctrl_alt) == ctrl_alt, ours, time.monotonic())
                else:
                    self.handle("mouse", 0, False, ours, time.monotonic())
            except Exception:  # noqa: BLE001
                log.exception("event tap callback")
            return event

        self._callback = callback  # keep it alive
        ok = threading.Event()

        def run():
            self.tap = Q.CGEventTapCreate(Q.kCGSessionEventTap, Q.kCGHeadInsertEventTap,
                                          Q.kCGEventTapOptionListenOnly, mask, callback, None)
            if self.tap is None:
                log.error("no event tap (Accessibility off?): Esc Esc works only through the bar")
                self.started.set()
                return
            source = Q.CFMachPortCreateRunLoopSource(None, self.tap, 0)
            Q.CFRunLoopAddSource(Q.CFRunLoopGetCurrent(), source, Q.kCFRunLoopCommonModes)
            Q.CGEventTapEnable(self.tap, True)
            ok.set()
            self.started.set()
            log.info("event tap on: Esc Esc, the hotkey and the person's input are watched")
            Q.CFRunLoopRun()

        threading.Thread(target=run, daemon=True, name="input-watch").start()
        self.started.wait(3)
        return ok.is_set()


# ---------------------------------------------------------------- system permission dialogs

# The processes that show macOS's permission and security prompts.
SECURITY_OWNERS = frozenset({"UserNotificationCenter", "SecurityAgent", "coreautha", "coreauthd", "tccd",
                             "universalAccessAuthWarn", "Keychain Access", "loginwindow", "CoreServicesUIAgent",
                             "AuthenticationServicesAgent"})
# Buttons that refuse: the only ones Space Dive may press there, and only when asked to.
DENY_LABELS = ("don't allow", "dont allow", "deny", "cancel", "not now", "close", "запретить", "не разрешать",
               "отмена", "отменить", "отклонить", "не сейчас", "закрыть")
HAND_OVER = "Это системное разрешение — решите сами"


class PermissionDialog(Exception):
    """A step that would answer a system permission prompt for the person."""

    def __init__(self, detail: str = "") -> None:
        super().__init__(HAND_OVER + (f" ({detail})" if detail else ""))


def is_deny(label: str) -> bool:
    low = label.strip().lower().replace("’", "'")
    return any(low == d or low.startswith(d) for d in DENY_LABELS)


def goal_asks_to_deny(goal: str) -> bool:
    low = goal.lower().replace("’", "'")
    return any(d in low for d in DENY_LABELS if d not in ("close", "закрыть"))


def decide_press(owner: str | None, label: str, deny_asked: bool) -> None:
    """Raises PermissionDialog unless this press is allowed. `owner`: the process of the window
    under the point (None: none of the security ones); `label`: the AX title of the element."""
    if owner is None or owner not in SECURITY_OWNERS:
        return
    if deny_asked and is_deny(label):
        return
    raise PermissionDialog(f"{owner}: «{label or '?'}»")


def decide_keys(security_dialog_up: bool, keys: list[str] | None, deny_asked: bool) -> None:
    """While a permission prompt is up, no typing and no keys (Return would press its default),
    except Escape when the person asked to refuse."""
    if not security_dialog_up:
        return
    if deny_asked and keys and [k.lower() for k in keys] in (["escape"], ["esc"]):
        return
    raise PermissionDialog("keys while a permission prompt is open")


class SecurityGuard:
    """Asks the system what is under a press and whether a permission prompt is up."""

    deny_asked = False

    def windows_at(self, x: float, y: float) -> str | None:
        import Quartz as Q  # noqa: PLC0415

        for w in Q.CGWindowListCopyWindowInfo(Q.kCGWindowListOptionOnScreenOnly, Q.kCGNullWindowID) or []:
            if w.get("kCGWindowLayer", 0) < 0:
                continue
            b = w.get("kCGWindowBounds") or {}
            if b.get("X", 0) <= x < b.get("X", 0) + b.get("Width", 0) and b.get("Y", 0) <= y < b.get("Y", 0) + b.get("Height", 0):
                owner = str(w.get("kCGWindowOwnerName") or "")
                return owner if owner in SECURITY_OWNERS else None  # the topmost window decides
        return None

    def label_at(self, x: float, y: float) -> str:
        import ApplicationServices as AS  # noqa: PLC0415

        system = AS.AXUIElementCreateSystemWide()
        err, element = AS.AXUIElementCopyElementAtPosition(system, x, y, None)
        if err != 0 or element is None:
            return ""
        for attribute in ("AXTitle", "AXDescription", "AXValue"):
            err, value = AS.AXUIElementCopyAttributeValue(element, attribute, None)
            if err == 0 and value:
                return str(value)
        return ""

    def dialog_up(self) -> bool:
        import Quartz as Q  # noqa: PLC0415

        return any(str(w.get("kCGWindowOwnerName") or "") in SECURITY_OWNERS
                   for w in Q.CGWindowListCopyWindowInfo(Q.kCGWindowListOptionOnScreenOnly, Q.kCGNullWindowID) or []
                   if w.get("kCGWindowLayer", 0) >= 0)

    def check_press(self, x: float, y: float) -> None:
        owner = self.windows_at(x, y)
        decide_press(owner, self.label_at(x, y) if owner else "", self.deny_asked)

    def check_keys(self, keys: list[str] | None) -> None:
        decide_keys(self.dialog_up(), keys, self.deny_asked)
        from .pitfalls import secure_input  # noqa: PLC0415

        if secure_input():
            raise PermissionDialog("Secure Event Input is on (a password field): typing is yours")

    def owner_at(self, x: float, y: float) -> str | None:
        import os  # noqa: PLC0415

        import Quartz as Q  # noqa: PLC0415

        for w in Q.CGWindowListCopyWindowInfo(Q.kCGWindowListOptionOnScreenOnly, Q.kCGNullWindowID) or []:
            if w.get("kCGWindowLayer", 0) < 0 or w.get("kCGWindowOwnerPID") == os.getpid():
                continue
            b = w.get("kCGWindowBounds") or {}
            if b.get("X", 0) <= x < b.get("X", 0) + b.get("Width", 0) and b.get("Y", 0) <= y < b.get("Y", 0) + b.get("Height", 0):
                return str(w.get("kCGWindowOwnerName") or "")
        return None

    def role_at(self, x: float, y: float) -> str:
        import ApplicationServices as AS  # noqa: PLC0415

        err, element = AS.AXUIElementCopyElementAtPosition(AS.AXUIElementCreateSystemWide(), x, y, None)
        if err != 0 or element is None:
            return ""
        err, role = AS.AXUIElementCopyAttributeValue(element, "AXRole", None)
        return str(role) if err == 0 and role else ""

    def check_target(self, x: float, y: float) -> None:
        from .pitfalls import judge_target  # noqa: PLC0415

        owner = self.owner_at(x, y)
        if owner:
            judge_target(owner, self.role_at(x, y))


GUARD = SecurityGuard()
