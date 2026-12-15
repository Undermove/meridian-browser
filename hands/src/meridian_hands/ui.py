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
START_GRACE_S = 0.6


def violet(alpha=1.0):
    return NSColor.colorWithSRGBRed_green_blue_alpha_(*VIOLET, alpha)


class BarPanel(NSPanel):
    """A borderless panel says no to key status by default, so its field never got the keys."""

    def canBecomeKeyWindow(self):
        return True

    def canBecomeMainWindow(self):
        return False


class WaveView(NSView):
    """Bars that follow the microphone's level while it listens."""

    def initWithFrame_(self, frame):
        self = objc.super(WaveView, self).initWithFrame_(frame)
        self.levels = [0.0] * 48
        return self

    @objc.python_method
    def push(self, level):
        self.levels = self.levels[1:] + [level]
        self.setNeedsDisplay_(True)

    def drawRect_(self, rect):
        b = self.bounds()
        n = len(self.levels)
        step = b.size.width / n
        violet(0.9).set()
        for i, lv in enumerate(self.levels):
            hgt = max(2.0, lv * b.size.height)
            NSBezierPath.bezierPathWithRoundedRect_xRadius_yRadius_(
                NSMakeRect(i * step + 1, (b.size.height - hgt) / 2, max(1.0, step - 2), hgt), 1, 1).fill()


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
        self.worker = None
        self.stop_event = threading.Event()
        self.input_watch = None
        from .voice import Recorder  # noqa: PLC0415

        self.recorder = Recorder()
        self.started_at = 0.0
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
        # Dictation (voice.py): the mic toggles listening, ⌘D too; a wave shows it hears.
        self.mic = self.button("🎙", NSMakeRect(12, 44, 34, 28), "mic:")
        self.mic.setToolTip_("Голосом: ⌘D")
        self.wave = WaveView.alloc().initWithFrame_(NSMakeRect(52, 44, w - 166, 28))
        self.wave.setHidden_(True)
        content.addSubview_(self.wave)
        self.field = NSTextField.alloc().initWithFrame_(NSMakeRect(52, 44, w - 166, 28))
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
        """A session-level listen-only event tap (safety.py), not NSEvent monitors: it sees every
        app's input, and tells ours (tagged) from the person's."""
        from .safety import InputWatch  # noqa: PLC0415

        def hotkey():
            self.hands.bar_toggles += 1
            log.info("hotkey ⌃⌥Space%s", " (stops the task)" if self.busy() else "")
            if self.busy():
                self.request_stop("hotkey ⌃⌥Space")
            else:
                AppHelper.callAfter(self.toggle)

        def person(why):
            # A short grace after "Поехали": the hand that pressed it is still on the mouse.
            if self.busy() and time.monotonic() - self.started_at > START_GRACE_S:
                self.request_stop(f"person: {why}", pause_text=why)

        def local_keys(event):
            # ⌘D in the bar: voice on and off.
            if event.keyCode() == 2 and event.modifierFlags() & (1 << 20):
                AppHelper.callAfter(self.toggle_voice)
                return None
            return event

        NSEvent.addLocalMonitorForEventsMatchingMask_handler_(NSEventMaskKeyDown, local_keys)
        self.input_watch = InputWatch(lambda: self.request_stop("Esc Esc"), hotkey, person)
        if not self.input_watch.start():
            log.error("input watch failed to start")

    @objc.python_method
    def busy(self) -> bool:
        return self.worker is not None and self.worker.is_alive()

    @objc.python_method
    def request_stop(self, why, pause_text=None):
        """From any thread. The brake goes on at once, the planner ends, held input is released;
        the watchdog makes sure the task's thread follows."""
        from . import planner  # noqa: PLC0415
        from .actuators import HidActuator  # noqa: PLC0415
        from .safety import BRAKE, Watchdog, release_held  # noqa: PLC0415

        if not self.busy():
            log.info("stop requested (%s): nothing running", why)
            return
        if self.stop_event.is_set():
            return
        log.info("stop requested (%s)", why)
        self.stop_event.set()
        BRAKE.engage(why)
        killed = planner.stop_planners()
        if killed:
            log.info("stop: ended %d planner process(es)", killed)
        if self.task is not None:
            self.task.stop.set()
        poster = HidActuator((0.0, 0.0))
        release_held(poster.post_raw)
        AppHelper.callAfter(self.say, f"Пауза: {pause_text}. Управление у вас." if pause_text else "Остановлено")
        AppHelper.callAfter(self.ended)
        Watchdog().watch(self.worker, lambda: release_held(poster.post_raw), why)

    @objc.python_method
    def ours(self, event) -> bool:
        import Quartz  # noqa: PLC0415

        cg = event.CGEvent()
        return cg is not None and Quartz.CGEventGetIntegerValueField(cg, Quartz.kCGEventSourceUserData) == EVENT_TAG

    # actions
    @objc.python_method
    def toggle(self):
        if self.busy():
            self.request_stop("hotkey ⌃⌥Space")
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
        from AppKit import NSWorkspace  # noqa: PLC0415

        front = NSWorkspace.sharedWorkspace().frontmostApplication()
        if front is not None and front.processIdentifier() != os.getpid():
            self.previous_app = front  # where the work happens: it gets the focus back at "Поехали"
        NSApp.activateIgnoringOtherApps_(True)
        self.bar.makeKeyAndOrderFront_(None)
        self.bar.orderFrontRegardless()
        self.bar.makeKeyWindow()  # a non-activating panel takes the keys even when we aren't active
        self.bar.makeFirstResponder_(self.field)
        self.field.selectText_(None)  # a new task replaces the last one as the person types

    @objc.python_method
    def hand_focus_back(self):
        """The bar stays in sight, but the keys and clicks go to the app the person was in:
        the agent's ⌘O or typing must not land in the bar."""
        from AppKit import NSWorkspace  # noqa: PLC0415

        app = getattr(self, "previous_app", None)
        if app is not None:
            # macOS 14+ activation is cooperative: hand it over first, then ask, then step back.
            if hasattr(NSApp, "yieldActivationToApplication_"):
                NSApp.yieldActivationToApplication_(app)
            app.activateWithOptions_(0)
        NSApp.deactivate()
        front = NSWorkspace.sharedWorkspace().frontmostApplication()
        log.info("focus back to %s; frontmost now %s", app.localizedName() if app else "-",
                 front.localizedName() if front else "-")

    def mic_(self, _sender):
        self.toggle_voice()

    @objc.python_method
    def toggle_voice(self):
        """Listening on, or off: then the words go into the field and the task runs."""
        voice = self.hands.voice
        if voice is None or not voice.available():
            self.say("Голос ещё готовится: напечатайте задачу")
            return
        if self.recorder.recording:
            audio = self.recorder.stop()
            self.wave.setHidden_(True)
            self.field.setHidden_(False)
            self.mic.setTitle_("🎙")
            if audio is None:
                self.say("Не расслышал, попробуйте ещё раз")
                return
            self.say("Распознаю…")

            def work():
                try:
                    words = voice.text(audio)
                except Exception as error:  # noqa: BLE001
                    log.exception("voice failed")
                    AppHelper.callAfter(self.say, f"Голос не сработал: {error}")
                    return
                AppHelper.callAfter(self.heard, words)

            threading.Thread(target=work, daemon=True, name="voice").start()
            return
        try:
            self.recorder.start()
        except Exception as error:  # noqa: BLE001
            log.exception("microphone failed")
            self.say(f"Микрофон недоступен: {error}")
            return
        self.mic.setTitle_("■")
        self.field.setHidden_(True)
        self.wave.setHidden_(False)
        self.say("Говорите, я слушаю… (⌘D или 🎙 ещё раз: готово)")
        threading.Thread(target=voice.load, daemon=True, name="voice-load").start()  # warm while they speak
        self.tick_wave()

    @objc.python_method
    def tick_wave(self):
        if self.recorder.recording:
            self.wave.push(self.recorder.level)
            AppHelper.callLater(0.05, self.tick_wave)

    @objc.python_method
    def heard(self, words):
        if not words:
            self.say("Не расслышал, попробуйте ещё раз")
            return
        self.field.setStringValue_(words)
        self.go_(None)

    def go_(self, _sender):
        from .safety import BRAKE  # noqa: PLC0415

        goal = str(self.field.stringValue()).strip()
        if not goal or self.busy():
            return
        self.stop_event = threading.Event()
        self.started_at = time.monotonic()
        BRAKE.release()
        self.hand_focus_back()
        log.info("task requested: %s", goal)
        self.worker = threading.Thread(target=self.run, args=(goal,), daemon=True, name="task")
        self.worker.start()

    def stop_(self, _sender):
        self.request_stop("Stop button")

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
        self.request_stop(f"person: {why}", pause_text=why)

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
            stop = self.stop_event
            AppHelper.callAfter(self.started)
            AppHelper.callAfter(self.say, "Готовлюсь…")
            # The display the person works on: the one under the pointer.
            index = mac.display_at(*mac.cursor())
            log.info("displays: %s; capturing %d", [(d["index"], d["name"], int(d["width"]), int(d["height"]),
                     d["scale"], "main" if d["main"] else "") for d in mac.displays()], index)
            source = mac.DisplaySource(index, exclude_pid=os.getpid())
            log.info("task: loading the model")
            engine = self.hands.ensure_engine()
            if stop.is_set():
                log.info("task stopped while loading")
                return
            engine.warm(source)
            if stop.is_set():
                log.info("task stopped while warming up")
                return
            task = Task(goal, engine, source, HidActuator(source.origin), self.hands.ask,
                        confirm=self.confirm, news=self.news)
            task.stop = stop  # one stop for the whole run
            task.displays, task.display_index = mac.displays(), index
            self.task = task
            result = task.run()
            if not stop.is_set():
                AppHelper.callAfter(self.say, result.get("say") or {"done": "Готово", "stopped": "Остановлено"}.get(
                    result["outcome"], result["outcome"]))
        except Exception as error:  # noqa: BLE001
            log.exception("task failed")
            AppHelper.callAfter(self.say, f"Не вышло: {error}")
        finally:
            self.task = None
            log.info("task thread ended")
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

    def visible(self) -> bool:
        return bool(self.controller.bar.isVisible())

    def typing_ready(self) -> bool:
        """The bar is key and its field has the keys: what a person types lands there."""
        bar = self.controller.bar
        responder = bar.firstResponder()
        field = self.controller.field
        return bool(bar.isKeyWindow() and responder is not None and
                    (responder == field or responder == field.currentEditor()))

    def running(self) -> bool:
        return self.controller.busy()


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
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s", force=True)
    start_parent_watch(a.parent_pid)
    hands = Hands(a.model, planner=a.planner, name=a.name)
    sock = listen(a.socket)  # bound before the UI, so a bad path fails at once
    threading.Thread(target=serve, args=(hands, a.socket, sock), daemon=True).start()
    run_ui(hands)


if __name__ == "__main__":
    main()
