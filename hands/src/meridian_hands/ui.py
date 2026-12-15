"""Space Dive's foreground experience: ⌃⌥Space bar, an overlay where it acts, Stop, takeover.

An accessory AppKit app (no Dock icon) living in the sidecar process:
- ⌃⌥Space (global, needs Accessibility) shows the bar at the top centre; again hides it.
- Enter runs the task on the main display with the real pointer (HidActuator), planned by the agent.
- The overlay draws a ring and a label where the agent acts and a glow at the screen edge;
  it ignores the mouse, and the capture leaves our own windows out.
- The person's own mouse or keys (anything without our EVENT_TAG) pause it at once;
  Esc twice within a second, the Stop button or ⌃⌥Space stop it.
- A step marked consequential asks in the bar (Yes / No) and waits.
"""

from __future__ import annotations

import logging
import os
import threading
import time

import objc
from AppKit import (
    NSApp,
    NSApplication,
    NSApplicationActivationPolicyAccessory,
    NSBackingStoreBuffered,
    NSBezierPath,
    NSButton,
    NSColor,
    NSEvent,
    NSEventMaskKeyDown,
    NSEventMaskLeftMouseDown,
    NSEventMaskMouseMoved,
    NSEventMaskRightMouseDown,
    NSFont,
    NSMakeRect,
    NSPanel,
    NSScreen,
    NSStatusWindowLevel,
    NSTextField,
    NSView,
    NSWindow,
    NSWindowCollectionBehaviorCanJoinAllSpaces,
    NSWindowCollectionBehaviorStationary,
    NSWindowStyleMaskBorderless,
    NSWindowStyleMaskNonactivatingPanel,
)
from Foundation import NSObject
from PyObjCTools import AppHelper

from .actuators import EVENT_TAG, HidActuator
from .planner import Task

log = logging.getLogger(__name__)

SPACE, ESC = 49, 53
CTRL, ALT = 1 << 18, 1 << 19
VIOLET = (0.545, 0.424, 1.0)
DOUBLE_ESC_S = 1.0


def violet(alpha=1.0):
    return NSColor.colorWithSRGBRed_green_blue_alpha_(*VIOLET, alpha)


class BarPanel(NSPanel):
    """A borderless panel says no to key status by default, so its field never got the keys."""

    def canBecomeKeyWindow(self):
        return True

    def canBecomeMainWindow(self):
        return False


class OverlayView(NSView):
    def initWithFrame_(self, frame):
        self = objc.super(OverlayView, self).initWithFrame_(frame)
        self.point = None
        self.label = ""
        self.active = False
        return self

    def isFlipped(self):
        return True

    def drawRect_(self, rect):
        if not self.active:
            return
        b = self.bounds()
        violet(0.75).set()
        edge = NSBezierPath.bezierPathWithRect_(NSMakeRect(1.5, 1.5, b.size.width - 3, b.size.height - 3))
        edge.setLineWidth_(3)
        edge.stroke()
        if self.point:
            x, y = self.point
            ring = NSBezierPath.bezierPathWithOvalInRect_(NSMakeRect(x - 22, y - 22, 44, 44))
            ring.setLineWidth_(2.5)
            ring.stroke()
            if self.label:
                attrs = {"NSFont": NSFont.boldSystemFontOfSize_(12), "NSColor": NSColor.whiteColor()}
                from Foundation import NSString  # noqa: PLC0415

                text = NSString.stringWithString_(self.label)
                size = text.sizeWithAttributes_(attrs)
                box = NSMakeRect(x + 28, y - 10, size.width + 14, size.height + 6)
                violet().set()
                NSBezierPath.bezierPathWithRoundedRect_xRadius_yRadius_(box, 6, 6).fill()
                text.drawAtPoint_withAttributes_((box.origin.x + 7, box.origin.y + 3), attrs)


