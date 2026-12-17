"""The agent's layer over one display (orb-motion SPEC.md §1, §2, §7, §9): the agent cursor with its
ghost trail, the click ring, the edge glow while it acts, and the pen (hand-drawn circles, arrows,
labels) plus the planner's text notes. A borderless, click-through window; Core Animation only.

Coordinates in: global CG points (top-left of the main display). They map to the overlay's flipped
view through the screen frame given at creation.
"""

from __future__ import annotations

import math

from AppKit import (
    NSBackingStoreBuffered,
    NSColor,
    NSFont,
    NSFontDescriptorSystemDesignRounded,
    NSFontWeightBold,
    NSMakeRect,
    NSScreen,
    NSStatusWindowLevel,
    NSTextAlignmentLeft,
    NSView,
    NSWindow,
    NSWindowStyleMaskBorderless,
)
from Foundation import NSValue
from Quartz import (
    CAAnimationGroup,
    CAKeyframeAnimation,
    CALayer,
    CATextLayer,
    CATransform3DMakeRotation,
    CATransform3DMakeScale,
    CATransform3DScale,
    CATransform3DTranslate,
    CGColorCreateSRGB,
    CGPathAddLineToPoint,
    CGPathAddQuadCurveToPoint,
    CGPathCloseSubpath,
    CGPathCreateMutable,
    CGPathMoveToPoint,
    kCAFillRuleEvenOdd,
)

from .orb import (
    DARK,
    EVERYWHERE,
    LIGHT,
    ORB,
    SCREEN_GAP,
    basic,
    cg,
    circle_path,
    curve,
    fade,
    frames,
    is_dark,
    later,
    layer,
    measure,
    quiet,
    radial,
    reduce_motion_on,
    run,
    shape,
    text_attrs,
)

ARROW = [(2, 2), (2, 18.5), (6.4, 14.4), (9.4, 21), (12.2, 19.8), (9.3, 13.4), (15, 13.4)]
HOT = (2, 2)
CURSOR_W, CURSOR_H = 18, 23
GHOSTS = 7
WINDOW_BG = {LIGHT: "#FFFFFF", DARK: "#262433"}
NOTE_COLORS = {"red": "#FF3B30", "красный": "#FF3B30", "blue": "#007AFF", "green": "#34C759",
               "yellow": "#FFCC00", "white": "#FFFFFF", "violet": "#8B6CFF"}


def ease_travel(u: float) -> float:
    """cubic-bezier(.65,0,.35,1) as the mockup computes it: easeInOutCubic."""
    return 4 * u * u * u if u < .5 else 1 - (-2 * u + 2) ** 3 / 2


def travel_ms(dist: float) -> float:
    """SPEC §7: clamp(320 + 0.45·distance, 380, 900) ms."""
    return max(380.0, min(900.0, 320 + 0.45 * dist))


def group(anims, dur):
    g = CAAnimationGroup.animation()
    g.setAnimations_(anims)
    g.setDuration_(dur)
    return g


class FxView(NSView):
    def isFlipped(self):
        return True

    def hitTest_(self, _point):
        return None  # never takes a click

    def viewDidChangeEffectiveAppearance(self):
        owner = getattr(self, "owner", None)
        if owner is not None:
            owner.set_dark(is_dark(self))


