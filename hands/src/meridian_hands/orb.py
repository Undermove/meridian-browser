"""The orb (Orb v3 in the mockup): a small Meridian mark top-centre, a status pill and reply pills
under it. Idle: the violet arc and dot. Listening: bars that follow the voice, a soft pulse.
Working: the arc turns. Done: green for a moment. Click: listen / stop; ⌥-click: the typing bar."""

from __future__ import annotations

import math
import time

import objc
import Quartz  # noqa: F401 - CGColor as a real type
from AppKit import (
    NSBackingStoreBuffered,
    NSBezierPath,
    NSColor,
    NSEventModifierFlagOption,
    NSFont,
    NSMakeRect,
    NSPanel,
    NSScreen,
    NSStatusWindowLevel,
    NSTextField,
    NSView,
    NSWindowCollectionBehaviorCanJoinAllSpaces,
    NSWindowStyleMaskBorderless,
    NSWindowStyleMaskNonactivatingPanel,
)

# On every Space, not part of Spaces' animation, beside full-screen apps, out of ⌘` cycling.
EVERYWHERE = (1 << 0) | (1 << 4) | (1 << 8) | (1 << 6)  # canJoinAllSpaces|stationary|fullScreenAuxiliary|ignoresCycle
VIOLET = (0.545, 0.424, 1.0)
GREEN = (0.19, 0.62, 0.35)
W, H = 420, 190
ORB = 44


def rgba(c, a=1.0):
    return NSColor.colorWithSRGBRed_green_blue_alpha_(*c, a)


class OrbView(NSView):
    def initWithFrame_(self, frame):
        self = objc.super(OrbView, self).initWithFrame_(frame)
        self.state = "idle"
        self.level = 0.0
        self.levels = [0.0] * 5
        self.angle = 0.0
        self.on_click = None
        return self

    def isFlipped(self):
        return True

    def acceptsFirstMouse_(self, _event):
        return True

    def mouseDown_(self, event):
        if self.on_click:
            self.on_click(bool(event.modifierFlags() & NSEventModifierFlagOption))

    @objc.python_method
    def tick(self, level=None):
        if level is not None:
            self.level = level
            self.levels = self.levels[1:] + [level]
        self.angle = (self.angle + 0.18) % (2 * math.pi)
        self.setNeedsDisplay_(True)

    def drawRect_(self, rect):
        b = self.bounds()
        cx, cy, r = b.size.width / 2, b.size.height / 2, ORB / 2 - 1
        pulse = 0.25 + 0.35 * self.level if self.state == "listen" else 0.18
        rgba(VIOLET, pulse).set()
        NSBezierPath.bezierPathWithOvalInRect_(NSMakeRect(cx - r - 4, cy - r - 4, 2 * r + 8, 2 * r + 8)).fill()
        NSColor.windowBackgroundColor().colorWithAlphaComponent_(0.92).set()
        disc = NSBezierPath.bezierPathWithOvalInRect_(NSMakeRect(cx - r, cy - r, 2 * r, 2 * r))
        disc.fill()
        color = rgba(GREEN) if self.state == "done" else rgba(VIOLET)
        color.set()
        disc.setLineWidth_(1.2)
        disc.stroke()
        if self.state == "listen":
            for i, lv in enumerate(self.levels):
                h = 6 + 18 * min(1.0, lv * 1.4)
                x = cx - 10 + i * 5
                NSBezierPath.bezierPathWithRoundedRect_xRadius_yRadius_(NSMakeRect(x - 1.2, cy - h / 2, 2.4, h), 1.2, 1.2).fill()
            return
        arc = NSBezierPath.bezierPath()
        start = 200.0 if self.state != "work" else math.degrees(self.angle)
        sweep = 140.0 if self.state != "work" else 110.0
        # Flipped view: the arc's angles go clockwise.
        arc.appendBezierPathWithArcWithCenter_radius_startAngle_endAngle_clockwise_((cx, cy + 4), 13, start, start + sweep, False)
        arc.setLineWidth_(3)
        arc.setLineCapStyle_(1)
        arc.stroke()
        NSBezierPath.bezierPathWithOvalInRect_(NSMakeRect(cx - 3.2, cy + 1, 6.4, 6.4)).fill()


