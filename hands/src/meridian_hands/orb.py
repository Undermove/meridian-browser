"""The Space Dive orb, concept B «Глобус» (orb-motion SPEC.md, 15.12.2026), natively in Core Animation.

A violet sphere with the Meridian mark (white arc + dot) top-centre, a status pill under it and up to
three reply pills. Every state is a layer pose plus CABasicAnimation / CAKeyframeAnimation on transform
or opacity; only voice listening is driven per frame (attack/release smoothing of the mic level).

Layer tree (48-unit box, scaled by k = 44/48):
    mark → glow, amberGlow, emits, burstRing, attnRing,
           core → sphereShadow, sphere → {tintAsk, spec, rim, tintErr, tintStop},
                  mers → {mer ×3, eq}, glyph → aim → {arc, sun → sunOffset → {dot, dotAmb, dotRed}}

The meridians turn about Y with perspective m34 = −1/70: each one is a CAShapeLayer whose path is the
projected circle, animated over a turn (keyframes of the projection), so it stays 2D for the render
server and for offscreen snapshots.

Shared helpers (colours, curves, animation builders, `later`) live here; fx.py imports them.
"""

from __future__ import annotations

import math
import time
from contextlib import contextmanager

import objc
import Quartz  # noqa: F401 - CGColor as a real type
from AppKit import (
    NSAppearanceNameDarkAqua,
    NSAttributedString,
    NSBackingStoreBuffered,
    NSColor,
    NSEventModifierFlagOption,
    NSFont,
    NSFontAttributeName,
    NSFontWeightRegular,
    NSFontWeightSemibold,
    NSForegroundColorAttributeName,
    NSMakeRect,
    NSMutableParagraphStyle,
    NSPanel,
    NSParagraphStyleAttributeName,
    NSScreen,
    NSStatusWindowLevel,
    NSStringDrawingUsesLineFragmentOrigin,
    NSTextAlignmentCenter,
    NSView,
    NSWindowStyleMaskBorderless,
    NSWindowStyleMaskNonactivatingPanel,
    NSWorkspace,
)
from Foundation import NSTimer, NSValue
from Quartz import (
    CAAnimationGroup,
    CABasicAnimation,
    CACurrentMediaTime,
    CAGradientLayer,
    CAKeyframeAnimation,
    CALayer,
    CAMediaTimingFunction,
    CAShapeLayer,
    CATextLayer,
    CATransaction,
    CATransform3DIdentity,
    CATransform3DMakeScale,
    CATransform3DMakeTranslation,
    CATransform3DScale,
    CGColorCreateSRGB,
    CGPathAddArc,
    CGPathAddEllipseInRect,
    CGPathAddLineToPoint,
    CGPathCloseSubpath,
    CGPathCreateMutable,
    CGPathCreateWithEllipseInRect,
    CGPathCreateWithRoundedRect,
    CGPathMoveToPoint,
    kCAAlignmentCenter,
    kCAFillModeBackwards,
    kCAFillRuleEvenOdd,
    kCAGradientLayerRadial,
    kCALineCapRound,
    kCALineJoinRound,
)

# On every Space, not part of Spaces' animation, beside full-screen apps, out of ⌘` cycling.
EVERYWHERE = (1 << 0) | (1 << 4) | (1 << 8) | (1 << 6)  # canJoinAllSpaces|stationary|fullScreenAuxiliary|ignoresCycle

# ------------------------------------------------------------------ tokens (SPEC §1, §2)
ORB = 44                     # on-screen size, pt
K = ORB / 48                 # the 48-unit box → pt
W, H = 420, 290              # the panel: orb + status + three reply pills, room for rings above
TOP = 24                     # orb top inside the panel (rings and the glow need ~20 pt above it)
SCREEN_GAP = 8               # orb top edge below the usable top (under the menu bar and the notch)
OX = (W - ORB) / 2           # orb left inside the panel
STATUS_Y = TOP + ORB + 8
REPLIES_Y = STATUS_Y + 24 + 6
PILL_MAX_W, PILL_GAP, MAX_PILLS = 300, 5, 3
CX, CY, R = 24.0, 33.79, 14.68   # the mark in the 48 box
DOT_R = 2.68
LEVEL_GAIN = 1.5             # voice.Recorder.level (rms × 12) → normal speech peaks ≈ 1

LIGHT, DARK = "light", "dark"
COLORS = {
    "m1": "#9AA0F0", "m2": "#7F73D9", "m3": "#E48AA5",
    "agent": {LIGHT: "#8B6CFF", DARK: "#9D84FF"},
    "ask": "#F5A524", "ok": "#2FBF71", "err": "#FF5D5D", "off": "#8F8BA3", "stopTint": "#8A8698",
    "ink": {LIGHT: "#FF3F80", DARK: "#FF6A9C"},
}
PILL_BG = {LIGHT: ("#12101C", 0.88), DARK: ("#161422", 0.90)}
PILL_ME = {LIGHT: ("#4E3AA8", 0.93), DARK: ("#604AC4", 0.94)}

CURVES = {  # SPEC §3
    "inOut": (0.42, 0, 0.58, 1), "pop": (0.30, 0, 0.30, 1), "springOut": (0.20, 0.90, 0.25, 1.20),
    "snap": (0.30, 1.35, 0.50, 1), "burst": (0.20, 0.70, 0.30, 1), "travel": (0.65, 0, 0.35, 1),
    "transit": (0.45, 0, 0.55, 1), "shake": (0.36, 0.07, 0.19, 0.97), "pen": (0.55, 0.10, 0.30, 1),
    "glide": (0.20, 0.80, 0.30, 1), "easeIn": (0.42, 0, 1, 1), "easeOut": (0, 0, 0.58, 1),
    "ease": (0.25, 0.1, 0.25, 1), "reset": (0.3, 0, 0.2, 1), "linear": (0, 0, 1, 1),
}
HUGE = 1e9

STATUS_TEXT = {"listening": "Слушаю", "thinking": "Думаю", "acting": "Делаю", "confirm": "Нужны вы",
               "done": "Готово", "error": "Не вышло", "stopped": "Остановлено"}
