"""The orb (concept B «Глобус») and the agent overlay, headless: nothing is ever ordered front.

Every state and event is driven and the layer tree / added animations are checked. Each state is also
rendered offscreen (cacheDisplayInRect) to PNG, light and dark, with a contact sheet, for a visual check:
$MERIDIAN_ORB_SNAPSHOTS or the session scratchpad.
"""

import os
import sys
from pathlib import Path

import pytest

pytestmark = pytest.mark.skipif(sys.platform != "darwin", reason="AppKit")

SNAP_DIR = Path(os.environ.get("MERIDIAN_ORB_SNAPSHOTS", "/private/tmp/claude-501/s/902852283113/scratchpad/orb-motion/native"))
STATES = ["idle", "wake", "listening", "thinking", "acting", "confirm", "done", "error", "stopped"]


@pytest.fixture(scope="module", autouse=True)
def app():
    from AppKit import NSApplication

    return NSApplication.sharedApplication()


def make_orb(**kw):
    from meridian_hands.orb import Orb

    clicks, stops = [], []
    orb = Orb(lambda option: clicks.append(option), on_stop=lambda: stops.append(1), **kw)
    orb.clicks, orb.stops = clicks, stops
    return orb


def keys(layer):
    return set(layer.animationKeys() or [])


def spin_runloop(seconds):
    from Foundation import NSDate, NSRunLoop

    NSRunLoop.currentRunLoop().runUntilDate_(NSDate.dateWithTimeIntervalSinceNow_(seconds))


def drive(orb, state):
    """Put the orb in a spec state through the public API (as ui.py would)."""
    if state == "idle":
        orb.set("idle", "Space Dive")
    elif state == "wake":
        orb.set("idle", "")
        orb.set("listen", "Слушаю")
    elif state == "listening":
        orb.set("listen", "Слушаю")
        orb.target = 0.8
        for i in range(40):
            orb.frame(i / 60)
    elif state == "thinking":
        orb.set("work", "Думаю")
    elif state == "acting":
        orb.acting(True)
        orb.set("work", "Делаю")
    elif state == "confirm":
        orb.set("idle", "Нужны вы")
    elif state == "done":
        orb.done()
    elif state == "error":
        orb.error()
    elif state == "stopped":
        orb.set("listen", "Остановлено")


# ---------------------------------------------------------------------------- the panel and the tree
def test_panel_is_a_hidden_nonactivating_borderless_panel_on_every_space():
    from AppKit import NSWindowStyleMaskBorderless, NSWindowStyleMaskNonactivatingPanel

    from meridian_hands.orb import EVERYWHERE

    orb = make_orb(reduce_motion=False)
    assert EVERYWHERE == (1 << 0) | (1 << 4) | (1 << 8) | (1 << 6)
    assert orb.panel.collectionBehavior() == EVERYWHERE
    assert orb.panel.styleMask() & NSWindowStyleMaskNonactivatingPanel
    assert orb.panel.styleMask() == NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel
    assert not orb.panel.isVisible()
    assert orb.view.state == "idle"


def test_layer_tree_mirrors_the_mockup():
    orb = make_orb(reduce_motion=False)
    mark = orb.mark.sublayers()
    for part in (orb.glow, orb.amber_glow, orb.emits, orb.burst_ring, orb.attn_ring, orb.core):
        assert part in mark
    assert list(orb.core.sublayers()) == [orb.sphere_shadow, orb.sphere, orb.mers, orb.glyph]
    assert list(orb.sphere.sublayers()) == [orb.tint_ask, orb.spec, orb.rim, orb.tint_err, orb.tint_stop]
    assert list(orb.mers.sublayers()) == [*orb.mer, orb.eq]
    assert orb.aim.sublayers()[0] is orb.arc and orb.sun_offset.sublayers()[0] is orb.dot
    assert orb.mark.transform().m11 == pytest.approx(44 / 48)
    assert orb.status.opacity() == 0  # idle: the pill hides


