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
import re
import threading
import time

import objc
import Quartz  # noqa: F401 - makes CGColor a real type for layer colours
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
BAR_W, BAR_H = 540, 92
VOICE_ON = 0.12            # the level that counts as speech
END_OF_PHRASE_S = 0.5      # quiet that ends a direct command (the fast path)
END_OF_REQUEST_S = 1.0     # quiet that ends anything else (people pause mid-sentence)
SESSION_IDLE_S = float(os.environ.get("MERIDIAN_HANDS_SESSION_IDLE", "60"))  # a session ends after this long without speech
REQUIRE_WAKE = False       # «Меридиан, …» / «Space Dive, …» needed (when others talk nearby)
IDLE_HINT = "⌘D: голосом · Esc Esc: стоп · ⌃⌥Пробел: свернуть"
START_GRACE_S = 0.6


def violet(alpha=1.0):
    return NSColor.colorWithSRGBRed_green_blue_alpha_(*VIOLET, alpha)


NOTE_COLORS = {}


def _note_colors():
    NOTE_COLORS.update({"red": NSColor.systemRedColor(), "красный": NSColor.systemRedColor(),
                        "blue": NSColor.systemBlueColor(), "green": NSColor.systemGreenColor(),
                        "yellow": NSColor.systemYellowColor(), "black": NSColor.labelColor(),
                        "white": NSColor.whiteColor(), "violet": violet()})



def _planner_steer() -> bool:
    from . import planner as _planner  # noqa: PLC0415

    return _planner.STEER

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
        """The mockup's look: a violet edge with a soft inner glow, a ring with a halo where the
        agent acts, and its step as a violet label."""
        for x, y, text, color, size in getattr(self, "notes", []):
            attrs = {"NSFont": NSFont.boldSystemFontOfSize_(size), "NSColor": NOTE_COLORS.get(color, violet())}
            from Foundation import NSString  # noqa: PLC0415

            NSString.stringWithString_(text).drawAtPoint_withAttributes_((x, y), attrs)
        if not self.active:
            return
        b = self.bounds()
        for inset, width, alpha in ((1.5, 3, 0.7), (6, 10, 0.12), (14, 14, 0.06)):
            violet(alpha).set()
            edge = NSBezierPath.bezierPathWithRect_(NSMakeRect(inset, inset, b.size.width - 2 * inset, b.size.height - 2 * inset))
            edge.setLineWidth_(width)
            edge.stroke()
        if self.point:
            x, y = self.point
            violet(0.18).set()
            halo = NSBezierPath.bezierPathWithOvalInRect_(NSMakeRect(x - 29, y - 29, 58, 58))
            halo.setLineWidth_(6)
            halo.stroke()
            violet().set()
            ring = NSBezierPath.bezierPathWithOvalInRect_(NSMakeRect(x - 23, y - 23, 46, 46))
            ring.setLineWidth_(2.5)
            ring.stroke()
            if self.label:
                attrs = {"NSFont": NSFont.boldSystemFontOfSize_(11.5), "NSColor": NSColor.whiteColor()}
                from Foundation import NSString  # noqa: PLC0415

                text = NSString.stringWithString_(self.label)
                size = text.sizeWithAttributes_(attrs)
                box = NSMakeRect(x + 30, y - 12, size.width + 16, size.height + 6)
                violet().set()
                NSBezierPath.bezierPathWithRoundedRect_xRadius_yRadius_(box, 6, 6).fill()
                text.drawAtPoint_withAttributes_((box.origin.x + 8, box.origin.y + 3), attrs)