DOT_KIND = {"listening": "agent", "thinking": "agent", "acting": "agent", "confirm": "ask",
            "done": "ok", "error": "err", "stopped": "off"}
PULSING = {"listening", "thinking", "acting", "confirm"}
WITH_STOP = {"acting", "confirm"}


# ------------------------------------------------------------------ helpers shared with fx.py
def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def cg(color, alpha=1.0, theme=LIGHT):
    """A CGColor from a hex string or a token name (token dicts pick the theme)."""
    if color in COLORS:
        color = COLORS[color]
    if isinstance(color, dict):
        color = color[theme]
    r, g, b = hexrgb(color)
    return CGColorCreateSRGB(r, g, b, alpha)


def curve(name):
    return CAMediaTimingFunction.functionWithControlPoints____(*CURVES[name])


def reduce_motion_on() -> bool:
    try:
        return bool(NSWorkspace.sharedWorkspace().accessibilityDisplayShouldReduceMotion())
    except Exception:  # noqa: BLE001 - no workspace (odd test hosts): full motion
        return False


def is_dark(view) -> bool:
    try:
        name = view.effectiveAppearance().bestMatchFromAppearancesWithNames_(["NSAppearanceNameAqua", NSAppearanceNameDarkAqua])
        return name == NSAppearanceNameDarkAqua
    except Exception:  # noqa: BLE001
        return False


@contextmanager
def quiet():
    """Model changes without CA's implicit 0.25 s animations: we add every animation ourselves."""
    CATransaction.begin()
    CATransaction.setDisableActions_(True)
    try:
        yield
    finally:
        CATransaction.commit()


def _val(v):
    if isinstance(v, tuple) and len(v) == 2:
        return NSValue.valueWithPoint_(v)
    if hasattr(v, "m11"):
        return NSValue.valueWithCATransform3D_(v)
    return v


def _timing(anim, delay=0.0, offset=0.0, repeat=False, autoreverse=False, layer=None):
    if delay:
        base = layer.convertTime_fromLayer_(CACurrentMediaTime(), None) if layer is not None else CACurrentMediaTime()
        anim.setBeginTime_(base + delay)
        anim.setFillMode_(kCAFillModeBackwards)
    if offset:
        anim.setTimeOffset_(offset)
    if repeat:
        anim.setRepeatCount_(HUGE)
    if autoreverse:
        anim.setAutoreverses_(True)
    return anim


def basic(key, frm, to, dur, ease="inOut", **kw):
    a = CABasicAnimation.animationWithKeyPath_(key)
    if frm is not None:
        a.setFromValue_(_val(frm))
    a.setToValue_(_val(to))
    a.setDuration_(dur)
    a.setTimingFunction_(curve(ease))
    return _timing(a, **kw)


def frames(key, values, times, dur, ease="inOut", **kw):
    """A keyframe animation; every segment uses the same curve (SPEC §3)."""
    a = CAKeyframeAnimation.animationWithKeyPath_(key)
    a.setValues_([_val(v) for v in values])
    a.setKeyTimes_([float(t) for t in times])
    a.setDuration_(dur)
    a.setTimingFunctions_([curve(ease)] * (len(values) - 1))
    return _timing(a, **kw)


def run(layer, name, anim, delay=0.0):
    """Add an animation (a delayed one starts `delay` s from now in the layer's time)."""
    if delay:
        anim.setBeginTime_(layer.convertTime_fromLayer_(CACurrentMediaTime(), None) + delay)
        anim.setFillMode_(kCAFillModeBackwards)
    layer.addAnimation_forKey_(anim, name)
    return anim


def current(layer, key):
    p = layer.presentationLayer()
    return (p if p is not None else layer).valueForKeyPath_(key)


def fade(layer, key, to, dur, ease="ease", name=None):
    """Cross-fade a scalar property (opacity…) from where it is now to `to`, leaving the model there."""
    frm = current(layer, key)
    with quiet():
        layer.setValue_forKeyPath_(to, key)
    if dur > 0 and frm is not None and abs(float(frm) - float(to)) > 1e-4:
        layer.addAnimation_forKey_(basic(key, frm, to, dur, ease), name or ("fade." + key))


def later(seconds, fn):
    """Run fn on the main run loop after `seconds` (returns the NSTimer so it can be cancelled)."""
    def fire(_timer):
        fn()

    return NSTimer.scheduledTimerWithTimeInterval_repeats_block_(seconds, False, fire)


def layer(frame=None, parent=None, **props):
    lay = CALayer.layer()
    return _setup(lay, frame, parent, props)


def shape(frame=None, parent=None, path=None, stroke=None, fill=None, width=1.0, **props):
    lay = CAShapeLayer.layer()
    lay.setPath_(path)
    lay.setStrokeColor_(stroke)
    lay.setFillColor_(fill)
    lay.setLineWidth_(width)
    lay.setLineCap_(kCALineCapRound)
    lay.setLineJoin_(kCALineJoinRound)
    return _setup(lay, frame, parent, props)


def radial(frame, parent, colors, locations, center=(0.5, 0.5), radius=(0.5, 0.5)):
    g = CAGradientLayer.layer()
    g.setType_(kCAGradientLayerRadial)
    g.setColors_(colors)
    g.setLocations_(locations)
    g.setStartPoint_(center)
    g.setEndPoint_((center[0] + radius[0], center[1] + radius[1]))
    return _setup(g, frame, parent, {})


def _setup(lay, frame, parent, props):
    if frame is not None:
        lay.setFrame_(frame)
    lay.setContentsScale_(2.0)
    for k, v in props.items():
        getattr(lay, "set" + k[0].upper() + k[1:] + "_")(v)
    if parent is not None:
        parent.addSublayer_(lay)
    return lay


def circle_path(cx, cy, r):
    return CGPathCreateWithEllipseInRect(((cx - r, cy - r), (2 * r, 2 * r)), None)