def test_hit_target_is_the_orb():
    from meridian_hands.orb import ORB, OX, TOP

    orb = make_orb(reduce_motion=False)
    v = orb.view
    def hit(x, y):  # hitTest_ takes the superview's (window frame view's) coordinates
        return v.hitTest_(v.convertPoint_toView_((x, y), v.superview()))

    assert hit(OX + ORB / 2, TOP + ORB / 2) is v
    assert hit(OX + 2, TOP + 2) is None  # outside the circle
    assert hit(5, 5) is None


# ---------------------------------------------------------------------------- states
def test_idle_breathes():
    orb = make_orb(reduce_motion=False)
    drive(orb, "idle")
    assert orb.state == "idle"
    assert "breathe" in keys(orb.core) and "breathe" in keys(orb.glow) and "drift" in keys(orb.spec)
    assert not orb.status_visible


def test_wake_pops_and_listens():
    orb = make_orb(reduce_motion=False)
    drive(orb, "wake")
    assert orb.state == "listening" and orb.view.state == "listen"
    assert "once.pop" in keys(orb.core)
    assert "once.burst" in keys(orb.burst_ring)
    assert "once.flash" in keys(orb.glow)
    assert orb.status_text == "Слушаю" and orb.status_visible
    assert "pulse" in keys(orb.status_dot)
    assert "breathe" not in keys(orb.core)


def test_voice_level_attack_release_and_emit_rings():
    orb = make_orb(reduce_motion=False)
    orb.set("listen", "Слушаю")
    orb.level, orb.target = 0.0, 1.0
    orb.frame(0)
    assert orb.level == pytest.approx(0.45)  # attack
    orb.target = None  # silence: 0.04 + 0.03·sin(2.1t)
    orb.level = 1.0
    orb.frame(0.0)
    assert orb.level == pytest.approx(1.0 + (0.04 - 1.0) * 0.14)  # release
    for ring in list(orb.emits.sublayers() or []):
        ring.removeFromSuperlayer()
    orb.level, orb.prev_level, orb.last_emit, orb.target = 0.0, 0.0, 0.0, 1.0
    for i in range(6):
        orb.frame(i / 60)
    assert len(orb.emits.sublayers() or []) == 1  # crossed .55 once
    ring = orb.emits.sublayers()[0]
    assert "once.emit" in keys(ring)
    assert orb.core.valueForKeyPath_("transform.scale") > 1.05
    assert orb.arc.valueForKeyPath_("transform.translation.y") < -1.5
    assert orb.glow.opacity() > 0.8


def test_tick_feeds_the_level():
    orb = make_orb(reduce_motion=False)
    orb.set("listen", "Слушаю")
    orb.tick(0.5)
    assert orb.target == pytest.approx(0.75)
    assert orb.level > 0


def test_thinking_turns_the_meridians():
    orb = make_orb(reduce_motion=False)
    drive(orb, "thinking")
    assert orb.state == "thinking" and orb.view.state == "work"
    assert all("spin" in keys(m) for m in orb.mer)
    assert orb.mer[0].animationForKey_("spin").duration() == pytest.approx(2.4)
    assert orb.mers.opacity() == 1 and orb.glyph.opacity() == pytest.approx(0.22)
    assert orb.glow.opacity() == pytest.approx(0.5)
    assert orb.status_text == "Думаю" and orb.stop_btn.isHidden()


def test_work_maps_to_thinking_or_acting():
    orb = make_orb(reduce_motion=False)
    orb.set("work", "Работаю")
    assert orb.state == "thinking"
    orb.acting(True)
    assert orb.state == "acting" and orb.status_text == "Работаю"  # the caller's words stay
    orb.set("work", "Понял")
    assert orb.state == "thinking"  # «Понял» / «Думаю» always think
    orb.set("work", "Открываю Почту")
    assert orb.state == "acting" and orb.status_text == "Открываю Почту"
    orb.acting(False)
    assert orb.state == "thinking"


def test_acting_spins_fast_shows_stop_and_squashes_on_click():
    orb = make_orb(reduce_motion=False)
    drive(orb, "acting")
    assert orb.state == "acting"
    assert orb.mer[1].animationForKey_("spin").duration() == pytest.approx(1.1)
    assert orb.glyph.opacity() == pytest.approx(0.5) and orb.glow.opacity() == pytest.approx(0.6)
    assert not orb.stop_btn.isHidden() and orb.view.stop_rect is not None
    orb.click_sync()
    assert "once.squash" in keys(orb.core) and "once.burst" in keys(orb.burst_ring)
    assert orb.burst_ring.animationForKey_("once.burst").duration() == pytest.approx(0.48)