class Controller(NSObject):
    def initWithHands_(self, hands):
        self = objc.super(Controller, self).init()
        self.hands = hands
        self.task = None
        self.last_esc = 0.0
        self.pending_confirm = None
        self.build()
        from AppKit import NSWorkspace  # noqa: PLC0415

        NSWorkspace.sharedWorkspace().notificationCenter().addObserver_selector_name_object_(
            self, "spaceChanged:", "NSWorkspaceActiveSpaceDidChangeNotification", None)
        self.watching = False
        self.worker = None
        self.stop_event = threading.Event()
        self.input_watch = None
        self.last_hotkey = 0.0
        self.session = None
        self.orb = None
        from .voice import Recorder  # noqa: PLC0415

        self.recorder = Recorder()
        self.started_at = 0.0
        self.last_outcome = ""
        self.state = "idle"
        self.watch_when_allowed()
        return self

    # windows
    @objc.python_method
    def build(self):
        """The bar from the approved mockup (v2): a translucent rounded pill at the top centre, a
        violet hairline, a grip, the mic, a borderless field, «Поехали», and a hint line. Its states:
        idle, listening (wave), working (step + Stop), confirm (Да/Нет), done."""
        from AppKit import NSVisualEffectView  # noqa: PLC0415

        screen = NSScreen.mainScreen().frame()
        w, h = BAR_W, BAR_H
        self.bar = BarPanel.alloc().initWithContentRect_styleMask_backing_defer_(
            NSMakeRect((screen.size.width - w) / 2, screen.size.height - h - 36, w, h),
            NSWindowStyleMaskNonactivatingPanel | NSWindowStyleMaskBorderless, NSBackingStoreBuffered, False)
        self.bar.setLevel_(NSStatusWindowLevel + 1)
        self.bar.setMovableByWindowBackground_(True)
        self.bar.setOpaque_(False)
        self.bar.setBackgroundColor_(NSColor.clearColor())
        from .orb import EVERYWHERE  # noqa: PLC0415

        self.bar.setCollectionBehavior_(EVERYWHERE)
        self.bar.setHasShadow_(True)
        glass = NSVisualEffectView.alloc().initWithFrame_(NSMakeRect(0, 0, w, h))
        glass.setMaterial_(6)  # popover: light in light mode, dark in dark mode
        glass.setBlendingMode_(0)  # behind window
        glass.setState_(1)  # always active
        glass.setWantsLayer_(True)
        glass.layer().setCornerRadius_(16)
        glass.layer().setMasksToBounds_(True)
        glass.layer().setBorderWidth_(1)
        glass.layer().setBorderColor_(violet(0.4).CGColor())
        self.bar.setContentView_(glass)
        content = glass
        grip = NSView.alloc().initWithFrame_(NSMakeRect((w - 40) / 2, h - 10, 40, 4))
        grip.setWantsLayer_(True)
        grip.layer().setCornerRadius_(2)
        grip.layer().setBackgroundColor_(NSColor.tertiaryLabelColor().CGColor())
        content.addSubview_(grip)
        row_y = h - 50
        # Dictation (voice.py): the mic toggles listening, ⌘D too; a wave shows it hears.
        self.mic = self.round_button("🎙", NSMakeRect(12, row_y + 4, 30, 30), "mic:")
        self.mic.setToolTip_("Голосом: ⌘D")
        self.wave = WaveView.alloc().initWithFrame_(NSMakeRect(52, row_y + 4, w - 170, 30))
        self.wave.setHidden_(True)
        content.addSubview_(self.wave)
        self.field = NSTextField.alloc().initWithFrame_(NSMakeRect(50, row_y + 6, w - 166, 26))
        self.field.setPlaceholderString_("Что сделать?")
        self.field.setFont_(NSFont.systemFontOfSize_(16))
        self.field.setBezeled_(False)
        self.field.setBordered_(False)
        self.field.setFocusRingType_(1)  # none
        self.field.setDrawsBackground_(False)
        self.field.setTarget_(self)
        self.field.setAction_("go:")
        content.addSubview_(self.field)
        self.go_button = self.pill("Поехали", NSMakeRect(w - 108, row_y + 4, 96, 30), "go:", violet())
        self.stop_button = self.pill("Стоп", NSMakeRect(w - 108, row_y + 4, 96, 30), "stop:",
                                     NSColor.systemRedColor())
        self.yes = self.pill("Да", NSMakeRect(w - 168, 10, 70, 26), "yes:", violet())
        self.no = self.pill("Нет", NSMakeRect(w - 92, 10, 80, 26), "no:", NSColor.systemGrayColor())
        for b in (self.stop_button, self.yes, self.no):
            b.setHidden_(True)
        self.status = NSTextField.labelWithString_(IDLE_HINT)
        self.status.setFrame_(NSMakeRect(16, 12, w - 200, 18))
        self.status.setFont_(NSFont.systemFontOfSize_(11.5))
        self.status.setTextColor_(NSColor.secondaryLabelColor())
        self.status.setLineBreakMode_(4)  # truncate tail
        content.addSubview_(self.status)

        self.overlay = NSWindow.alloc().initWithContentRect_styleMask_backing_defer_(
            screen, NSWindowStyleMaskBorderless, NSBackingStoreBuffered, False)
        self.overlay.setOpaque_(False)
        self.overlay.setBackgroundColor_(NSColor.clearColor())
        self.overlay.setIgnoresMouseEvents_(True)
        self.overlay.setLevel_(NSStatusWindowLevel)
        self.overlay.setCollectionBehavior_(EVERYWHERE)
        self.view = OverlayView.alloc().initWithFrame_(screen)
        self.overlay.setContentView_(self.view)

    @objc.python_method
    def button(self, title, frame, action):
        b = NSButton.buttonWithTitle_target_action_(title, self, action)
        b.setFrame_(frame)
        self.bar.contentView().addSubview_(b)
        return b

    @objc.python_method
    def pill(self, title, frame, action, color):
        """A filled rounded button: white text on a colour (violet for the main action)."""
        from AppKit import NSAttributedString  # noqa: PLC0415

        b = NSButton.alloc().initWithFrame_(frame)
        b.setBordered_(False)
        b.setWantsLayer_(True)
        b.layer().setCornerRadius_(frame.size.height / 2)
        b.layer().setBackgroundColor_(color.CGColor())
        b.setAttributedTitle_(NSAttributedString.alloc().initWithString_attributes_(
            title, {"NSColor": NSColor.whiteColor(), "NSFont": NSFont.boldSystemFontOfSize_(13)}))
        b.setTarget_(self)
        b.setAction_(action)
        self.bar.contentView().addSubview_(b)
        return b

    @objc.python_method
    def round_button(self, title, frame, action):
        b = NSButton.alloc().initWithFrame_(frame)
        b.setBordered_(False)
        b.setTitle_(title)
        b.setWantsLayer_(True)
        b.layer().setCornerRadius_(frame.size.height / 2)
        b.layer().setBackgroundColor_(NSColor.quaternaryLabelColor().CGColor())
        b.setTarget_(self)
        b.setAction_(action)
        self.bar.contentView().addSubview_(b)
        return b

    @objc.python_method
    def set_state(self, state, text=""):
        """idle | listening | working | confirm | done: what the bar shows."""
        self.state = state
        working = state == "working"
        self.go_button.setHidden_(working or state == "confirm")
        self.stop_button.setHidden_(not working)
        self.yes.setHidden_(state != "confirm")
        self.no.setHidden_(state != "confirm")
        self.field.setEditable_(not working)
        self.mic.layer().setBackgroundColor_((violet() if state == "listening" else NSColor.quaternaryLabelColor()).CGColor())
        color = {"working": violet(), "confirm": NSColor.systemOrangeColor(), "done": NSColor.systemGreenColor()}.get(
            state, NSColor.secondaryLabelColor())
        self.status.setTextColor_(color)
        self.status.setStringValue_(text or IDLE_HINT)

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
                return
            now = time.monotonic()
            if now - self.last_hotkey < 0.4:  # twice: the typing bar
                self.last_hotkey = 0.0
                AppHelper.callAfter(self.stop_session, "")
                AppHelper.callAfter(self.toggle)
                return
            self.last_hotkey = now
            AppHelper.callAfter(self.toggle_session)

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
        warm = getattr(getattr(self.hands, "ask", None), "warm", None)
        if warm is not None and not self.busy():
            threading.Thread(target=warm, daemon=True, name="planner-warm").start()  # ready by «Поехали»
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
            self.set_state("idle")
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
        self.set_state("listening", "Говорите, я слушаю… ⌘D — готово")
        self.field.setHidden_(True)
        self.wave.setHidden_(False)
        threading.Thread(target=voice.load, daemon=True, name="voice-load").start()  # warm while they speak
        self.tick_wave()

    @objc.python_method
    def listen_and_run(self):
        """Hands-free: the bar opens listening; the words show as they come; ~1.5 s of quiet after
        speech (or 10 s) ends it, and the task runs."""
        voice = self.hands.voice
        if voice is None or not voice.available() or self.busy():
            return
        self.present()
        self.field.setStringValue_("")
        self.field.setPlaceholderString_("Говорите, я слушаю…")
        try:
            self.recorder.start()
        except Exception as error:  # noqa: BLE001
            log.exception("microphone failed")
            self.say(f"Микрофон недоступен: {error}")
            return
        self.wave.setFrame_(NSMakeRect(16, 10, BAR_W - 200, 22))
        self.wave.setHidden_(False)
        self.status.setHidden_(True)
        self.set_state("listening", "")
        self.listen_started = time.monotonic()
        self.heard_speech_at = None
        self.last_loud = time.monotonic()
        threading.Thread(target=voice.load, daemon=True, name="voice-load").start()
        self.tick_listen()

    @objc.python_method
    def tick_listen(self):
        if not self.recorder.recording:
            return
        now = time.monotonic()
        level = self.recorder.level
        self.wave.push(level)
        if level > 0.12:
            self.last_loud = now
            self.heard_speech_at = self.heard_speech_at or now
        # A live transcript about three times a second (Parakeet takes ~0.1 s per phrase).
        if self.heard_speech_at and int((now - self.listen_started) * 3) != getattr(self, "partial_tick", -1):
            self.partial_tick = int((now - self.listen_started) * 3)
            self.partial_text()
        quiet = self.heard_speech_at and now - self.last_loud > 1.5
        if quiet or now - self.listen_started > 10:
            self.finish_listening()
            return
        AppHelper.callLater(0.05, self.tick_listen)

    @objc.python_method
    def partial_text(self):
        import numpy as np  # noqa: PLC0415

        with self.recorder.lock:
            chunks = list(self.recorder.chunks)
        if not chunks or getattr(self, "partial_busy", False):
            return
        audio = np.concatenate(chunks)
        self.partial_busy = True

        def work():
            try:
                words = self.hands.voice.text(audio)
                AppHelper.callAfter(self.field.setStringValue_, words)
            except Exception:  # noqa: BLE001
                log.exception("partial transcript")
            finally:
                self.partial_busy = False

        threading.Thread(target=work, daemon=True, name="voice-partial").start()

    @objc.python_method
    def finish_listening(self):
        audio = self.recorder.stop()
        self.wave.setHidden_(True)
        self.status.setHidden_(False)
        self.field.setPlaceholderString_("Что сделать?")
        if audio is None:
            self.set_state("idle", "Не расслышал, попробуйте ещё раз")
            return
        self.set_state("idle", "Распознаю…")
        voice = self.hands.voice

        def work():
            try:
                words = voice.text(audio)
            except Exception as error:  # noqa: BLE001
                log.exception("voice failed")
                AppHelper.callAfter(self.say, f"Голос не сработал: {error}")
                return
            log.info("voice task: %r", words)
            AppHelper.callAfter(self.heard, words)

        threading.Thread(target=work, daemon=True, name="voice").start()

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

    # ---------------------------------------------------------------- the voice session (Orb v3)

    @objc.python_method
    def speak(self, text):
        if getattr(self, "speaker", None) is None:
            from .speech import Speaker  # noqa: PLC0415

            self.speaker = Speaker()
        self.speaker.say(text)

    @objc.python_method
    def ensure_orb(self):
        if self.orb is None:
            from .orb import Orb  # noqa: PLC0415

            self.orb = Orb(self.orb_clicked, on_stop=self.orb_stop)
        return self.orb

    @objc.python_method
    def orbing(self) -> bool:
        """The orb is the one UI while a voice session or a typed task runs (the bar only takes the typing)."""
        return getattr(self, "session", None) is not None or bool(getattr(self, "typed", False))

    @objc.python_method
    def orb_stop(self):
        """Stop on the orb's pill: declines an open confirmation, else stops the task."""
        if self.pending_confirm:
            self.answer(False)
            return
        self.request_stop("Stop button")

    @objc.python_method
    def orb_clicked(self, option):
        if self.pending_confirm and getattr(self, "typed", False) and not option:
            self.answer(True)  # a typed task's confirmation: the orb is «Да», Stop is «Нет»
            return
        if option:  # ⌥-click: the typing bar
            self.stop_session("")
            self.present()
            return
        self.toggle_session()

    @objc.python_method
    def toggle_session(self):
        if self.session is not None:
            self.stop_session("Сессия закончена")
        else:
            self.start_session()

    @objc.python_method
    def start_session(self):
        """Listens until Stop or 60 s of silence; each phrase is a command: the fast path runs it
        at once, anything else goes to the planner."""
        voice = self.hands.voice
        orb = self.ensure_orb()
        orb.show()
        if voice is None or not voice.available():
            orb.set("idle", "Голос ещё готовится")
            return
        try:
            self.recorder.start()
        except Exception as error:  # noqa: BLE001
            log.exception("microphone failed")
            orb.set("idle", f"Микрофон недоступен: {error}")
            return
        warm = getattr(getattr(self.hands, "ask", None), "warm", None)
        if warm is not None:
            threading.Thread(target=warm, daemon=True, name="planner-warm").start()
        for model in (getattr(self.hands, "ask", None), getattr(self.hands, "ask_fast", None)):
            if getattr(model, "keep", None) is not None:
                model.keep(True)  # one conversation for the whole session
        threading.Thread(target=voice.load, daemon=True, name="voice-load").start()
        from . import intents_llm  # noqa: PLC0415

        intents_llm.load_soon()  # the command model (≈1 s)
        from . import ocr  # noqa: PLC0415

        ocr.ready()  # text recognition warms up in the background
        self.bar.orderOut_(None)  # the orb speaks during a voice session
        self.hands.pinned = True  # once Dexter loads in this session it stays until the session ends
        now = time.monotonic()
        self.session = {"start": now, "last_voice": now, "utt": None, "loud": 0.0, "arrows_done": 0,
                        "partial_at": 0.0, "partial": ""}
        orb.set("listen", "Слушаю")
        orb.say("Говорите — я слушаю")
        log.info("voice session: on (device %s)", self.recorder.device_name())
        self.tick_session()

    @objc.python_method
    def stop_session(self, why):
        if self.session is None:
            return
        self.session = None
        self.hands.pinned = False
        for model in (getattr(self.hands, "ask", None), getattr(self.hands, "ask_fast", None)):
            if getattr(model, "keep", None) is not None:
                model.keep(False)
        if self.recorder.recording:
            self.recorder.stop()
        if self.orb is not None:
            self.orb.set("idle", why or "Space Dive")
            AppHelper.callLater(2.5, self.hide_orb_if_idle)
        log.info("voice session: off (%s)", why or "-")

    @objc.python_method
    def hide_orb_if_idle(self):
        if self.session is None and not self.busy() and self.orb is not None:
            self.orb.hide()

    @objc.python_method
    def tick_session(self):
        s = self.session
        if s is None:
            return
        now = time.monotonic()
        level = self.recorder.level
        self.orb.tick(level if not self.busy() else None)
        if self.busy() and self.orb.view.state != "work":
            self.orb.set("work", "Работаю")
        elif not self.busy() and self.orb.view.state == "work":
            self.orb.set("listen", "Слушаю")
        with self.recorder.lock:
            n = len(self.recorder.chunks)
        speaker = getattr(self, "speaker", None)
        if speaker is not None and speaker.speaking():
            s["utt"] = None  # our own voice is not a command
            level = 0.0
            s["muted_until"] = now + 0.3
        elif now < s.get("muted_until", 0.0):
            level = 0.0
        if level > VOICE_ON:
            s["last_voice"] = now
            s["loud"] = now
            if s["utt"] is None:
                s["utt"] = max(0, n - 6)  # a little before the first loud block
                from . import ax as _ax  # noqa: PLC0415

                threading.Thread(target=_ax.prefetch, daemon=True, name="ax-prefetch").start()  # ready by the end
                s["arrows_done"] = 0
                s["partial_fast"] = False
                s["partial"] = ""
        if s["utt"] is not None:
            if now - s["partial_at"] > 0.35:
                s["partial_at"] = now
                self.session_partial(s["utt"])
            quiet_needed = END_OF_PHRASE_S if s.get("partial_fast") else END_OF_REQUEST_S
            if now - s["loud"] > quiet_needed:
                start, s["utt"] = s["utt"], None
                self.session_phrase(start)
        elif now - s["last_voice"] > SESSION_IDLE_S and not self.busy():
            self.stop_session("Тишина 60 с — сессия закончена")
            return
        AppHelper.callLater(0.05, self.tick_session)

    @objc.python_method
    def utterance(self, start):
        import numpy as np  # noqa: PLC0415

        with self.recorder.lock:
            chunks = list(self.recorder.chunks[start:])
        return np.concatenate(chunks) if chunks else None

    @objc.python_method
    def session_partial(self, start):
        """The words so far, and arrows acted on while the person still speaks."""
        from .intents import arrows  # noqa: PLC0415

        audio = self.utterance(start)
        if audio is None or getattr(self, "partial_busy", False):
            return
        self.partial_busy = True

        def work():
            try:
                words = self.hands.voice.text(audio)
            except Exception:  # noqa: BLE001
                log.exception("partial transcript")
                return
            finally:
                self.partial_busy = False
            AppHelper.callAfter(self.show_partial, words)
            said = arrows(words)
            s = self.session
            if s is not None and len(said) > s["arrows_done"] and not self.busy():
                new = said[s["arrows_done"]:]
                s["arrows_done"] = len(said)
                AppHelper.callAfter(self.run_fast, " ".join(new), [{"tool": "key", "keys": [k]} for k in new],
                                    " ".join({"left": "←", "right": "→", "up": "↑", "down": "↓"}[k] for k in new), time.monotonic())

        threading.Thread(target=work, daemon=True, name="voice-partial").start()

    @objc.python_method
    def show_partial(self, words):
        if words and self.session is not None:
            from .intents import match  # noqa: PLC0415

            self.session["partial_fast"] = match(words) is not None
            replace = bool(self.session.get("partial"))
            previous = self.session.get("partial")
            self.session["partial"] = words
            self.orb.say(f"«{words}»", accent=True, replace_last=replace)
            self.maybe_start_early(words, previous)

    @objc.python_method
    def maybe_start_early(self, words, previous):
        """OpenSkydive: start before the person finishes speaking. A partial transcript that held still for
        one tick, reads as an instruction and isn't a fast-path phrase starts the task; the planner does only
        what is already certain, and the whole phrase reaches the task when it ends (task.tell)."""
        from . import planner as _planner  # noqa: PLC0415
        from .intents import match, strip_wake  # noqa: PLC0415

        if not _planner.EARLY or self.session is None or self.busy() or self.session.get("early") is not None:
            return
        if self.pending_confirm or getattr(self, "awaiting_answer", False) or "unsure_phrase" in self.__dict__:
            return
        rest, woke = strip_wake(words)
        if REQUIRE_WAKE and not woke:
            return
        core = strip_lead_filler(rest)
        if words != previous or len(core.split()) < 4 or is_junk(rest) or is_filler(rest):
            return
        if match(words) is not None or classify(core) != "instruction":
            return
        self.session["early"] = words
        self.early_start = True
        log.info("voice: early start on the partial %r", words)
        self.orb.set("work", "Начинаю")
        self.field.setStringValue_(core)
        self.go_(None)

    @objc.python_method
    def session_phrase(self, start):
        audio = self.utterance(start)
        heard_end = time.monotonic() - END_OF_PHRASE_S
        if audio is None:
            return
        arrows_done = self.session["arrows_done"] if self.session else 0

        def work():
            try:
                words = self.hands.voice.text(audio)
            except Exception:  # noqa: BLE001
                log.exception("voice failed")
                return
            AppHelper.callAfter(self.session_command, words, heard_end, arrows_done)

        threading.Thread(target=work, daemon=True, name="voice").start()

    @objc.python_method
    def session_command(self, words, heard_end, arrows_done):
        from .intents import arrows, match, strip_wake  # noqa: PLC0415

        if self.session is None or not words.strip():
            return
        self.session["partial"] = ""
        self.orb.say(f"«{words}»", accent=True, replace_last=True)
        log.info("voice phrase: %r", words)
        self.orb.set("work", "Понял")  # acknowledged at once; the work follows
        rest, woke = strip_wake(words)
        if REQUIRE_WAKE and not woke:
            self.orb.say("не мне — пропускаю")
            return
        unsure = self.__dict__.pop("unsure_phrase", None)
        if unsure is not None and yes_no(rest) is not None:  # the answer to «Это мне?»
            if yes_no(rest):
                log.info("voice: «Это мне?» — yes: %r", unsure)
                words, rest = unsure, strip_wake(unsure)[0]
            else:
                self.orb.say("Хорошо, не трогаю")
                return
        if self.pending_confirm:  # a question is open: «да» / «нет» answers it
            answer = yes_no(rest)
            if answer is None:  # not a clear answer: the question stays open (never a guessed yes)
                self.orb.say("Скажите просто «да» или «нет»")
                return
            if answer is not None:
                self.answer(answer)
                self.orb.say("Отправляю" if answer else "Не отправляю")
                return
        if is_junk(rest):  # «Że to име wrzu»: the recognizer heard another language or noise
            log.info("voice: junk transcript %r ignored", words)
            return
        if is_filler(rest) or not strip_lead_filler(rest):  # «мм», «Yeah.», «Ага, супер»: not a command, never steers
            log.info("voice: filler %r ignored", words)
            return
        stripped = strip_lead_filler(words)
        if stripped != words:
            log.info("voice: leading filler dropped: %r -> %r", words, stripped)
            words = stripped
            rest, _ = strip_wake(words)
        # «Ладно, хватит играть. Давай лучше откроем холст.»: the stop and the new request in one go.
        from .intents import split_stop  # noqa: PLC0415

        stopped, after = split_stop(words)
        if stopped:
            log.info("voice: stop + new request in one phrase")
            if self.busy():
                self.request_stop("voice: stop")
            words = after
            rest, _ = strip_wake(words)
        from . import intents_llm  # noqa: PLC0415

        intent = intents_llm.fast_intent(words, app_names())  # the regex, then the local model (~60 ms)
        if intent is not None and intent.kind in ("yes", "no"):
            return  # a yes/no with no question open: nothing to do
        if intent is not None and intent.kind == "app" and "name" in intent.steps[0]:
            from .intents import resolve_app  # noqa: PLC0415

            real = resolve_app(intent.steps[0]["name"], app_names())
            if real is None:
                intent = None  # «открой <что-то>» that isn't an app: the planner
            else:
                intent.steps = [{"tool": "app", "name": real}]
                intent.say = f"Открываю {real}"
        if intent is not None and intent.kind == "tab":
            from .planner import front_browser  # noqa: PLC0415

            if not front_browser():
                intent = None  # ⌘T or ⌘R means something else outside a browser: the planner
        if re.fullmatch(r"(забудь|forget)( это| that| последнее)?\.?", rest.strip(" .!")) and getattr(self.hands, "skills", None):
            self.orb.say("Забыл" if self.hands.skills.forget() else "Нечего забывать")
            return
        if intent is not None and intent.kind == "tempo":
            from . import planner as _planner  # noqa: PLC0415

            _planner.TEMPO["rate"] = max(2.0, min(25.0, _planner.TEMPO["rate"] * intent.steps[0]["factor"]))
            self.orb.say(f"{intent.say}: {int(_planner.TEMPO['rate'])} ходов/с")
            log.info("voice: tempo -> %.1f/s", _planner.TEMPO["rate"])
            return
        if intent is not None and intent.kind == "back":
            back = self.back_steps()
            if back is None:
                intent = None  # nowhere recorded: the planner, with the session history, decides
            else:
                intent.steps, intent.say = back
        if intent is not None and intent.kind == "stop":
            if self.busy():  # «стоп» during a task stops the task; otherwise it ends the session
                self.request_stop("voice: стоп")
                self.orb.set("listen", "Остановлено")
            else:
                self.stop_session("Стоп")
            return
        if arrows(words) and arrows_done >= len(arrows(words)):
            return  # already done while the person spoke
        kind = "instruction" if intent is not None or getattr(self, "awaiting_answer", False) else classify(rest)
        self.awaiting_answer = False
        if kind != "instruction":
            notes = self.__dict__.setdefault("session_notes", [])
            notes.append(f"({kind}) {words[:160]}")
            del notes[:-8]
            if kind == "unsure" and not self.busy():
                self.unsure_phrase = words
                self.orb.say("Это мне?")
                log.info("voice: unsure whether %r is for me: asked", words)
                return
            if not self.busy():
                log.info("voice: %s, not an instruction: %r", kind, words)
                return
        if self.busy() and self.session is not None and self.session.get("early") is not None and kind != "instruction":
            task = getattr(self, "task", None)
            self.session.pop("early", None)
            if task is not None and getattr(task, "speaking", False):
                self.request_stop(f"the phrase it started on was not an instruction: {words}")
                log.info("voice: early start dropped: %r", words)
                return
        if self.busy():
            if intent is None and kind != "instruction":
                # Praise, complaints, comments («Ага, супер, отлично», «Прекрасно…»): the task goes on;
                # the words reach the planner as a remark at its next round.
                self.__dict__.setdefault("remarks", []).append(words[:200])
                log.info("voice: %r while busy: a remark, the task goes on", words)
                return
            task = getattr(self, "task", None)
            early = self.session.pop("early", None) if self.session is not None else None
            if early is not None and task is not None and getattr(task, "speaking", False) and kind != "instruction":
                # The task started on the start of this phrase, and the whole phrase isn't for me after all.
                self.request_stop(f"the phrase it started on was not an instruction: {words}")
                log.info("voice: early start dropped: %r", words)
                return
            if intent is None and task is not None and hasattr(task, "tell") and not getattr(task, "plan_once", False) \
                    and (kind == "instruction" or early is not None) and _planner_steer():
                # OpenSkydive: the words reach the running task, which edits its queued steps by id; no stop.
                task.tell(words, final=True)
                log.info("voice: %r goes to the running task", words)
                return
            if intent is None and task is not None and getattr(task, "plan_once", False):
                # Plan once: the instruction joins the running plan (replanned from here), no restart.
                self.__dict__.setdefault("remarks", []).append(f"NEW INSTRUCTION: {words[:200]}")
                task.replan_now = True
                log.info("voice: %r merges into the running plan", words)
                return
            # A new command steers: the running task stops, the new one starts (same conversation)
            # once the old one has let go (it ends within ~0.5 s; before, the new one was dropped).
            self.after_typing(lambda: (self.request_stop(f"new command: {words}"),
                                       self.when_free(lambda: self.session_command_now(words, intent, heard_end))))
            return
        self.session_command_now(words, intent, heard_end)

    @objc.python_method
    def after_typing(self, fn, tries=200):
        """A type step in flight finishes first (up to ~20 s), so a new command never leaves half a text."""
        task = getattr(self, "task", None)
        if task is not None and getattr(task, "typing", False) and tries > 0:
            if tries == 200:
                log.info("voice: the new command waits for the typing to finish")
            AppHelper.callLater(0.1, self.after_typing, fn, tries - 1)
            return
        fn()

    @objc.python_method
    def when_free(self, fn, tries=40):
        if not self.busy():
            fn()
        elif tries > 0:
            AppHelper.callLater(0.05, self.when_free, fn, tries - 1)
        else:
            log.warning("the previous task didn't end in 2 s: the new command waits for the watchdog")
            AppHelper.callLater(0.5, self.when_free, fn, 20)

    @objc.python_method
    def session_command_now(self, words, intent, heard_end):
        if self.session is not None:
            self.session.pop("early", None)
        if intent is not None:
            self.run_fast(words, intent.steps, intent.say, heard_end)
        else:
            self.orb.set("work", "Думаю")
            self.field.setStringValue_(words)
            self.go_(None)
            log.info("planner path: %.2f s from the end of the phrase to the task start", time.monotonic() - heard_end)

    @objc.python_method
    # ------------------------------------------------------------- where the session has been

    @objc.python_method
    def place_now(self):
        from AppKit import NSWorkspace  # noqa: PLC0415

        from . import mac  # noqa: PLC0415

        front = NSWorkspace.sharedWorkspace().frontmostApplication()
        app = str(front.localizedName()) if front is not None else ""
        try:
            space = mac.active_space()
        except Exception:  # noqa: BLE001
            space = None
        return {"app": app, "space": space}

    @objc.python_method
    def remember_move(self, before, steps):
        """After a task: if it took us to another Space or app, «вернись» can bring us back."""
        after = self.place_now()
        places = self.__dict__.setdefault("places", [])
        space_keys = [st["keys"][1] for st in steps or [] if st.get("tool") == "key"
                      and [k.lower() for k in st.get("keys", [])][:1] == ["ctrl"] and len(st["keys"]) == 2
                      and st["keys"][1] in ("left", "right")]
        if before.get("space") != after.get("space") and before.get("space") is not None:
            back = {"left": "right", "right": "left"}.get(space_keys[-1]) if space_keys else None
            places.append({"kind": "space", "dir": back, "space": before["space"]})
        elif before.get("app") and before["app"] != after.get("app") and before["app"] != self.hands.name:
            places.append({"kind": "app", "app": before["app"]})
        del places[:-20]

    @objc.python_method
    def places_text(self) -> str:
        out = []
        for p in getattr(self, "places", [])[-6:]:
            if p["kind"] == "space":
                way = {"left": "⌃←", "right": "⌃→"}.get(p.get("dir"), "?")
                out.append(f"was on another desktop (Space {p.get('space')}; back = {way})")
            else:
                out.append(f"was in {p['app']}")
        return "; ".join(out)

    @objc.python_method
    def back_steps(self):
        places = getattr(self, "places", [])
        while places:
            p = places.pop()
            if p["kind"] == "space" and p.get("dir"):
                return [{"tool": "key", "keys": ["ctrl", p["dir"]]}], "Рабочий стол " + ("←" if p["dir"] == "left" else "→")
            if p["kind"] == "app":
                return [{"tool": "app", "name": p["app"]}], f"Обратно в {p['app']}"
        return None

    @objc.python_method
    def run_fast(self, words, steps, say, heard_end):
        """Steps straight away, through a task with a ready plan (same guards, stop and checks)."""
        if self.busy():
            return
        log.info("fast path: %r -> %s", words, steps)
        self.orb.set("work", say or "Делаю")
        self.orb.say(say)
        self.fast_heard_end = heard_end
        self.fast_plan = list(steps)
        self.field.setStringValue_(words)
        self.go_(None, plan=list(steps))

    def go_(self, _sender, plan=None):
        from .safety import BRAKE  # noqa: PLC0415

        goal = str(self.field.stringValue()).strip()
        if not goal or self.busy():
            return
        from . import ocr  # noqa: PLC0415

        ocr.ready()
        self.stop_event = threading.Event()
        self.started_at = time.monotonic()
        BRAKE.release()
        self.hand_focus_back()
        log.info("task requested: %s", goal)
        if self.session is None:
            # A typed task: the bar goes, the orb shows the work (one UI, as in a voice session).
            self.typed = True
            self.bar.orderOut_(None)
            orb = self.ensure_orb()
            orb.show()
            orb.set("work", "Думаю")
            orb.say(f"«{goal[:90]}»", accent=True)
        self.worker = threading.Thread(target=self.run, args=(goal, plan), daemon=True, name="task")
        self.worker.start()

    @objc.python_method
    def follow_up(self, goal, why):
        if not goal or self.busy() or (self.stop_event is not None and self.stop_event.is_set()):
            return
        log.info("plan once: not done after all (%s): continuing", why)
        self.field.setStringValue_(f"{goal} — проверка показала, что не доделано ({why[:160]}). Доделай с текущего места.")
        self.go_(None)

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
        """Status for the person: in the orb's pills during a voice session (the bar stays away),
        in the bar otherwise."""
        if self.orbing() and getattr(self, "orb", None) is not None:
            if text and not text.startswith("●"):
                self.orb.say(text)
            return
        self.status.setStringValue_(text)
        self.bar.orderFrontRegardless()

    def spaceChanged_(self, _note):
        """macOS moved to another Space: the orb and the overlay come along at once."""
        if self.orbing() and getattr(self, "orb", None) is not None:
            self.orb.show()
        if getattr(self, "worker", None) is not None and self.busy():
            self.overlay.orderFrontRegardless()
        if self.bar.isVisible():
            self.bar.orderFrontRegardless()

    # the task (background thread)
    @objc.python_method
    def run(self, goal, plan=None):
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
            index = mac.work_display()  # where the front window is, not where the pointer rests
            log.info("displays: %s; capturing %d", [(d["index"], d["name"], int(d["width"]), int(d["height"]),
                     d["scale"], "main" if d["main"] else "") for d in mac.displays()], index)
            source = mac.DisplaySource(index, exclude_pid=os.getpid())
            # Dexter isn't loaded here: only a pointer step needs it (keys, apps, Spaces don't).
            engine = self.hands.engine
            if engine is not None:
                engine.warm(source)
            from .ax import MacWorld  # noqa: PLC0415
            from .planner import routed  # noqa: PLC0415

            skills = getattr(self.hands, "skills", None)
            if plan is not None:
                ask = fixed_plan(plan, self)
            else:
                front = ""
                try:
                    from AppKit import NSWorkspace  # noqa: PLC0415

                    front = str(NSWorkspace.sharedWorkspace().frontmostApplication().localizedName() or "")
                except Exception:  # noqa: BLE001
                    pass
                replay = skills.find(goal, front) if skills is not None else None
                ask = routed(goal, getattr(self.hands, "ask_fast", None), self.hands.ask, replay)
            self.task_display = index
            actuator = HidActuator(source.origin)
            actuator.on_press = lambda gx, gy: AppHelper.callAfter(self.fx_press, gx, gy)
            AppHelper.callAfter(self.fx_ready, index)
            task = Task(goal, engine, source, actuator, ask,
                        confirm=self.confirm, news=self.news, engine_loader=self.hands.ensure_engine,
                        world=MacWorld(), skills=skills if plan is None else None)
            task.stop = stop  # one stop for the whole run
            task.speaking = bool(self.__dict__.pop("early_start", False))
            task.verify_ask = getattr(self.hands, "ask_fast", None)  # plan once: the final check off the main session
            task.displays, task.display_index = mac.displays(), index
            self.task = task
            before = self.place_now()
            self.remarks = []
            task.remarks = self.remarks  # what the person says meanwhile reaches the planner
            task.places_text = self.places_text()
            task.session_notes = list(getattr(self, "session_notes", []))
            result = task.run()
            self.last_outcome = result["outcome"]
            self.awaiting_answer = str(result.get("say") or "").rstrip().endswith("?")
            try:
                done_steps = [st for r in task.rounds for st in getattr(r, "steps", [])] or list(plan or [])
                self.remember_move(before, done_steps)
            except Exception:  # noqa: BLE001
                log.exception("place history")
            if not stop.is_set():
                steps = sum(len(r.steps) for r in task.rounds)
                if result["outcome"] == "done":
                    text = f"Готово · {steps} шаг. · {result['seconds']:.0f} с" + (f" — {result['say']}" if result.get("say") else "")
                else:
                    text = result.get("say") or {"stopped": "Остановлено"}.get(result["outcome"], result["outcome"])
                AppHelper.callAfter(self.say, text)
                if self.session is not None and result.get("say"):
                    AppHelper.callAfter(self.speak, result["say"])
        except Exception as error:  # noqa: BLE001
            log.exception("task failed")
            AppHelper.callAfter(self.say, f"Не вышло: {error}")
        finally:
            self.task = None
            log.info("task thread ended")
            AppHelper.callAfter(self.ended)

    @objc.python_method
    def started(self):
        self.set_state("working", "Готовлюсь…")
        if self.orbing():
            self.bar.orderOut_(None)

    # ---------------------------------------------------------------- the agent overlay (fx.py)

    @objc.python_method
    def fx_ready(self, index):
        """The overlay on the task's display: edge glow while acting, the cursor, clicks, notes."""
        from AppKit import NSScreen as _S  # noqa: PLC0415

        from . import mac  # noqa: PLC0415
        from .fx import Fx  # noqa: PLC0415

        try:
            did = next((d["id"] for d in mac.displays() if d["index"] == index), None)
            screen = next((sc for sc in _S.screens()
                           if int(sc.deviceDescription().get("NSScreenNumber", -1)) == did), _S.mainScreen())
        except Exception:  # noqa: BLE001
            screen = _S.mainScreen()
        if getattr(self, "fx", None) is None or getattr(self, "fx_screen", None) != screen.frame():
            if getattr(self, "fx", None) is not None:
                self.fx.hide()
            self.fx = Fx(screen.frame(), main_height=_S.screens()[0].frame().size.height)
            self.fx_screen = screen.frame()
        if self.orb is not None:
            o = self.orb.view.frame() if hasattr(self.orb, "view") else None
            del o
        self.fx.show()
        self.fx.edge(True)
        if self.orb is not None and hasattr(self.orb, "acting"):
            self.orb.acting(True)
        self.fx_last = None

    @objc.python_method
    def fx_press(self, gx, gy):
        if getattr(self, "fx", None) is not None:
            self.fx.press(gx, gy)
        if self.orb is not None and hasattr(self.orb, "click_sync"):
            self.orb.click_sync()

    @objc.python_method
    def ended(self):
        if getattr(self, "state", "") == "working":
            self.set_state("done" if self.last_outcome == "done" else "idle", self.status.stringValue())
        if getattr(self, "fx", None) is not None:
            self.fx.edge(False)
            self.fx.cursor_hide()
        if self.orb is not None and hasattr(self.orb, "acting"):
            self.orb.acting(False)
            if self.orbing():
                if self.last_outcome == "done" and hasattr(self.orb, "done"):
                    self.orb.done("Готово")
                elif self.last_outcome in ("not_done", "rounds", "unavailable") and hasattr(self.orb, "error"):
                    self.orb.error("Не вышло")
                elif hasattr(self.orb, "stopped"):
                    self.orb.stopped("Остановлено" if self.last_outcome == "stopped" else "Не сделано")
        if getattr(self, "typed", False) and self.session is None:
            self.typed = False
            orb = self.orb
            AppHelper.callLater(4.0, lambda: orb.hide() if orb is not None and not self.orbing() and not self.busy() else None)

    @objc.python_method
    def news(self, event):
        kind = event["kind"]
        if kind == "annotate":
            AppHelper.callAfter(self.annotate, event)
            return
        if kind == "pointer" and "gx" in event:
            AppHelper.callAfter(self.mark_point, event["gx"], event["gy"])
            return
        if kind == "verify" and not event.get("ok"):
            # Plan once: the background check found the task not done: it continues from here.
            AppHelper.callAfter(self.follow_up, event.get("goal", ""), event.get("say", ""))
            return
        if kind == "plan":
            AppHelper.callAfter(self.say, event.get("say") or "Думаю…")
        elif kind == "step" and event["step"].get("instruction"):
            AppHelper.callAfter(self.mark, None, event["step"]["instruction"])
            AppHelper.callAfter(self.say, "● " + str(event["step"]["instruction"])[:90])

    @objc.python_method
    def annotate(self, event):
        """Text written on the screen by the planner (colour, size), until cleared."""
        if getattr(self, "fx", None) is not None:
            self.fx.show()
            if event.get("clear"):
                self.fx.clear_text()
            else:
                self.fx.text(event["gx"], event["gy"], event["text"], event["color"], event["size"])
            return
        if event.get("clear"):
            self.view.notes = []
        else:
            f = self.overlay.frame()
            main_h = NSScreen.screens()[0].frame().size.height
            top = main_h - (f.origin.y + f.size.height)
            self.view.notes = [*getattr(self.view, "notes", []), (event["gx"] - f.origin.x, event["gy"] - top,
                                                                   event["text"], event["color"], event["size"])]
        self.view.active = True
        self.overlay.orderFrontRegardless()
        self.view.setNeedsDisplay_(True)

    @objc.python_method
    def mark_point(self, gx, gy):
        """The agent's cursor travels there (fx); throttled to real moves."""
        if getattr(self, "fx", None) is not None:
            last = getattr(self, "fx_last", None)
            if last is None or abs(last[0] - gx) + abs(last[1] - gy) > 24:
                self.fx_last = (gx, gy)
                self.fx.cursor_to(gx, gy)
            return
        f = self.overlay.frame()
        main_h = NSScreen.screens()[0].frame().size.height
        top = main_h - (f.origin.y + f.size.height)
        self.view.point = (gx - f.origin.x, gy - top)
        self.view.setNeedsDisplay_(True)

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
        # Waits for Да/Нет (buttons or voice), and ends at once on a stop: a stop never hangs here.
        stop = getattr(self, "stop_event", None)
        t0 = time.monotonic()
        while not done.is_set() and time.monotonic() - t0 < 120:
            if stop is not None and stop.is_set():
                break
            done.wait(0.1)
        log.info("confirm %r -> %s", question, "yes" if box["ok"] else "no")
        self.pending_confirm = None
        AppHelper.callAfter(self.hide_confirm)
        return box["ok"]

    @objc.python_method
    def ask_confirm(self, question):
        if self.orbing() and self.orb is not None:
            if hasattr(self.orb, "confirm"):
                self.orb.confirm("Нужны вы")
            else:
                self.orb.set("idle", "Нужны вы")
            how = "Скажите «да» или «нет»" if self.session is not None else "Значок — да, «Стоп» — нет"
            self.orb.say(f"{question} {how}")
            return
        self.set_state("confirm", f"Проверьте: {question}")
        self.bar.orderFrontRegardless()

    @objc.python_method
    def hide_confirm(self):
        if self.orbing() and self.orb is not None:
            self.orb.set("work", "Продолжаю")
            return
        self.set_state("working", "Продолжаю…")