class Controller(NSObject):
    def initWithHands_(self, hands):
        self = objc.super(Controller, self).init()
        self.hands = hands
        self.task = None
        self.last_esc = 0.0
        self.pending_confirm = None
        self.build()
        self.watching = False
        self.watch_when_allowed()
        return self

    # windows
    @objc.python_method
    def build(self):
        screen = NSScreen.mainScreen().frame()
        w, h = 560, 86
        self.bar = BarPanel.alloc().initWithContentRect_styleMask_backing_defer_(
            NSMakeRect((screen.size.width - w) / 2, screen.size.height - h - 40, w, h),
            NSWindowStyleMaskNonactivatingPanel | NSWindowStyleMaskBorderless, NSBackingStoreBuffered, False)
        self.bar.setLevel_(NSStatusWindowLevel + 1)
        self.bar.setMovableByWindowBackground_(True)
        self.bar.setBackgroundColor_(NSColor.windowBackgroundColor())
        self.bar.setCollectionBehavior_(NSWindowCollectionBehaviorCanJoinAllSpaces)
        self.bar.setHasShadow_(True)
        content = self.bar.contentView()
        content.setWantsLayer_(True)
        content.layer().setCornerRadius_(14)
        self.field = NSTextField.alloc().initWithFrame_(NSMakeRect(16, 44, w - 130, 28))
        self.field.setPlaceholderString_(f"{self.hands.name}: что сделать?")
        self.field.setFont_(NSFont.systemFontOfSize_(15))
        self.field.setBezeled_(False)
        self.field.setDrawsBackground_(False)
        self.field.setTarget_(self)
        self.field.setAction_("go:")
        content.addSubview_(self.field)
        self.go_button = self.button("Поехали", NSMakeRect(w - 108, 44, 92, 28), "go:")
        self.status = NSTextField.labelWithString_("⌃⌥Пробел: свернуть · Esc Esc: стоп")
        self.status.setFrame_(NSMakeRect(16, 12, w - 250, 22))
        self.status.setTextColor_(NSColor.secondaryLabelColor())
        content.addSubview_(self.status)
        self.stop_button = self.button("Стоп", NSMakeRect(w - 108, 10, 92, 26), "stop:")
        self.yes = self.button("Да", NSMakeRect(w - 220, 10, 50, 26), "yes:")
        self.no = self.button("Нет", NSMakeRect(w - 166, 10, 50, 26), "no:")
        for b in (self.stop_button, self.yes, self.no):
            b.setHidden_(True)

        self.overlay = NSWindow.alloc().initWithContentRect_styleMask_backing_defer_(
            screen, NSWindowStyleMaskBorderless, NSBackingStoreBuffered, False)
        self.overlay.setOpaque_(False)
        self.overlay.setBackgroundColor_(NSColor.clearColor())
        self.overlay.setIgnoresMouseEvents_(True)
        self.overlay.setLevel_(NSStatusWindowLevel)
        self.overlay.setCollectionBehavior_(NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorStationary)
        self.view = OverlayView.alloc().initWithFrame_(screen)
        self.overlay.setContentView_(self.view)

    @objc.python_method
    def button(self, title, frame, action):
        b = NSButton.buttonWithTitle_target_action_(title, self, action)
        b.setFrame_(frame)
        self.bar.contentView().addSubview_(b)
        return b

    # global keys and the person's own input
    @objc.python_method
    def watch_when_allowed(self):
        """The key and mouse watch starts once Accessibility is on (checked quietly every 2 s):
        nothing here asks macOS for anything; only the person's button in Meridian does."""
        from . import mac  # noqa: PLC0415

        if self.watching:
            return
        if mac.permissions()["ax"]:
            self.watching = True
            self.watch()
        else:
            AppHelper.callLater(2.0, self.watch_when_allowed)

    @objc.python_method
    def watch(self):
        def on_key(event):
            code, flags = event.keyCode(), event.modifierFlags()
            if self.ours(event):
                return
            if code == SPACE and flags & CTRL and flags & ALT:
                self.hands.bar_toggles += 1
                AppHelper.callAfter(self.toggle)
            elif code == ESC:
                now = time.monotonic()
                if now - self.last_esc < DOUBLE_ESC_S:
                    AppHelper.callAfter(self.stop_, None)
                self.last_esc = now
            elif self.task is not None and not self.bar.isKeyWindow():
                AppHelper.callAfter(self.person_took_over, "вы печатаете")

        def on_mouse(event):
            if self.task is not None and not self.ours(event):
                AppHelper.callAfter(self.person_took_over, "вы двигаете мышь")

        NSEvent.addGlobalMonitorForEventsMatchingMask_handler_(NSEventMaskKeyDown, on_key)
        NSEvent.addGlobalMonitorForEventsMatchingMask_handler_(
            NSEventMaskMouseMoved | NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown, on_mouse)

        def local(event):
            on_key(event)
            return event

        NSEvent.addLocalMonitorForEventsMatchingMask_handler_(NSEventMaskKeyDown, local)

    @objc.python_method
    def ours(self, event) -> bool:
        import Quartz  # noqa: PLC0415

        cg = event.CGEvent()
        return cg is not None and Quartz.CGEventGetIntegerValueField(cg, Quartz.kCGEventSourceUserData) == EVENT_TAG

    # actions
    @objc.python_method
    def toggle(self):
        if self.task is not None:
            self.stop_(None)
            return
        if self.bar.isVisible():
            self.bar.orderOut_(None)
        else:
            self.present()

    @objc.python_method
    def show_bar(self):
        """The "bar" op: like the hotkey when the bar is hidden; brings it forward when it is shown."""
        self.present()

    @objc.python_method
    def present(self):
        """Shows the bar ready for typing: this accessory app comes forward, the bar becomes key,
        the field takes the keys."""
        NSApp.activateIgnoringOtherApps_(True)
        self.bar.makeKeyAndOrderFront_(None)
        self.bar.orderFrontRegardless()
        self.bar.makeFirstResponder_(self.field)

    def go_(self, _sender):
        goal = str(self.field.stringValue()).strip()
        if not goal or self.task is not None:
            return
        threading.Thread(target=self.run, args=(goal,), daemon=True).start()

    def stop_(self, _sender):
        if self.task is not None:
            self.task.stop.set()
            self.say("Остановлено")

    def yes_(self, _sender):
        self.answer(True)

    def no_(self, _sender):
        self.answer(False)

    @objc.python_method
    def answer(self, ok):
        if self.pending_confirm:
            box, done = self.pending_confirm
            box["ok"] = ok
            done.set()

    @objc.python_method
    def person_took_over(self, why):
        if self.task is not None and not self.task.pause.is_set():
            self.task.stop.set()  # the person's input always wins; they start a new task or say "продолжи"
            self.say(f"Пауза: {why}. Управление у вас.")

    @objc.python_method
    def say(self, text):
        self.status.setStringValue_(text)

    # the task (background thread)
    @objc.python_method
    def run(self, goal):
        from . import mac  # noqa: PLC0415

        try:
            missing = self.hands.planner_missing()
            if missing:  # no planner: say what to do before loading the model
                AppHelper.callAfter(self.say, missing)
                return
            source = mac.DisplaySource(exclude_pid=os.getpid())
            engine = self.hands.ensure_engine()
            AppHelper.callAfter(self.say, "Готовлюсь…")
            engine.warm(source)
            task = Task(goal, engine, source, HidActuator(source.origin), self.hands.ask,
                        confirm=self.confirm, news=self.news)
            self.task = task
            AppHelper.callAfter(self.started)
            result = task.run()
            AppHelper.callAfter(self.say, result.get("say") or {"done": "Готово", "stopped": "Остановлено"}.get(
                result["outcome"], result["outcome"]))
        except Exception as error:  # noqa: BLE001
            log.exception("task failed")
            AppHelper.callAfter(self.say, f"Не вышло: {error}")
        finally:
            self.task = None
            AppHelper.callAfter(self.ended)

    @objc.python_method
    def started(self):
        self.stop_button.setHidden_(False)
        self.view.active = True
        self.overlay.orderFrontRegardless()
        self.view.setNeedsDisplay_(True)

    @objc.python_method
    def ended(self):
        self.stop_button.setHidden_(True)
        self.view.active = False
        self.view.point = None
        self.view.setNeedsDisplay_(True)
        self.overlay.orderOut_(None)

    @objc.python_method
    def news(self, event):
        kind = event["kind"]
        if kind == "plan":
            AppHelper.callAfter(self.say, event.get("say") or "Думаю…")
        elif kind == "step" and event["step"].get("instruction"):
            AppHelper.callAfter(self.mark, None, event["step"]["instruction"])

    @objc.python_method
    def mark(self, point, label):
        if point is not None:
            self.view.point = point
        self.view.label = label[:60]
        self.view.setNeedsDisplay_(True)

    @objc.python_method
    def confirm(self, question) -> bool:
        done = threading.Event()
        box = {"ok": False}
        self.pending_confirm = (box, done)
        AppHelper.callAfter(self.ask_confirm, question)
        done.wait(120)
        self.pending_confirm = None
        AppHelper.callAfter(self.hide_confirm)
        return box["ok"]

    @objc.python_method
    def ask_confirm(self, question):
        self.say(f"Проверьте: {question}")
        self.yes.setHidden_(False)
        self.no.setHidden_(False)
        self.bar.orderFrontRegardless()

    @objc.python_method
    def hide_confirm(self):
        self.yes.setHidden_(True)
        self.no.setHidden_(True)