def test_stop_button_calls_on_stop():
    from AppKit import NSEvent, NSEventTypeLeftMouseDown

    orb = make_orb(reduce_motion=False)
    drive(orb, "acting")
    x, y, w, h = orb.view.stop_rect
    # the view is flipped; the event wants window (bottom-left) coordinates
    from meridian_hands.orb import H

    ev = NSEvent.mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure_(
        NSEventTypeLeftMouseDown, (x + w / 2, H - (y + h / 2)), 0, 0, orb.panel.windowNumber(), None, 0, 1, 1)
    orb.view.mouseDown_(ev)
    assert orb.stops == [1] and orb.clicks == []
    from meridian_hands.orb import ORB, OX, TOP

    ev = NSEvent.mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure_(
        NSEventTypeLeftMouseDown, (OX + ORB / 2, H - (TOP + ORB / 2)), 0, 0, orb.panel.windowNumber(), None, 0, 1, 1)
    orb.view.mouseDown_(ev)
    assert orb.clicks == [False]


def test_confirm_bobs_with_amber():
    orb = make_orb(reduce_motion=False)
    drive(orb, "confirm")
    assert orb.state == "confirm"
    assert "bob" in keys(orb.core) and "attn" in keys(orb.attn_ring)
    assert orb.tint_ask.opacity() == pytest.approx(0.15) and orb.dot_amb.opacity() == 1
    assert orb.amber_glow.opacity() == pytest.approx(0.55) and orb.glow.opacity() == 0
    assert orb.status_text == "Нужны вы" and not orb.stop_btn.isHidden()


def test_done_resolves_and_returns_to_idle():
    orb = make_orb(reduce_motion=False)
    drive(orb, "thinking")
    orb.set("done", "Готово")
    assert orb.state == "done"
    assert "once.arcBack" in keys(orb.glyph) and "once.resolve" in keys(orb.core)
    assert "once.doneGlow" in keys(orb.glow) and "once.burst" in keys(orb.burst_ring)
    assert orb.mers.opacity() == 0 and orb.glyph.opacity() == 1
    assert "breathe" not in keys(orb.core)
    orb.done_until = 0
    orb.tick()
    assert orb.state == "idle" and orb.view.state == "idle"


def test_error_shakes_red():
    orb = make_orb(reduce_motion=False)
    drive(orb, "error")
    assert "once.shake" in keys(orb.core)
    assert orb.tint_err.opacity() == pytest.approx(0.42) and orb.glow.opacity() == 0
    assert orb.status_text == "Не вышло"


def test_stopped_shrinks_grey():
    orb = make_orb(reduce_motion=False)
    drive(orb, "stopped")
    assert orb.state == "stopped"
    assert orb.core.transform().m11 == pytest.approx(0.9)
    assert orb.tint_stop.opacity() == pytest.approx(0.62) and orb.glow.opacity() == 0
    assert "pulse" not in keys(orb.status_dot)


def test_idle_with_a_note_keeps_the_pill():
    orb = make_orb(reduce_motion=False)
    orb.set("idle", "Голос ещё готовится")
    assert orb.state == "idle" and orb.status_visible and orb.status_dot.isHidden()


# ---------------------------------------------------------------------------- pills
def test_reply_pills_stack_newest_first_max_three():
    orb = make_orb(reduce_motion=False)
    for t in ("один", "два", "три"):
        orb.say(t)
    first_y = orb.pills[0]["slot"].position().y  # «три», on top before «четыре»
    orb.say("четыре")
    assert [p["text"] for p in orb.pills] == ["четыре", "три", "два"]
    assert "in" in keys(orb.pills[0]["body"])
    assert "glide" in keys(orb.pills[1]["slot"])  # neighbours glide to their new slots
    assert orb.pills[1]["slot"].position().y > first_y
    assert all(p["slot"].superlayer() is not None for p in orb.pills)