YES = {"да", "ага", "отправь", "отправляй", "давай", "конечно", "ок", "окей", "yes", "yeah", "ok", "send", "sure", "подтверждаю"}
NO = {"нет", "не", "не надо", "не отправляй", "отмена", "отмени", "no", "nope", "cancel", "don't"}
FILLER_WORDS = {"мм", "ммм", "м", "а", "ам", "эм", "э", "ну", "угу", "ага", "так", "um", "uh", "mm", "hmm", "i", "guess",
                "okay", "ok", "ой", "блин", "вот"}


YES_WORDS = {"да", "ага", "угу", "отправь", "отправляй", "давай", "конечно", "ок", "окей", "подтверждаю", "можно",
             "yes", "yeah", "yep", "ok", "okay", "send", "sure"}
NEGATIONS = re.compile(r"\b(не|нет|ни|нельзя|стой|стоп|отмен\w*|подожди|погоди|хватит|no|not|nope|don'?t|never|"
                       r"cancel|stop|wait)\b|n't\b", re.I)


def yes_no(text: str):
    """The answer to an open confirmation. A yes is short and standalone («да», «да, отправь»,
    «отправляй»); anything with a negation is a no; anything else is not an answer (None)."""
    t = " ".join(w.strip(" .!?,;:…—-«»\"") for w in text.lower().split()).strip()
    words = [w for w in t.split() if w]
    if not words:
        return None
    if NEGATIONS.search(t):
        return False
    if len(words) <= 3 and all(w in YES_WORDS for w in words):
        return True
    return None