def text_attrs(size, weight=NSFontWeightRegular, color=None, line=None, align=NSTextAlignmentCenter, font=None):
    ps = NSMutableParagraphStyle.alloc().init()
    ps.setAlignment_(align)
    if line:
        ps.setMinimumLineHeight_(line)
        ps.setMaximumLineHeight_(line)
    return {NSFontAttributeName: font or NSFont.systemFontOfSize_weight_(size, weight),
            NSForegroundColorAttributeName: color or NSColor.whiteColor(),
            NSParagraphStyleAttributeName: ps}


def measure(text, attrs, max_w=1e4):
    s = NSAttributedString.alloc().initWithString_attributes_(text, attrs)
    r = s.boundingRectWithSize_options_((max_w, 1e4), NSStringDrawingUsesLineFragmentOrigin)
    return s, math.ceil(r.size.width), math.ceil(r.size.height)


# ------------------------------------------------------------------ the meridians (perspective, B)
def meridian_path(theta_deg, r=16.35, c=24.0, d=70.0, n=72):
    """The circle r about (c,c), turned by theta about Y, seen with perspective m34 = −1/d."""
    t = math.radians(theta_deg)
    p = CGPathCreateMutable()
    for i in range(n + 1):
        a = 2 * math.pi * i / n
        x, y = r * math.cos(a), r * math.sin(a)
        xr, zr = x * math.cos(t), -x * math.sin(t)
        s = d / (d - zr)
        px, py = c + xr * s, c + y * s
        (CGPathMoveToPoint if i == 0 else CGPathAddLineToPoint)(p, None, px, py)
    CGPathCloseSubpath(p)
    return p


def spin(phase_deg, period, steps=48):
    vals = [meridian_path(phase_deg + 360 * i / steps) for i in range(steps + 1)]
    a = CAKeyframeAnimation.animationWithKeyPath_("path")
    a.setValues_(vals)
    a.setKeyTimes_([i / steps for i in range(steps + 1)])
    a.setDuration_(period)
    a.setRepeatCount_(HUGE)
    a.setTimingFunction_(curve("linear"))
    return a


def glyph_transform(scale=0.84):
    return CATransform3DScale(CATransform3DMakeTranslation(0, -2.45, 0), scale, scale, 1)


# ------------------------------------------------------------------ the view
class OrbView(NSView):
    """The panel's content: a layer-hosting, flipped view. Clicks only on the orb (and the stop button)."""

    def initWithFrame_(self, frame):
        self = objc.super(OrbView, self).initWithFrame_(frame)
        self.state = "idle"           # the state ui.py last set ("idle", "listen", "work", "done", …)
        self.on_click = None
        self.on_stop = None
        self.stop_rect = None         # (x, y, w, h) in view points while the stop button shows
        self.owner = None
        root = CALayer.layer()
        root.setGeometryFlipped_(True)
        self.setLayer_(root)
        self.setWantsLayer_(True)
        return self

    def isFlipped(self):
        return True

    def acceptsFirstMouse_(self, _event):
        return True

    @objc.python_method
    def on_orb(self, p):
        return math.hypot(p.x - (OX + ORB / 2), p.y - (TOP + ORB / 2)) <= ORB / 2

    @objc.python_method
    def on_stop_button(self, p):
        r = self.stop_rect
        return r is not None and r[0] <= p.x <= r[0] + r[2] and r[1] <= p.y <= r[1] + r[3]

    def hitTest_(self, point):
        p = self.convertPoint_fromView_(point, self.superview()) if self.superview() else point
        return self if (self.on_orb(p) or self.on_stop_button(p)) else None

    def mouseDown_(self, event):
        p = self.convertPoint_fromView_(event.locationInWindow(), None)
        if self.on_stop_button(p):
            if self.on_stop:
                self.on_stop()
            elif self.on_click:
                self.on_click(False)
            return
        if self.on_orb(p):
            if self.owner is not None and self.owner.state in ("acting",):
                self.owner.click_sync()
            if self.on_click:
                self.on_click(bool(event.modifierFlags() & NSEventModifierFlagOption))

    def viewDidChangeEffectiveAppearance(self):
        if self.owner is not None:
            self.owner.set_dark(is_dark(self))


# ------------------------------------------------------------------ the orb
def orb_area(screen):
    """Where the orb may sit: below the menu bar and the camera notch (visibleFrame's top, and the
    safe-area inset where macOS reports one), across the full width."""
    full = screen.frame()
    top = full.origin.y + full.size.height
    vis = screen.visibleFrame()
    top = min(top, vis.origin.y + vis.size.height)
    try:
        inset = screen.safeAreaInsets().top  # the notch on built-in MacBook displays
        top = min(top, full.origin.y + full.size.height - inset)
    except Exception:  # noqa: BLE001 - older macOS
        pass
    return NSMakeRect(full.origin.x, full.origin.y, full.size.width, top - full.origin.y)