def test_live_transcript_updates_in_place_with_lifetimes():
    orb = make_orb(reduce_motion=False)
    orb.say("Открываю Почту")
    assert orb.pills[0]["ttl"] == pytest.approx(3.6)
    orb.say("«напиши…", accent=True)
    orb.say("«напиши Андрею»", accent=True, replace_last=True)
    assert len(orb.pills) == 2 and orb.pills[0]["text"] == "«напиши Андрею»" and orb.pills[0]["ttl"] == pytest.approx(2.6)
    orb.say("Отправить Андрею? Скажите «да»")
    assert orb.pills[0]["ttl"] == pytest.approx(3.8)
    orb.say("Отправлено")
    assert orb.pills[0]["ttl"] == pytest.approx(2.6)


def test_pill_out_then_removed():
    orb = make_orb(reduce_motion=False)
    orb.say("раз")
    orb.say("два")
    gone = orb.pills[1]
    orb.drop(gone)
    assert "out" in keys(gone["body"])
    spin_runloop(0.35)
    assert gone not in orb.pills and gone["slot"].superlayer() is None
    assert len(orb.pills) == 1


def test_status_pill_in_and_text_change():
    orb = make_orb(reduce_motion=False)
    orb.set("listen", "Слушаю")
    assert {"in.opacity", "in.transform"} <= keys(orb.status)
    orb.set("work", "Думаю")
    assert "labIn" in keys(orb.status_label)
    orb.set("idle", "")
    assert "out" in keys(orb.status) and orb.status.opacity() == 0


def test_dark_theme_recolours_pills():
    from Quartz import CGColorGetAlpha

    orb = make_orb(reduce_motion=False)
    orb.set("listen", "Слушаю")
    orb.say("привет")
    assert CGColorGetAlpha(orb.status.backgroundColor()) == pytest.approx(0.88)
    orb.set_dark(True)
    assert orb.theme == "dark"
    assert CGColorGetAlpha(orb.status.backgroundColor()) == pytest.approx(0.90)
    assert orb.pills[0]["body"].borderWidth() == pytest.approx(0.5)
    assert orb.status.borderWidth() == pytest.approx(0.5)


# ---------------------------------------------------------------------------- reduced motion
def test_reduced_motion_is_still_poses():
    orb = make_orb(reduce_motion=True)
    drive(orb, "idle")
    assert "breathe" not in keys(orb.core)
    drive(orb, "thinking")
    assert not any("spin" in keys(m) for m in orb.mer)
    from Quartz import CGPathGetBoundingBox

    widths = [CGPathGetBoundingBox(m.path()).size.width for m in orb.mer]
    assert widths[0] == pytest.approx(32.7, abs=0.2) and widths[2] < widths[1] < widths[0]  # 0/60/120°
    drive(orb, "confirm")
    assert "attn" not in keys(orb.attn_ring) and orb.attn_ring.opacity() == pytest.approx(0.85)
    assert orb.attn_ring.transform().m11 == pytest.approx(1.15)
    drive(orb, "listening")
    assert orb.glow.opacity() == pytest.approx(0.75)
    assert orb.core.transform().m11 == pytest.approx(1.0)  # no waveform
    orb.say("раз")
    anim = orb.pills[0]["body"].animationForKey_("in")
    assert anim.keyPath() == "opacity" and anim.duration() == pytest.approx(0.15)
    orb.click_sync()
    assert "once.squash" not in keys(orb.core)


# ---------------------------------------------------------------------------- the overlay
def make_fx(**kw):
    from meridian_hands.fx import Fx

    return Fx(((0, 0), (720, 450)), main_height=450, **kw)


def test_fx_window_is_click_through_and_hidden():
    from meridian_hands.orb import EVERYWHERE

    fx = make_fx(reduce_motion=False)
    assert fx.window.ignoresMouseEvents() and not fx.window.isVisible()
    assert fx.window.collectionBehavior() == EVERYWHERE
    assert fx.view.hitTest_((10, 10)) is None