LEAD_FILLER = FILLER_WORDS | {"супер", "отлично", "класс", "хорошо", "ладно", "окей", "ок", "yeah", "yep", "yes", "да",
                              "ага", "угу", "mm", "mmm", "um", "uh", "hmm", "oh", "ah", "well", "so", "okay", "ok",
                              "great", "cool", "nice", "смотри", "слушай"}


COMMAND = re.compile(
    r"\b(открой|открыть|закрой|закрыть|создай|создать|напиши|написать|перейди|перейти|найди|найти|сделай|сделать|"
    r"вернись|вернуться|нажми|нажать|включи|выключи|покажи|удали|добавь|запусти|переключи\w*|полистай|прокрути|"
    r"загугли|вставь|выдели|скопируй|отправь|поставь|убери|измени|поменяй|выбери|перемести|сохрани|набери|введи|"
    r"запиши|отформатируй|увеличь|уменьши|давай|можешь|можете|редактируй|отредактируй|подредактируй|исправь|"
    r"продолжи|кликни|кликнуть|тыкни|нажмите|замени|заменить|сделай|выдели|выделить|переставь|перенеси|"
    r"надо|нужно|"
    r"open|close|create|write|go|find|make|click|press|type|"
    r"search|show|delete|add|switch|scroll|select|copy|paste|send|save|move)\b", re.I)