class Orb:
    """The panel with the orb and its pills (main thread only)."""

    def __init__(self, on_click, on_stop=None, reduce_motion=None, screen=None) -> None:
        frame = orb_area(screen or NSScreen.mainScreen())
        top_y = frame.origin.y + frame.size.height - SCREEN_GAP + TOP  # the panel's top edge (Cocoa y)
        self.panel = NSPanel.alloc().initWithContentRect_styleMask_backing_defer_(
            NSMakeRect(frame.origin.x + (frame.size.width - W) / 2, top_y - H, W, H),
            NSWindowStyleMaskNonactivatingPanel | NSWindowStyleMaskBorderless, NSBackingStoreBuffered, False)
        self.panel.setOpaque_(False)
        self.panel.setBackgroundColor_(NSColor.clearColor())
        self.panel.setLevel_(NSStatusWindowLevel + 2)
        self.panel.setHasShadow_(False)
        self.panel.setIgnoresMouseEvents_(False)
        self.panel.setCollectionBehavior_(EVERYWHERE)
        self.panel.setHidesOnDeactivate_(False)
        self.view = OrbView.alloc().initWithFrame_(NSMakeRect(0, 0, W, H))
        self.view.on_click = on_click
        self.view.on_stop = on_stop
        self.panel.setContentView_(self.view)
        self.rm = reduce_motion_on() if reduce_motion is None else bool(reduce_motion)
        self.theme = DARK if is_dark(self.view) else LIGHT
        self.state = "idle"           # the spec's state
        self.is_acting = False
        self.level = 0.0              # smoothed voice level L
        self.target = None            # the last mic level (None: silent)
        self.prev_level = 0.0
        self.last_emit = 0.0
        self.t0 = time.monotonic()
        self.done_until = 0.0
        self.timer = None
        self.shown = False
        self.pills = []               # newest first: dicts {slot, body, text, label, accent, h, timer}
        self.status_text = ""
        self.status_visible = False
        with quiet():
            self.build()
            self.build_status()
            self.apply_theme()
            self.pose_idle(first=True)
        self.view.owner = self

    # ---------------------------------------------------------------- building
    def build(self):
        root = self.view.layer()
        self.root = root
        t = self.theme
        m = self.mark = layer(((0, 0), (48, 48)), root)
        m.setAnchorPoint_((0, 0))
        m.setPosition_((OX, TOP))
        m.setTransform_(CATransform3DMakeScale(K, K, 1))
        # Halo behind the orb: CSS radial-gradient(circle) reaches the farthest corner (38·√2).
        self.glow = radial(((-14, -14), (76, 76)), m, [cg("agent", .60, t), cg("agent", .26, t), cg("agent", 0, t)],
                           [0, .38 * math.sqrt(2), .68 * math.sqrt(2)])
        self.amber_glow = radial(((-14, -14), (76, 76)), m, [cg("ask", .55), cg("ask", .20), cg("ask", 0)],
                                 [0, .40 * math.sqrt(2), .68 * math.sqrt(2)], )
        self.amber_glow.setOpacity_(0)
        self.emits = layer(((0, 0), (48, 48)), m)
        self.burst_ring = shape(((0, 0), (48, 48)), m, circle_path(24, 24, 23), cg("agent", .85, t), None, 2, opacity=0)
        self.attn_ring = shape(((0, 0), (48, 48)), m, circle_path(24, 24, 23), cg("ask"), None, 2, opacity=0)
        core = self.core = layer(((0, 0), (48, 48)), m)
        # The orb shadow (0/4/12 rgba(80,60,170,.42)) from a shape below the clipped sphere.
        self.sphere_shadow = layer(((0, 0), (48, 48)), core, shadowPath=circle_path(24, 24, 24), cornerRadius=24,
                                   backgroundColor=cg("#5D50C4"),
                                   shadowColor=CGColorCreateSRGB(80 / 255, 60 / 255, 170 / 255, 1), shadowOpacity=.42,
                                   shadowRadius=6.0, shadowOffset=(0, -4))  # CA shadows: +y is up, even flipped
        # Sphere: radial-gradient(circle at 34% 28%) to the farthest corner (46.9 of 48).
        far = math.hypot(48 - 16.32, 48 - 13.44) / 48
        sph = self.sphere = radial(((0, 0), (48, 48)), core,
                                   [cg("#DFE1FF"), cg("#9AA0F0"), cg("#7F73D9"), cg("#5D50C4"), cg("#4B3FAC")],
                                   [0, .24, .56, .84, 1.0], center=(.34, .28), radius=(far, far))
        sph.setCornerRadius_(24)
        sph.setMasksToBounds_(True)
        self.tint_ask = layer(((0, 0), (48, 48)), sph, backgroundColor=cg("ask"), opacity=0)
        self.spec = radial(((9, 6), (17, 11)), sph, [cg("#FFFFFF", .75), cg("#FFFFFF", 0)], [0, .70])
        # Inner pink rim: inset −3/−4/9 rgba(228,138,165,.6), a shadow cast by the outside of the circle.
        hole = CGPathCreateMutable()  # a frame round the circle (winding opposite to the rect: a real hole)
        for i, (x, y) in enumerate(((-40, -40), (-40, 88), (88, 88), (88, -40))):
            (CGPathMoveToPoint if i == 0 else CGPathAddLineToPoint)(hole, None, x, y)
        CGPathCloseSubpath(hole)
        CGPathAddEllipseInRect(hole, None, ((0, 0), (48, 48)))
        self.rim = shape(((0, 0), (48, 48)), sph, hole, None, cg("#E48AA5"), 0,
                         fillRule=kCAFillRuleEvenOdd, shadowPath=hole,
                         shadowColor=CGColorCreateSRGB(228 / 255, 138 / 255, 165 / 255, 1), shadowOpacity=.6,
                         shadowRadius=4.5, shadowOffset=(-3, 4))
        self.tint_err = layer(((0, 0), (48, 48)), sph, backgroundColor=cg("err"), opacity=0)
        self.tint_stop = layer(((0, 0), (48, 48)), sph, backgroundColor=cg("stopTint"), opacity=0)
        mers = self.mers = layer(((0, 0), (48, 48)), core, opacity=0)
        self.mer = [shape(((0, 0), (48, 48)), mers, meridian_path(ph), cg("#FFFFFF", .8), None, 1.3) for ph in (0, 120, 240)]
        self.eq = shape(((0, 0), (48, 48)), mers, CGPathCreateWithEllipseInRect(((7.55, 19.55), (32.9, 8.9)), None),
                        cg("#FFFFFF", .45), None, 1.1)
        g = self.glyph = layer(((0, 0), (48, 48)), core, transform=glyph_transform())
        self.aim = layer(((0, 0), (48, 48)), g)
        arc = CGPathCreateMutable()
        CGPathAddArc(arc, None, CX, CY, R, math.pi, 0, False)  # flipped: π → 0 through the top
        self.arc = shape(((0, 0), (48, 48)), self.aim, arc, cg("#FFFFFF"), None, 4.9)
        self.sun = layer(((CX, CY), (0, 0)), self.aim)
        self.sun_offset = layer(((0, 0), (0, 0)), self.sun)
        self.dot = shape(((-DOT_R, -DOT_R), (2 * DOT_R, 2 * DOT_R)), self.sun_offset,
                         circle_path(DOT_R, DOT_R, DOT_R), None, cg("#FFFFFF"), 0)
        self.dot_amb = shape(((-DOT_R, -DOT_R), (2 * DOT_R, 2 * DOT_R)), self.sun_offset,
                             circle_path(DOT_R, DOT_R, DOT_R), None, cg("ask"), 0, opacity=0)
        self.dot_red = shape(((-DOT_R, -DOT_R), (2 * DOT_R, 2 * DOT_R)), self.sun_offset,
                             circle_path(DOT_R, DOT_R, DOT_R), None, cg("err"), 0, opacity=0)

    def build_status(self):
        st = self.status = layer(((W / 2, STATUS_Y), (120, 24)), self.root, cornerRadius=12, opacity=0)
        st.setAnchorPoint_((0.5, 0))
        st.setPosition_((W / 2, STATUS_Y))
        st.setShadowOffset_((0, -4))
        st.setShadowRadius_(7)
        st.setShadowOpacity_(1)
        st.setShadowColor_(CGColorCreateSRGB(0, 0, 0, .18))
        self.status_dot = shape(((11, 9), (6, 6)), st, circle_path(3, 3, 3), None, cg("agent"), 0)
        self.status_label = CATextLayer.layer()
        _setup(self.status_label, ((24, 4), (60, 16)), st, {})
        self.stop_btn = shape(((0, 3), (18, 18)), st, circle_path(9, 9, 9), None, cg("#FFFFFF", .16), 0)
        shape(((6, 6), (6, 6)), self.stop_btn, CGPathCreateWithRoundedRect(((0, 0), (6, 6)), 1.5, 1.5, None),
              None, cg("#FFFFFF"), 0)
        self.stop_btn.setHidden_(True)

    def set_dark(self, dark: bool) -> None:
        theme = DARK if dark else LIGHT
        if theme != self.theme:
            self.theme = theme
            with quiet():
                self.apply_theme()

    def apply_theme(self):
        t = self.theme
        self.glow.setColors_([cg("agent", .60, t), cg("agent", .26, t), cg("agent", 0, t)])
        self.burst_ring.setStrokeColor_(cg("agent", .85, t))
        bg, a = PILL_BG[t]
        line = (cg("#FFFFFF", .12), .5) if t == DARK else (None, 0)
        for lay in [self.status] + [p["body"] for p in self.pills if not p["accent"]]:
            lay.setBackgroundColor_(cg(bg, a))
            lay.setBorderColor_(line[0])
            lay.setBorderWidth_(line[1])
        for p in self.pills:
            if p["accent"]:
                p["body"].setBackgroundColor_(cg(*PILL_ME[t]))
                p["body"].setBorderColor_(line[0])
                p["body"].setBorderWidth_(line[1])
        if self.state in DOT_KIND:
            self.status_dot.setFillColor_(cg(DOT_KIND[self.state], 1, t))

    # ---------------------------------------------------------------- show / hide
    def show(self) -> None:
        self.panel.orderFrontRegardless()
        self.shown = True
        self.set_dark(is_dark(self.view))
        self.sync_timer()

    def hide(self) -> None:
        self.panel.orderOut_(None)
        self.shown = False
        self.sync_timer()

    def sync_timer(self):
        """The 60 fps voice loop runs only while the orb is on screen and listening."""
        want = self.shown and self.state == "listening" and not self.rm
        if want and self.timer is None:
            def step(_timer):
                self.frame()

            self.timer = NSTimer.scheduledTimerWithTimeInterval_repeats_block_(1 / 60, True, step)
        elif not want and self.timer is not None:
            self.timer.invalidate()
            self.timer = None

    # ---------------------------------------------------------------- ui.py's API
    def set(self, state: str, status: str) -> None:
        """ui.py's states: idle / listen / work / done (+ the spec's names directly)."""
        self.view.state = state
        s = (status or "").strip()
        if state == "idle":
            if s == STATUS_TEXT["confirm"]:
                self.confirm(s)
            else:
                self.idle("" if s in ("", "Space Dive") else s)
        elif state in ("listen", "listening", "wake"):
            if s == STATUS_TEXT["stopped"]:
                self.stopped(s)
            elif state == "wake" or self.state == "idle":
                self.wake(s or STATUS_TEXT["listening"])
            else:
                self.listening(s or STATUS_TEXT["listening"])
        elif state in ("work", "thinking", "acting"):
            if state == "thinking" or s in ("Думаю", "Понял") or (state == "work" and not self.is_acting):
                self.thinking(s or STATUS_TEXT["thinking"])
            else:
                self.enter_acting(s or STATUS_TEXT["acting"])
        elif state == "confirm":
            self.confirm(s or STATUS_TEXT["confirm"])
        elif state == "done":
            self.done(s or STATUS_TEXT["done"])
        elif state == "error":
            self.error(s or STATUS_TEXT["error"])
        elif state in ("stop", "stopped"):
            self.stopped(s or STATUS_TEXT["stopped"])
        else:
            self.idle(s)

    def acting(self, on: bool) -> None:
        """The agent's hands are (not) busy: switches work between thinking and acting."""
        self.is_acting = bool(on)
        if self.state == "thinking" and on:
            self.enter_acting(STATUS_TEXT["acting"] if self.status_text in ("Думаю", "Понял", "") else self.status_text)
        elif self.state == "acting" and not on:
            self.thinking(STATUS_TEXT["thinking"])

    def tick(self, level=None) -> None:
        """The mic level (0..1, voice.Recorder.level) and the clock from ui.py's 20 Hz loop."""
        if level is not None:
            self.target = min(1.0, max(0.0, level * LEVEL_GAIN))
        if self.state == "done" and time.monotonic() > self.done_until:
            self.view.state = "idle"
            self.idle("")
        if self.state == "listening" and self.timer is None:
            self.frame()

    # ---------------------------------------------------------------- states (SPEC §4, §5 B)
    def begin(self, state, status):
        """Common to every state: stop the previous state's loops and bring the shared parts home."""
        prev, self.state = self.state, state
        for lay in (self.core, self.glow, self.spec, self.attn_ring, self.glyph, self.arc, self.mers, *self.mer):
            for key in list(lay.animationKeys() or []):
                if not key.startswith(("fade.", "once.")):
                    lay.removeAnimationForKey_(key)
        dur = 0.15 if self.rm else 0.3
        with quiet():
            self.arc.setTransform_(CATransform3DIdentity)
            if not self.rm and abs(float(current(self.core, "transform.scale.x")) - 1) > 1e-3:
                self.core.addAnimation_forKey_(basic("transform", current(self.core, "transform"),
                                                     CATransform3DIdentity, 0.3, "reset"), "fade.core")
            self.core.setTransform_(CATransform3DIdentity)
            self.spec.setTransform_(CATransform3DIdentity)
        self.level = 0.0
        tints = {"confirm": (self.tint_ask, .15), "error": (self.tint_err, .42), "stopped": (self.tint_stop, .62)}
        for lay in (self.tint_ask, self.tint_err, self.tint_stop):
            want = tints.get(state, (None, 0))
            fade(lay, "opacity", want[1] if want[0] is lay else 0, 0.15 if self.rm else 0.25)
        fade(self.dot_amb, "opacity", 1 if state == "confirm" else 0, dur)
        fade(self.amber_glow, "opacity", .55 if state == "confirm" else 0, dur)
        if state not in ("thinking", "acting"):
            fade(self.mers, "opacity", 0, dur)
            if state != "done":
                fade(self.glyph, "opacity", 1, dur)
        self.set_status(state, status)
        self.sync_timer()
        return prev

    def pose_idle(self, first=False):
        self.state = "idle"
        with quiet():
            self.glow.setOpacity_(.3 if self.rm else .22)
        if self.rm:
            return
        run(self.core, "breathe", frames("transform.scale", [1, 1.035, 1], [0, .5, 1], 4.2, repeat=True))
        run(self.glow, "breathe", frames("opacity", [.22, .45, .22], [0, .5, 1], 4.2, repeat=True))
        run(self.spec, "drift", frames("transform.translation", [(0, 0), (3, 1.5), (0, 0)], [0, .5, 1], 8, repeat=True))

    def idle(self, status: str = "") -> None:
        """Rest: breathing sphere, drifting specular; the status pill hides (or shows a plain note)."""
        self.begin("idle", status)
        fade(self.glow, "opacity", .3 if self.rm else .22, .3)
        self.pose_idle()

    def wake(self, status: str = "Слушаю") -> None:
        """Heard you: pop + burst ring + glow flash, then listening."""
        self.begin("listening", status)
        if self.rm:
            fade(self.glow, "opacity", .75, .15)
            return
        run(self.core, "once.pop", frames("transform.scale", [1, 1.18, .94, 1.02, 1], [0, .22, .55, .80, 1], .42, "pop"))
        self.burst(.52)
        with quiet():
            self.glow.setOpacity_(.5)
        run(self.glow, "once.flash", frames("opacity", [.3, .95, .5], [0, .25, 1], .52, "easeOut"))

    def listening(self, status: str = "Слушаю") -> None:
        """Your voice inflates the sphere, lifts the arc and lets rings out (per frame, see frame())."""
        if self.state != "listening":
            self.begin("listening", status)
        else:
            self.set_status("listening", status)
        fade(self.glow, "opacity", .75 if self.rm else .3, .15 if self.rm else .3)

    def frame(self, t=None) -> None:
        """One 60 fps step of listening: smooth L (attack .45, release .14) and pose the orb from it."""
        if self.state != "listening" or self.rm:
            return
        t = (time.monotonic() - self.t0) if t is None else t
        target = self.target
        if target is None or target < 0.04:
            target = 0.04 + 0.03 * math.sin(2.1 * t)
        self.level += (target - self.level) * (0.45 if target > self.level else 0.14)
        L = self.level
        with quiet():
            self.core.setValue_forKeyPath_(1 + 0.09 * L, "transform.scale")
            self.arc.setValue_forKeyPath_(-2.6 * L, "transform.translation.y")
            self.glow.setOpacity_(0.3 + 0.6 * L)
        now = time.monotonic()
        if L > 0.55 >= self.prev_level and now - self.last_emit >= 0.28:
            self.last_emit = now
            self.emit()
        self.prev_level = L

    def emit(self):
        ring = shape(((0, 0), (48, 48)), self.emits, circle_path(24, 24, 23.2), cg("agent", .8, self.theme), None, 1.6,
                     opacity=0)
        run(ring, "once.emit", self.group([basic("transform.scale", 1, 1.75, .7, "burst"),
                                           basic("opacity", .6, 0, .7, "burst")], .7))
        later(.72, ring.removeFromSuperlayer)
        return ring

    def thinking(self, status: str = "Думаю") -> None:
        """The arc melts to .22 and the meridians turn (2.4 s a turn)."""
        prev = self.begin("thinking", status)
        self.globe(.22, 2.4, .5, prev)

    def enter_acting(self, status: str = "Делаю") -> None:
        """Hands busy: the glyph at .5, the meridians turn fast (1.1 s); every click squashes (click_sync)."""
        prev = self.begin("acting", status)
        self.globe(.5, 1.1, .6, prev)

    def globe(self, glyph_alpha, period, glow, prev):
        dur = .15 if self.rm else .3
        fade(self.glyph, "opacity", glyph_alpha, dur)
        fade(self.mers, "opacity", 1, dur)
        fade(self.glow, "opacity", glow, dur)
        with quiet():
            for m, ph, still in zip(self.mer, (0, 120, 240), (0, 60, 120)):
                m.setPath_(meridian_path(still if self.rm else ph))
        if self.rm:
            return
        for m, ph in zip(self.mer, (0, 120, 240)):
            m.addAnimation_forKey_(spin(ph, period), "spin")

    def click_sync(self) -> None:
        """The agent clicked (same frame as fx.press): the sphere squashes and a ring bursts."""
        if self.rm:
            return
        sx = frames("transform.scale.x", [1, 1.14, .94, 1], [0, .25, .55, 1], .34, "pop")
        sy = frames("transform.scale.y", [1, .86, 1.06, 1], [0, .25, .55, 1], .34, "pop")
        run(self.core, "once.squash", self.group([sx, sy], .34))
        self.burst(.48)

    def confirm(self, status: str = "Нужны вы") -> None:
        """Needs you: the sphere bobs, amber tint + ring + glow, the dot turns amber."""
        self.begin("confirm", status)
        fade(self.glow, "opacity", 0, .15 if self.rm else .3)
        if self.rm:
            with quiet():
                self.attn_ring.setOpacity_(.85)
                self.attn_ring.setTransform_(CATransform3DMakeScale(1.15, 1.15, 1))
            return
        with quiet():
            self.attn_ring.setOpacity_(0)
            self.attn_ring.setTransform_(CATransform3DIdentity)
        run(self.core, "bob", frames("transform.translation.y", [0, -3, 1, -1, 0, 0], [0, .14, .28, .38, .5, 1], 1.2,
                                     repeat=True))
        run(self.attn_ring, "attn", self.group([basic("transform.scale", 1, 1.45, 1.2, "burst"),
                                                basic("opacity", .9, 0, 1.2, "burst")], 1.2, repeat=True))

    def done(self, status: str = "Готово") -> None:
        """Resolved: meridians out, the arc drops back in, resolve + done glow + a late burst."""
        self.begin("done", status)
        self.done_until = time.monotonic() + 2.6
        fade(self.glyph, "opacity", 1, .15 if self.rm else 0)
        if self.rm:
            fade(self.glow, "opacity", .75, .15)
            return
        with quiet():
            self.glyph.setOpacity_(1)
            self.glow.setOpacity_(.28)
        run(self.glyph, "once.arcBack", self.group([
            basic("opacity", 0, 1, .6, "springOut"),
            basic("transform", glyph_transform(1.3), glyph_transform(.84), .6, "springOut")], .6))
        run(self.core, "once.resolve", frames("transform.scale", [1, 1.14, 1], [0, .35, 1], .7, "springOut"))
        run(self.glow, "once.doneGlow", frames("opacity", [.3, 1, .28], [0, .3, 1], 1.1, "easeOut"))
        self.burst(.7, delay=.12)

    def error(self, status: str = "Не вышло") -> None:
        """Didn't work: a shake and a red tint; no glow."""
        self.begin("error", status)
        fade(self.glow, "opacity", 0, .15 if self.rm else .3)
        if not self.rm:
            run(self.core, "once.shake", frames("transform.translation.x", [0, -3, 3, -2.5, 2, -1, 0],
                                                [0, .15, .30, .45, .60, .75, 1], .46, "shake"))

    def stopped(self, status: str = "Остановлено") -> None:
        """Stopped by you: smaller (.9), grey, no glow."""
        self.begin("stopped", status)
        fade(self.glow, "opacity", 0, .15 if self.rm else .3)
        with quiet():
            self.core.setTransform_(CATransform3DMakeScale(.9, .9, 1))
        if not self.rm:
            self.core.addAnimation_forKey_(basic("transform.scale", 1, .9, .3, "reset"), "fade.core")

    # ---------------------------------------------------------------- shared one-shots
    def group(self, anims, dur, repeat=False):
        g = CAAnimationGroup.animation()
        g.setAnimations_(anims)
        g.setDuration_(dur)
        if repeat:
            g.setRepeatCount_(HUGE)
        return g

    def burst(self, dur, delay=0.0):
        run(self.burst_ring, "once.burst", self.group([basic("transform.scale", 1, 1.9, dur, "burst"),
                                                       basic("opacity", .9, 0, dur, "burst")], dur), delay)

    # ---------------------------------------------------------------- status pill (SPEC §1, §6)
    def set_status(self, state, text):
        st = self.status
        if not text:
            if self.status_visible:
                self.status_visible = False
                with quiet():
                    st.setOpacity_(0)
                    st.setTransform_(self.pill_off(-6, .9))
                if self.rm:
                    st.addAnimation_forKey_(basic("opacity", 1, 0, .15, "ease"), "out")
                else:
                    st.addAnimation_forKey_(self.group([basic("opacity", 1, 0, .16, "easeIn"),
                                                        basic("transform", CATransform3DIdentity, self.pill_off(-6, .9),
                                                              .2, "easeIn")], .2), "out")
            self.status_text = ""
            self.view.stop_rect = None
            return
        dot = state in DOT_KIND
        stop = state in WITH_STOP
        attrs = text_attrs(12, NSFontWeightSemibold)
        s, tw, th = measure(text, attrs)
        w = 11 + (13 if dot else 0) + tw + (28 if stop else 11)
        changed = text != self.status_text
        with quiet():
            old_w = st.bounds().size.width
            st.setBounds_(((0, 0), (w, 24)))
            st.setShadowPath_(CGPathCreateWithRoundedRect(((0, 0), (w, 24)), 12, 12, None))
            self.status_dot.setHidden_(not dot)
            if dot:
                self.status_dot.setFillColor_(cg(DOT_KIND[state], 1, self.theme))
            x = 11 + (13 if dot else 0)
            self.status_label.setFrame_(((x, (24 - th) / 2 - .5), (tw + 2, th)))
            self.status_label.setString_(s)
            self.stop_btn.setHidden_(not stop)
            self.stop_btn.setPosition_((x + tw + 7 + 9, 12))
        self.view.stop_rect = ((W - w) / 2 + x + tw + 7, STATUS_Y + 3, 18, 18) if stop else None
        self.status_dot.removeAnimationForKey_("pulse")
        if dot and state in PULSING and not self.rm:
            run(self.status_dot, "pulse", frames("opacity", [1, .3, 1], [0, .5, 1], 1.0, repeat=True))
        if not self.status_visible:
            self.status_visible = True
            st.removeAnimationForKey_("out")
            with quiet():
                st.setOpacity_(1)
                st.setTransform_(CATransform3DIdentity)
            if self.rm:
                st.addAnimation_forKey_(basic("opacity", 0, 1, .15, "ease"), "in")
            else:
                st.addAnimation_forKey_(basic("opacity", 0, 1, .2, "ease"), "in.opacity")
                st.addAnimation_forKey_(basic("transform", self.pill_off(-6, .9), CATransform3DIdentity, .28, "springOut"),
                                        "in.transform")
        elif changed and not self.rm:
            run(self.status_label, "labIn", self.group([basic("opacity", 0, 1, .2, "easeOut"),
                                                        basic("transform.translation.y", 4, 0, .2, "easeOut")], .2))
            if abs(old_w - w) > .5:
                st.addAnimation_forKey_(basic("bounds.size.width", old_w, w, .2, "easeOut"), "width")
        self.status_text = text

    @staticmethod
    def pill_off(dy, s):
        return CATransform3DScale(CATransform3DMakeTranslation(0, dy, 0), s, s, 1)

    # ---------------------------------------------------------------- reply pills (SPEC §1, §6)
    def say(self, text: str, accent: bool = False, replace_last: bool = False) -> None:
        """A reply pill (newest on top, three at most); accent: what the person said (live transcript)."""
        text = (text or "").strip()
        if not text:
            return
        if replace_last and self.pills and not self.pills[0].get("leaving"):
            p = self.pills[0]
            self.fill_pill(p, text, accent)
            self.arm(p)
            self.layout(glide=True)
            return
        p = self.make_pill(text, accent)
        self.pills.insert(0, p)
        live = [q for q in self.pills if not q.get("leaving")]
        for old in live[MAX_PILLS:]:  # the oldest goes without animation
            self.remove_pill(old)
        self.layout(glide=True, new=p)
        self.arm(p)
        if self.rm:
            p["body"].addAnimation_forKey_(basic("opacity", 0, 1, .15, "ease"), "in")
        else:
            p["body"].addAnimation_forKey_(self.group([
                basic("opacity", 0, 1, .28, "springOut"),
                basic("transform", self.pill_off(-8, .92), CATransform3DIdentity, .28, "springOut")], .28), "in")

    def make_pill(self, text, accent):
        slot = layer(((0, 0), (10, 10)), self.root)
        slot.setAnchorPoint_((0.5, 0))
        body = layer(((0, 0), (10, 10)), slot, cornerRadius=14)
        body.setAnchorPoint_((0.5, 0))
        body.setShadowOffset_((0, -4))
        body.setShadowRadius_(7)
        body.setShadowOpacity_(1)
        body.setShadowColor_(CGColorCreateSRGB(0, 0, 0, .16))
        label = CATextLayer.layer()
        _setup(label, ((12, 6), (10, 10)), body, {"wrapped": True, "alignmentMode": kCAAlignmentCenter})
        p = {"slot": slot, "body": body, "label": label, "text": "", "accent": accent, "h": 0, "w": 0, "timer": None}
        with quiet():
            self.fill_pill(p, text, accent)
        return p

    def fill_pill(self, p, text, accent):
        attrs = text_attrs(13, NSFontWeightRegular, line=round(13 * 1.3, 1))
        s, tw, th = measure(text, attrs, PILL_MAX_W - 24)
        w, h = min(PILL_MAX_W, tw + 24), th + 12
        t = self.theme
        with quiet():
            body = p["body"]
            body.setBounds_(((0, 0), (w, h)))
            body.setShadowPath_(CGPathCreateWithRoundedRect(((0, 0), (w, h)), min(14, h / 2), min(14, h / 2), None))
            body.setCornerRadius_(min(14, h / 2))
            body.setBackgroundColor_(cg(*(PILL_ME[t] if accent else PILL_BG[t])))
            if t == DARK:
                body.setBorderColor_(cg("#FFFFFF", .12))
                body.setBorderWidth_(.5)
            p["slot"].setBounds_(((0, 0), (w, h)))
            body.setPosition_((w / 2, 0))
            p["label"].setFrame_(((12, 6), (w - 24, th)))
            p["label"].setString_(s)
        p.update(text=text, accent=accent, w=w, h=h)

    def arm(self, p):
        """The pill's lifetime (SPEC §6): info 3.6 s, a question 3.8 s, «Отправлено» and your words 2.6 s."""
        if p["timer"] is not None:
            p["timer"].invalidate()
        text = p["text"]
        if p["accent"] or text.startswith("Отправлено"):
            ttl = 2.6
        elif "Скажите «да»" in text or text.rstrip().endswith("?"):
            ttl = 3.8
        else:
            ttl = 3.6
        p["ttl"] = ttl
        p["timer"] = later(ttl, lambda: self.drop(p))

    def drop(self, p):
        """Pill out: fade up a little (200 ms ease-in), then the rest glide into place."""
        if p.get("leaving") or p not in self.pills:
            return
        p["leaving"] = True
        if p["timer"] is not None:
            p["timer"].invalidate()
            p["timer"] = None
        body = p["body"]
        with quiet():
            body.setOpacity_(0)
            body.setTransform_(self.pill_off(-4, .96))
        if self.rm:
            body.addAnimation_forKey_(basic("opacity", 1, 0, .15, "ease"), "out")
            self.remove_pill(p)
            self.layout(glide=False)
            return
        body.addAnimation_forKey_(self.group([
            basic("opacity", 1, 0, .2, "easeIn"),
            basic("transform", CATransform3DIdentity, self.pill_off(-4, .96), .2, "easeIn")], .2), "out")

        def gone():
            self.remove_pill(p)
            self.layout(glide=True)
        later(.2, gone)

    def remove_pill(self, p):
        if p["timer"] is not None:
            p["timer"].invalidate()
            p["timer"] = None
        p["slot"].removeFromSuperlayer()
        if p in self.pills:
            self.pills.remove(p)

    def layout(self, glide=True, new=None):
        """Stack the pills under the status pill; neighbours glide to their new slots (FLIP, 260 ms)."""
        y = REPLIES_Y
        for p in self.pills:
            slot = p["slot"]
            old = slot.position().y
            with quiet():
                slot.setPosition_((W / 2, y))
            if glide and not self.rm and p is not new and p.get("placed") and abs(old - y) > .5:
                slot.addAnimation_forKey_(basic("position.y", old, y, .26, "glide"), "glide")
            p["placed"] = True
            y += p["h"] + PILL_GAP


__all__ = ["EVERYWHERE", "Orb", "OrbView"]