def test_fx_global_to_local():
    from meridian_hands.fx import Fx

    fx = Fx(((1440, 100), (1280, 800)), main_height=900, reduce_motion=False)
    assert fx.local(1500, 50) == (60, 50)
    fx2 = Fx(((0, 0), (1440, 900)), main_height=900, reduce_motion=False)
    assert fx2.local(100, 200) == (100, 200)


def test_travel_duration_formula():
    from meridian_hands.fx import ease_travel, travel_ms

    assert travel_ms(0) == 380 and travel_ms(2000) == 900
    assert travel_ms(400) == pytest.approx(500)
    assert ease_travel(0) == 0 and ease_travel(1) == 1 and ease_travel(0.5) == pytest.approx(0.5)


def test_fx_cursor_travel_trail_press_hide():
    fx = make_fx(reduce_motion=False)
    t = fx.cursor_to(500, 300)
    assert 0.15 + 0.38 <= t <= 0.15 + 0.9
    assert "travel" in keys(fx.cursor) and fx.cursor.opacity() == 1
    assert all("trail" in keys(g) for g in fx.trail) and len(fx.trail) == 7
    assert tuple(fx.cursor.position()) == (500, 300)
    assert fx.press(500, 300) is True
    assert "press" in keys(fx.cursor)
    ring = fx.clicks.sublayers()[-1]
    disc, line = ring.sublayers()
    assert "ring" in keys(line) and "fill" in keys(disc)
    assert line.animationForKey_("ring").duration() == pytest.approx(0.52)
    fx.cursor_hide()
    assert fx.cursor.opacity() == 0 and not fx.visible
    spin_runloop(0.65)
    assert not (fx.clicks.sublayers() or [])


def test_fx_edge_and_pen():
    fx = make_fx(reduce_motion=False)
    fx.edge(True)
    assert fx.edge_layer.opacity() == 1 and "breathe" in keys(fx.edge_breath)
    circle = fx.pen_circle(100, 100, 120, 30)
    assert "draw" in keys(circle) and circle.animationForKey_("draw").keyPath() == "strokeEnd"
    body, head = fx.pen_arrow((300, 80), (232, 112))
    assert body.animationForKey_("draw").beginTime() > 0 and "draw" in keys(head)
    label = fx.pen_label(310, 60, "кому: Андрей")
    assert "in" in keys(label)
    assert len(fx.pen_layer.sublayers()) == 4
    fx.pen_clear()
    spin_runloop(0.35)
    assert not (fx.pen_layer.sublayers() or [])
    fx.text(40, 40, "Нажми сюда", "red", 18)
    assert len(fx.notes_layer.sublayers()) == 1
    fx.clear_text()
    assert not (fx.notes_layer.sublayers() or [])
    fx.edge(False)
    assert fx.edge_layer.opacity() == 0


def test_fx_reduced_motion():
    fx = make_fx(reduce_motion=True)
    assert fx.cursor_to(400, 300) == pytest.approx(0.22)
    assert "travel" not in keys(fx.cursor) and not any("trail" in keys(g) for g in fx.trail)
    fx.press(400, 300)
    line = fx.clicks.sublayers()[-1].sublayers()[1]
    assert not keys(line) and line.opacity() == pytest.approx(0.8)
    fx.edge(True)
    assert "breathe" not in keys(fx.edge_breath)
    stroke = fx.pen_circle(10, 10, 50, 20)
    assert stroke.animationForKey_("draw").keyPath() == "opacity"


# ---------------------------------------------------------------------------- snapshots + contact sheet
def render(view, path, rect=None, bg=None, scale=2):
    from AppKit import NSBitmapImageFileTypePNG, NSBitmapImageRep, NSDeviceRGBColorSpace
    from Quartz import CGColorCreateSRGB

    rect = rect or view.bounds()
    root = view.layer()
    old = root.backgroundColor()
    if bg:
        root.setBackgroundColor_(CGColorCreateSRGB(*bg, 1))
    rep = NSBitmapImageRep.alloc().initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel_(
        None, int(rect.size.width * scale), int(rect.size.height * scale), 8, 4, True, False, NSDeviceRGBColorSpace, 0, 0)
    rep.setSize_(rect.size)
    view.cacheDisplayInRect_toBitmapImageRep_(rect, rep)
    root.setBackgroundColor_(old)
    data = rep.representationUsingType_properties_(NSBitmapImageFileTypePNG, {})
    assert data.writeToFile_atomically_(str(path), True)
    return path