MUSING = re.compile(r"давай(те)? (подумаем|посмотрим|разбер[её]мся|прикинем)|подумать|я думаю|наверное|может быть|"
                    r"не знаю|кажется|интересно|посмотрим|хм+\b|мне (это )?(пока )?(.{0,20}\s)?не (нужно|надо|используем)|"
                    r"это провал|провал\b|пока не нужно", re.I)
BLAME = re.compile(r"\b(зачем|почему|нафига|какого)\b.{0,12}\b(ты|вы)\b|\bты (что|чего)\b", re.I)
SOFT_STARTS = re.compile(r"\bдавай(те)? (так|подумаем|посмотрим|разберемся|разберёмся)\b", re.I)


IMPERATIVE = re.compile(r"\b[а-яё]{2,}(?:ай|яй|уй|ой|и|ь|ите|йте|ьте)\b", re.I)
NOT_VERBS = {"какой", "такой", "другой", "большой", "этой", "той", "моей", "твоей", "своей", "одной", "мои", "твои",
             "свои", "они", "или", "если", "ни", "ли", "и", "мне", "тебе", "себе", "вообще", "очень", "блин", "кстати",
             "строки", "буквы", "слова", "стихи", "вкладки", "окна", "папки", "заметки", "ссылки", "кнопки", "чуть",
             "почти", "опять", "здесь", "нормально", "ты", "мы", "вы", "чувак", "пожалуйста", "смотри", "слушай", "знаешь"}