def pill(text, frame, dark=True, accent=False):
    f = NSTextField.labelWithString_(text)
    f.setFrame_(frame)
    f.setAlignment_(1)  # centre
    f.setFont_(NSFont.boldSystemFontOfSize_(12) if dark else NSFont.systemFontOfSize_(12.5))
    f.setTextColor_(NSColor.whiteColor())
    f.setWantsLayer_(True)
    f.layer().setCornerRadius_(frame.size.height / 2)
    f.layer().setBackgroundColor_((rgba(VIOLET, 0.9) if accent else NSColor.colorWithSRGBRed_green_blue_alpha_(0.08, 0.07, 0.12, 0.86)).CGColor())
    return f


class Orb:
    """The panel with the orb and its pills (main thread only)."""

    def __init__(self, on_click) -> None:
        screen = NSScreen.mainScreen().frame()
        self.panel = NSPanel.alloc().initWithContentRect_styleMask_backing_defer_(
            NSMakeRect((screen.size.width - W) / 2, screen.size.height - H - 30, W, H),
            NSWindowStyleMaskNonactivatingPanel | NSWindowStyleMaskBorderless, NSBackingStoreBuffered, False)
        self.panel.setOpaque_(False)
        self.panel.setBackgroundColor_(NSColor.clearColor())
        self.panel.setLevel_(NSStatusWindowLevel + 2)
        self.panel.setHasShadow_(False)
        self.panel.setIgnoresMouseEvents_(False)
        self.panel.setCollectionBehavior_(EVERYWHERE)
        content = self.panel.contentView()
        self.view = OrbView.alloc().initWithFrame_(NSMakeRect((W - ORB - 12) / 2, H - ORB - 12, ORB + 12, ORB + 12))
        self.view.on_click = on_click
        content.addSubview_(self.view)
        self.status = pill("Space Dive", NSMakeRect((W - 150) / 2, H - ORB - 40, 150, 22))
        content.addSubview_(self.status)
        self.replies = []
        for i in range(3):
            p = pill("", NSMakeRect(10, H - ORB - 72 - i * 30, W - 20, 24), dark=False)
            p.setHidden_(True)
            content.addSubview_(p)
            self.replies.append(p)
        self.shown = []
        self.done_until = 0.0

    def show(self) -> None:
        self.panel.orderFrontRegardless()

    def hide(self) -> None:
        self.panel.orderOut_(None)

    def set(self, state: str, status: str) -> None:
        self.view.state = state
        if state == "done":
            self.done_until = time.monotonic() + 1.5
        self.status.setStringValue_(status)
        width = max(110, min(W - 20, len(status) * 7.5 + 40))
        f = self.status.frame()
        self.status.setFrame_(NSMakeRect((W - width) / 2, f.origin.y, width, f.size.height))
        self.view.setNeedsDisplay_(True)

    def say(self, text: str, accent: bool = False, replace_last: bool = False) -> None:
        """A reply pill (newest on top, three at most); accent: what the person said."""
        if replace_last and self.shown:
            self.shown[0] = (text, accent)
        else:
            self.shown = [(text, accent), *self.shown][:3]
        for p, item in zip(self.replies, self.shown + [None] * 3):
            if item is None:
                p.setHidden_(True)
                continue
            t, acc = item
            p.setStringValue_(t[:90])
            p.layer().setBackgroundColor_((rgba(VIOLET, 0.9) if acc else NSColor.colorWithSRGBRed_green_blue_alpha_(0.08, 0.07, 0.12, 0.86)).CGColor())
            width = max(80, min(W - 20, len(t[:90]) * 7.2 + 30))
            f = p.frame()
            p.setFrame_(NSMakeRect((W - width) / 2, f.origin.y, width, f.size.height))
            p.setHidden_(False)

    def tick(self, level=None) -> None:
        if self.view.state == "done" and time.monotonic() > self.done_until:
            self.view.state = "idle"
        self.view.tick(level)