WALL = {"light": (0.90, 0.87, 0.93), "dark": (0.08, 0.075, 0.125)}


def test_snapshots_and_contact_sheet():
    from AppKit import NSAppearance, NSAppearanceNameAqua, NSAppearanceNameDarkAqua, NSMakeRect
    from PIL import Image, ImageDraw

    from meridian_hands.orb import W

    SNAP_DIR.mkdir(parents=True, exist_ok=True)
    tiles = {}
    for theme in ("light", "dark"):
        for rm in (False, True):
            for state in STATES:
                orb = make_orb(reduce_motion=rm)
                orb.view.setAppearance_(NSAppearance.appearanceNamed_(NSAppearanceNameDarkAqua if theme == "dark" else NSAppearanceNameAqua))
                orb.set_dark(theme == "dark")
                drive(orb, state)
                if state == "listening":
                    orb.say("«Напиши Андрею, что созвон переносится на пятницу»", accent=True)
                elif state == "thinking":
                    orb.say("Открываю Почту")
                elif state == "confirm":
                    orb.say("Отправить Андрею? Скажите «да»")
                elif state == "done":
                    orb.say("Отправлено")
                name = f"orb_{theme}_{'rm_' if rm else ''}{state}.png"
                render(orb.view, SNAP_DIR / name, NSMakeRect((W - 330) / 2, 0, 330, 190), WALL[theme])
                tiles[(theme, rm, state)] = SNAP_DIR / name
    # the overlay: edge glow, the cursor after a click, a pen circle + arrow + label, a note
    for theme in ("light", "dark"):
        fx = make_fx(reduce_motion=True)  # still poses: what a frame shows once things land
        fx.view.setAppearance_(NSAppearance.appearanceNamed_(NSAppearanceNameDarkAqua if theme == "dark" else NSAppearanceNameAqua))
        fx.set_dark(theme == "dark")
        fx.edge(True)
        fx.cursor_to(300, 240)
        fx.press(300, 240)
        fx.pen_circle(380, 150, 90, 26)
        fx.pen_arrow((560, 110), (492, 158))
        fx.pen_label(566, 92, "Отправить?")
        fx.text(40, 400, "заметка планировщика", "red", 16)
        render(fx.view, SNAP_DIR / f"fx_{theme}.png", None, WALL[theme], scale=1)

    # contact sheet: rows = theme × motion, columns = states
    tw, th, pad, head = 330, 190, 8, 26
    sheet = Image.new("RGB", (pad + len(STATES) * (tw + pad), head + 4 * (th + pad + 30) + 2 * (450 + pad) // 2 + pad), "white")
    draw = ImageDraw.Draw(sheet)
    y = head
    for theme in ("light", "dark"):
        for rm in (False, True):
            draw.text((pad, y - 14), f"{theme}{' · reduced motion' if rm else ''}", fill="black")
            for i, state in enumerate(STATES):
                im = Image.open(tiles[(theme, rm, state)]).convert("RGB").resize((tw, th))
                x = pad + i * (tw + pad)
                sheet.paste(im, (x, y))
                draw.text((x + 4, y + th + 2), state, fill="black")
            y += th + pad + 30
    for i, theme in enumerate(("light", "dark")):
        im = Image.open(SNAP_DIR / f"fx_{theme}.png").convert("RGB")
        sheet.paste(im.resize((int(720 * 0.62), int(450 * 0.62))), (pad + i * (int(720 * 0.62) + pad), y))
    out = SNAP_DIR / "contact_sheet.png"
    sheet.save(out)
    assert out.stat().st_size > 50_000
    # sanity: the sphere is drawn (violet-ish pixel at the orb centre in light idle)
    idle = Image.open(tiles[("light", False, "idle")]).convert("RGB")
    r, g, b = idle.getpixel((idle.width // 2, int((24 + 22) * idle.height / 190)))
    assert b > r and b > g