COMMENT_WORDS = re.compile(r"\b(супер|отлично|прекрасно|класс|круто|хорошо|ладно|окей|ок|спасибо|молодец|блин|провал|"
                           r"ужас|кошмар|ага|угу|да|нет|ну|mm+|um+|yeah|ничего не понимает|тупит)\b", re.I)


def looks_imperative(sentence: str) -> bool:
    if COMMAND.search(sentence):
        return True
    if sentence.rstrip().endswith("?") and re.search(r"\b(ты|вы|тебя|вас)\b", sentence, re.I):
        return True  # a question to it («ты меня слышишь?»)
    return any(w.lower() not in NOT_VERBS for w in IMPERATIVE.findall(sentence))


FOREIGN_LETTERS = re.compile(r"[ąćęłńśźżŁŚŻŹąěščřžýůäöüßñçãõåøæ]", re.I)


def is_junk(text: str) -> bool:
    """A transcript in no language the person speaks to us in: letters of other alphabets, or Cyrillic
    and Latin words mixed in a short phrase with no command in it."""
    t = text.strip()
    if not t:
        return False
    if FOREIGN_LETTERS.search(t):
        return True
    words = re.findall(r"\w+", t)
    cyr = [w for w in words if re.search(r"[а-яё]", w, re.I)]
    lat = [w for w in words if re.fullmatch(r"[a-z]+", w, re.I)]
    return bool(cyr and lat) and len(words) <= 5 and not COMMAND.search(t) and len(lat) >= len(cyr)