class Fx:
    """Full-screen, click-through overlay for one display (main thread only)."""

    def __init__(self, screen_frame, reduce_motion=None, main_height=None) -> None:
        f = screen_frame
        if isinstance(f, tuple):
            f = NSMakeRect(f[0][0], f[0][1], f[1][0], f[1][1])
        self.frame = f
        self.main_height = main_height
        self.window = NSWindow.alloc().initWithContentRect_styleMask_backing_defer_(
            f, NSWindowStyleMaskBorderless, NSBackingStoreBuffered, False)
        self.window.setOpaque_(False)
        self.window.setBackgroundColor_(NSColor.clearColor())
        self.window.setIgnoresMouseEvents_(True)
        self.window.setHasShadow_(False)
        self.window.setLevel_(NSStatusWindowLevel)
        self.window.setCollectionBehavior_(EVERYWHERE)
        self.window.setReleasedWhenClosed_(False)
        w, h = f.size.width, f.size.height
        self.size = (w, h)
        self.view = FxView.alloc().initWithFrame_(NSMakeRect(0, 0, w, h))
        root = self.root = CALayer.layer()
        root.setGeometryFlipped_(True)
        self.view.setLayer_(root)
        self.view.setWantsLayer_(True)
        self.window.setContentView_(self.view)
        self.rm = reduce_motion_on() if reduce_motion is None else bool(reduce_motion)
        self.theme = DARK if is_dark(self.view) else LIGHT
        # Where the orb is (its centre, local points): the cursor appears 34 pt below it (+6 x).
        self.home = (w / 2, SCREEN_GAP + ORB / 2)
        self.visible = False
        self.pos = self.home
        with quiet():
            self.build()
        self.view.owner = self

    # ---------------------------------------------------------------- building
    def build(self):
        w, h = self.size
        t = self.theme
        root = self.root
        # Edge glow: inset line + inner glow (26 pt, violet .42) + wide glow (80 pt, pink .24).
        self.edge_layer = layer(((0, 0), (w, h)), root, opacity=0, masksToBounds=True)
        self.edge_breath = layer(((0, 0), (w, h)), self.edge_layer)
        frame_path = CGPathCreateMutable()
        for i, (x, y) in enumerate(((-200, -200), (-200, h + 200), (w + 200, h + 200), (w + 200, -200))):
            (CGPathMoveToPoint if i == 0 else CGPathAddLineToPoint)(frame_path, None, x, y)
        CGPathCloseSubpath(frame_path)
        for i, (x, y) in enumerate(((0, 0), (w, 0), (w, h), (0, h))):
            (CGPathMoveToPoint if i == 0 else CGPathAddLineToPoint)(frame_path, None, x, y)
        CGPathCloseSubpath(frame_path)
        self.edge_wide = shape(((0, 0), (w, h)), self.edge_breath, frame_path, None, cg("m3", 1), 0,
                               fillRule=kCAFillRuleEvenOdd, shadowPath=frame_path, shadowColor=cg("m3"),
                               shadowOpacity=.24, shadowRadius=44.0, shadowOffset=(0, 0))
        self.edge_inner = shape(((0, 0), (w, h)), self.edge_breath, frame_path, None, cg("agent", 1, t), 0,
                                fillRule=kCAFillRuleEvenOdd, shadowPath=frame_path, shadowColor=cg("agent", 1, t),
                                shadowOpacity=.42, shadowRadius=14.5, shadowOffset=(0, 0))
        self.edge_line = layer(((0, 0), (w, h)), self.edge_breath, borderWidth=1.5, borderColor=cg("agent", .65, t))
        self.pen_layer = layer(((0, 0), (w, h)), root)
        self.notes_layer = layer(((0, 0), (w, h)), root)
        self.clicks = layer(((0, 0), (w, h)), root)
        self.trail = []
        for j in range(GHOSTS):
            g = radial(((0, 0), (16, 16)), root, [cg("agent", .6, t), cg("agent", 0, t)], [0, .99])
            g.setOpacity_(0)
            g.setTransform_(CATransform3DMakeScale(1 - .09 * j, 1 - .09 * j, 1))
            self.trail.append(g)
        arrow = CGPathCreateMutable()
        for i, (x, y) in enumerate(ARROW):
            (CGPathMoveToPoint if i == 0 else CGPathAddLineToPoint)(arrow, None, x, y)
        CGPathCloseSubpath(arrow)
        self.cursor = layer(((0, 0), (CURSOR_W, CURSOR_H)), root, opacity=0)
        self.cursor.setAnchorPoint_((HOT[0] / CURSOR_W, HOT[1] / CURSOR_H))
        self.cursor_shape = shape(((0, 0), (CURSOR_W, CURSOR_H)), self.cursor, arrow, cg("#FFFFFF"), cg("m2"), 1.6,
                                  shadowColor=CGColorCreateSRGB(30 / 255, 10 / 255, 80 / 255, 1), shadowOpacity=.35,
                                  shadowRadius=1.5, shadowOffset=(0, -2))
        self.place(self.home)

    def set_dark(self, dark: bool) -> None:
        theme = DARK if dark else LIGHT
        if theme == self.theme:
            return
        self.theme = theme
        with quiet():
            self.edge_inner.setFillColor_(cg("agent", 1, theme))
            self.edge_inner.setShadowColor_(cg("agent", 1, theme))
            self.edge_line.setBorderColor_(cg("agent", .65, theme))
            for g in self.trail:
                g.setColors_([cg("agent", .6, theme), cg("agent", 0, theme)])

    def show(self) -> None:
        self.window.orderFrontRegardless()

    def hide(self) -> None:
        self.window.orderOut_(None)

    # ---------------------------------------------------------------- coordinates
    def local(self, gx, gy):
        """Global CG point (top-left origin of the main display) → this overlay's flipped view."""
        main_h = self.main_height
        if main_h is None:
            screens = NSScreen.screens()
            main_h = screens[0].frame().size.height if screens else self.frame.size.height
        top = main_h - (self.frame.origin.y + self.frame.size.height)
        return (gx - self.frame.origin.x, gy - top)

    def home_at(self, gx, gy) -> None:
        """The orb's centre (global): where the cursor comes from."""
        self.home = self.local(gx, gy)

    def place(self, p):
        with quiet():
            self.cursor.setPosition_(p)
        self.pos = p

    # ---------------------------------------------------------------- cursor (SPEC §7)
    def cursor_to(self, gx, gy) -> float:
        """Fly the agent cursor to a global point; returns the seconds until it arrives."""
        p = self.local(gx, gy)
        delay = 0.0
        if not self.visible:
            self.visible = True
            self.place((self.home[0] + 6, self.home[1] + 34))
            if self.rm:
                self.place(p)
                with quiet():
                    self.cursor.setOpacity_(1)
                run(self.cursor, "appear", basic("opacity", 0, 1, .15, "ease"), delay=.22)
                return .22
            fade(self.cursor, "opacity", 1, .22, "ease", name="appear")
            delay = .15
        if self.rm:
            with quiet():
                self.cursor.setOpacity_(0)
            self.place(p)
            with quiet():
                self.cursor.setOpacity_(1)
            run(self.cursor, "appear", basic("opacity", 0, 1, .15, "ease"), delay=.22)
            return .22
        pres = self.cursor.presentationLayer()
        a = tuple(pres.position()) if pres is not None and delay == 0 else self.pos
        d = math.hypot(p[0] - a[0], p[1] - a[1])
        if d < .5:
            self.place(p)
            return delay
        dur = travel_ms(d) / 1000
        nx, ny = -(p[1] - a[1]) / d, (p[0] - a[0]) / d
        bend = d * .12
        c = ((a[0] + p[0]) / 2 + nx * bend, (a[1] + p[1]) / 2 + ny * bend)
        path = CGPathCreateMutable()
        CGPathMoveToPoint(path, None, *a)
        CGPathAddQuadCurveToPoint(path, None, c[0], c[1], p[0], p[1])
        self.place(p)
        mv = CAKeyframeAnimation.animationWithKeyPath_("position")
        mv.setPath_(path)
        mv.setDuration_(dur)
        mv.setTimingFunction_(curve("travel"))
        run(self.cursor, "travel", mv, delay=delay)
        self.ghost_trail(a, c, p, dur, delay)
        return delay + dur

    def ghost_trail(self, a, c, p, dur, delay):
        """Ghost j follows the cursor (3j+2) frames late; it fades with its distance to the cursor."""

        def at(u):
            e = ease_travel(min(1.0, max(0.0, u)))
            m = 1 - e
            return (m * m * a[0] + 2 * m * e * c[0] + e * e * p[0], m * m * a[1] + 2 * m * e * c[1] + e * e * p[1])

        for j, g in enumerate(self.trail):
            lag = (3 * j + 2) / 60
            total = dur + lag
            n = 24
            times = [i / n for i in range(n + 1)]
            pos, alpha = [], []
            for tt in times:
                s = tt * total
                cur, gh = at(s / dur), at((s - lag) / dur)
                pos.append(gh)
                dist = math.hypot(gh[0] - cur[0], gh[1] - cur[1])
                alpha.append(min(1.0, dist / 18) * .55 * (1 - j / GHOSTS))
            with quiet():
                g.setPosition_(p)
                g.setOpacity_(0)
            mv = CAKeyframeAnimation.animationWithKeyPath_("position")
            mv.setValues_([objc_point(q) for q in pos])
            mv.setKeyTimes_(times)
            op = CAKeyframeAnimation.animationWithKeyPath_("opacity")
            op.setValues_(alpha)
            op.setKeyTimes_(times)
            run(g, "trail", group([mv, op], total), delay=delay)

    def press(self, gx, gy) -> bool:
        """The click: cursor press (240 ms) and the click ring, at the same frame as orb.click_sync()."""
        p = self.local(gx, gy)
        if not self.visible:
            self.visible = True
            with quiet():
                self.cursor.setOpacity_(1)
        self.place(p)
        ring = layer(((p[0] - 18, p[1] - 18), (36, 36)), self.clicks)
        disc = shape(((0, 0), (36, 36)), ring, circle_path(18, 18, 18), None, cg("agent", 1, self.theme), 0)
        line = shape(((0, 0), (36, 36)), ring, circle_path(18, 18, 17), cg("agent", 1, self.theme), None, 2)
        if self.rm:
            with quiet():
                disc.setOpacity_(0)
                line.setOpacity_(.8)
            later(.4, ring.removeFromSuperlayer)
            return True
        with quiet():
            disc.setOpacity_(0)
            line.setOpacity_(0)
        run(line, "ring", group([basic("transform.scale", .35, 1.7, .52, "burst"),
                                 basic("opacity", .95, 0, .52, "burst")], .52))
        run(disc, "fill", group([basic("transform.scale", .2, .9, .32, "easeOut"),
                                 basic("opacity", .45, 0, .32, "easeOut")], .32))
        run(self.cursor, "press", frames("transform.scale", [1, .8, 1], [0, .4, 1], .24, "pop"))
        later(.56, ring.removeFromSuperlayer)
        return True

    def cursor_hide(self) -> None:
        """The cursor fades where it is (220 ms)."""
        self.visible = False
        fade(self.cursor, "opacity", 0, .15 if self.rm else .22, "ease", name="appear")

    # ---------------------------------------------------------------- edge glow (SPEC §7)
    def edge(self, on: bool) -> None:
        """The screen edge glows while the agent acts (fade 450 ms, breathing 2.4 s)."""
        fade(self.edge_layer, "opacity", 1 if on else 0, .15 if self.rm else .45, "ease")
        if on and not self.rm:
            run(self.edge_breath, "breathe", frames("opacity", [1, .55, 1], [0, .5, 1], 2.4, repeat=True))
        elif not on:
            later(.45, lambda: self.edge_layer.opacity() == 0 and self.edge_breath.removeAnimationForKey_("breathe"))

    # ---------------------------------------------------------------- pen (SPEC §1, §7)
    def ink(self):
        return cg("ink", 1, self.theme)

    def stroke(self, path, begin=0.0):
        lay = shape(((0, 0), self.size), self.pen_layer, path, self.ink(), None, 2.6)
        if self.rm:
            run(lay, "draw", basic("opacity", 0, 1, .15, "ease"))
        else:
            with quiet():
                lay.setStrokeEnd_(1)
            run(lay, "draw", basic("strokeEnd", 0, 1, .45, "pen"), delay=begin)
        return lay

    def pen_circle(self, x, y, w, h, seed=None):
        """A hand-drawn ellipse round the rect (global, top-left x, y): 52 segments, overlapping its start."""
        cx, cy = self.local(x + w / 2, y + h / 2)
        rx, ry = w / 2 + 12, h / 2 + 9
        seed = (hash((x, y, w, h)) % 600) / 100 if seed is None else seed
        path = CGPathCreateMutable()
        for i in range(53):
            prog = i / 52
            a = -2.5 + (2 * math.pi + .55) * prog
            k = 1 + .05 * math.sin(3 * a + seed) + .025 * prog
            (CGPathMoveToPoint if i == 0 else CGPathAddLineToPoint)(path, None, cx + rx * k * math.cos(a),
                                                                    cy + ry * k * math.sin(a))
        return self.stroke(path)

    def pen_arrow(self, frm, to):
        """A curved arrow from the label to the target edge (draws at 380 ms, the head at 560 ms)."""
        sx, sy = self.local(*frm)
        ex, ey = self.local(*to)
        mx, my = (sx + ex) / 2, sy - 14
        path = CGPathCreateMutable()
        CGPathMoveToPoint(path, None, sx, sy)
        CGPathAddQuadCurveToPoint(path, None, mx, my, ex, ey)
        ang = math.atan2(ey - my, ex - mx)
        head = CGPathCreateMutable()
        CGPathMoveToPoint(head, None, ex - 9 * math.cos(ang + .5), ey - 9 * math.sin(ang + .5))
        CGPathAddLineToPoint(head, None, ex, ey)
        CGPathAddLineToPoint(head, None, ex - 9 * math.cos(ang - .5), ey - 9 * math.sin(ang - .5))
        return self.stroke(path, .38), self.stroke(head, .56)

    def label_layer(self, x, y, text, color, size, rounded=True):
        font = NSFont.systemFontOfSize_weight_(size, NSFontWeightBold)
        if rounded:
            desc = font.fontDescriptor().fontDescriptorWithDesign_(NSFontDescriptorSystemDesignRounded)
            if desc is not None:
                font = NSFont.fontWithDescriptor_size_(desc, size) or font
        attrs = text_attrs(size, color=NSColor.colorWithCGColor_(color), align=NSTextAlignmentLeft, font=font)
        s, tw, th = measure(text, attrs)
        halo = cg(WINDOW_BG[self.theme])
        box = layer(((x, y), (tw + 4, th)), None, shadowColor=halo, shadowOpacity=1.0, shadowRadius=3.0,
                    shadowOffset=(0, 0))
        txt = CATextLayer.layer()
        txt.setContentsScale_(2.0)
        txt.setFrame_(((0, 0), (tw + 4, th)))
        txt.setString_(s)
        txt.setShadowColor_(halo)
        txt.setShadowOpacity_(1.0)
        txt.setShadowRadius_(1.5)
        txt.setShadowOffset_((0, 0))
        box.addSublayer_(txt)
        return box

    def pen_label(self, x, y, text):
        """Ink text (rounded bold 16, −4°) with a window-coloured halo; pops in after 300 ms."""
        lx, ly = self.local(x, y)
        box = self.label_layer(lx, ly, text, self.ink(), 16)
        box.setAnchorPoint_((0, .5))
        box.setPosition_((lx, ly + box.bounds().size.height / 2))
        rest = CATransform3DMakeRotation(math.radians(-4), 0, 0, 1)
        box.setTransform_(rest)
        self.pen_layer.addSublayer_(box)
        if self.rm:
            run(box, "in", basic("opacity", 0, 1, .15, "ease"))
            return box
        start = CATransform3DScale(CATransform3DTranslate(rest, 0, 5, 0), .9, .9, 1)
        run(box, "in", group([basic("opacity", 0, 1, .3, "springOut"),
                              basic("transform", start, rest, .3, "springOut")], .3), delay=.3)
        return box

    def pen_clear(self) -> None:
        """Every stroke and label fades out (250 ms), then goes."""
        kids = list(self.pen_layer.sublayers() or [])
        for k in kids:
            fade(k, "opacity", 0, .15 if self.rm else .25, "ease", name="clear")
        later(.26, lambda: [k.removeFromSuperlayer() for k in kids])

    # ---------------------------------------------------------------- planner notes
    def text(self, gx, gy, text, color="violet", size=16) -> None:
        """The planner's note on the screen (colour name, size) until clear_text()."""
        x, y = self.local(gx, gy)
        c = color if isinstance(color, str) and color.startswith("#") else NOTE_COLORS.get(color)
        col = cg(c) if c else (cg("#000000") if self.theme == LIGHT else cg("#FFFFFF")) if color == "black" \
            else cg("agent", 1, self.theme)
        box = self.label_layer(x, y, text, col, float(size), rounded=False)
        self.notes_layer.addSublayer_(box)
        run(box, "in", basic("opacity", 0, 1, .15, "ease"))
        return box

    def clear_text(self) -> None:
        for k in list(self.notes_layer.sublayers() or []):
            k.removeFromSuperlayer()


def objc_point(p):
    return NSValue.valueWithPoint_(p)


__all__ = ["Fx", "travel_ms", "ease_travel"]