class BarHook:
    """What the socket thread may call into the UI: every AppKit call hops to the main thread."""

    def __init__(self, controller):
        self.controller = controller

    def show_bar(self):
        AppHelper.callAfter(self.controller.show_bar)


# The controller lives as long as the process (NSApplication can't hold a Python attribute).
_ALIVE: list = []


def setup_ui(hands):
    """The bar, the overlay and the key watch, not shown yet; returns the controller."""
    app = NSApplication.sharedApplication()
    app.setActivationPolicy_(NSApplicationActivationPolicyAccessory)
    controller = Controller.alloc().initWithHands_(hands)
    _ALIVE.append(controller)
    hands.ui = BarHook(controller)
    return controller


def run_ui(hands) -> None:
    setup_ui(hands)
    AppHelper.runEventLoop()


def main() -> None:
    from .server import Hands, arguments, listen, serve, start_parent_watch  # noqa: PLC0415

    a = arguments("Space Dive: bar + sidecar").parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    start_parent_watch(a.parent_pid)
    hands = Hands(a.model, planner=a.planner, name=a.name)
    sock = listen(a.socket)  # bound before the UI, so a bad path fails at once
    threading.Thread(target=serve, args=(hands, a.socket, sock), daemon=True).start()
    run_ui(hands)


if __name__ == "__main__":
    main()