def classify(text: str) -> str:
    """instruction | comment | musing | unsure: only instructions become actions. Leans to instruction:
    a phrase is set aside only on positive evidence (thinking aloud, or praise/complaint with no verb)."""
    t = strip_lead_filler(text)
    if not t:
        return "comment"
    sentences = [x.strip() for x in re.split(r"(?<=[.!?…])\s+", t) if x.strip()]
    has_cmd = blamed = False
    for sent in sentences:
        core = re.sub(r"\bне (нужно|надо)\b", "", SOFT_STARTS.sub("", sent), flags=re.I)
        if not looks_imperative(core):
            continue
        has_cmd = True
        if BLAME.search(sent) or MUSING.search(sent):
            blamed = True
            continue
        return "instruction"
    if has_cmd:
        return "unsure"
    if MUSING.search(t):
        return "musing"
    words = re.findall(r"\w+", t)
    if COMMENT_WORDS.search(t) or len(words) <= 2:
        return "comment"
    return "instruction"  # e.g. a clarification («Чат называется Меридиан Ма»): the task needs it


def is_command(text: str) -> bool:
    """A clear request (an imperative or «можешь …»), not praise or a comment."""
    return bool(COMMAND.search(strip_lead_filler(text)))


def strip_lead_filler(text: str) -> str:
    """«Ага, супер, открой почту» → «открой почту»; «Yeah.» → ""."""
    words = text.split()
    while words and words[0].lower().strip(".,!?…") in LEAD_FILLER:
        words.pop(0)
    return " ".join(words).lstrip(" ,.!?…—-")


def is_filler(text: str) -> bool:
    words = [w.strip(".,!?") for w in text.lower().split()]
    words = [w for w in words if w]
    return not words or all(w in FILLER_WORDS for w in words)


def app_names() -> list[str]:
    """Running apps and installed ones (their shown names)."""
    from pathlib import Path  # noqa: PLC0415

    from AppKit import NSWorkspace  # noqa: PLC0415

    names = {str(a.localizedName()) for a in NSWorkspace.sharedWorkspace().runningApplications()
             if a.localizedName() and a.activationPolicy() == 0}
    for folder in ("/Applications", "/System/Applications", "/System/Applications/Utilities", str(Path.home() / "Applications")):
        names.update(p.stem for p in Path(folder).glob("*.app"))
    return sorted(names)


def app_exists(name: str) -> bool:
    from .intents import resolve_app  # noqa: PLC0415

    return resolve_app(name, app_names()) is not None


def fixed_plan(steps, controller):
    """A planner that has already decided: these steps, then done (the fast path)."""
    import json  # noqa: PLC0415

    state = {"given": False}

    def ask(_prompt, _image):
        if state["given"]:
            return json.dumps({"steps": [], "say": "", "done": True})
        state["given"] = True
        t = getattr(controller, "fast_heard_end", None)
        if t:
            log.info("fast path: %.2f s from the end of the phrase to the first step", time.monotonic() - t)
        return json.dumps({"steps": steps, "say": "", "done": False})

    ask.fixed = True  # no planner behind it: a failed step ends the task as "not done"
    return ask


class BarHook:
    """What the socket thread may call into the UI: every AppKit call hops to the main thread."""

    def __init__(self, controller):
        self.controller = controller

    def show_bar(self):
        AppHelper.callAfter(self.controller.show_bar)

    def listen(self):
        AppHelper.callAfter(self.controller.listen_and_run)

    def session(self):
        AppHelper.callAfter(self.controller.start_session)

    def task(self, goal):
        def run():
            self.controller.field.setStringValue_(goal)
            self.controller.go_(None)

        AppHelper.callAfter(run)

    def confirm_open(self) -> bool:
        return bool(self.controller.pending_confirm)

    def decline(self) -> bool:
        if not self.controller.pending_confirm:
            return False
        self.controller.answer(False)
        return True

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
    _note_colors()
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
