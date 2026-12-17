"""Text by reference on a real TextEdit, in a NEW UNTITLED document only (never a file): select a word,
bold it (menu by name), replace a line, move a stanza; then TextEdit quits without saving.
Skipped when TextEdit is already running (never the person's). Aborts on any human input (this check
sends no input events at all: everything goes through Accessibility). Needs Accessibility (run under
the Space Dive helper). A TextEdit window shows for a few seconds: run only on a GO.
usage: python -I check_text_edit.py --visible"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import ApplicationServices as AS  # noqa: E402
import Quartz  # noqa: E402
from AppKit import NSRunningApplication, NSWorkspace, NSWorkspaceOpenConfiguration  # noqa: E402
from Foundation import NSDate, NSRunLoop  # noqa: E402

from meridian_hands import ax  # noqa: E402

POEM = ("Я помню чудное мгновенье:\nПередо мной явилась ты,\nКак мимолетное виденье,\nКак гений чистой красоты.\n\n"
        "В томленьях грусти безнадежной,\nВ тревогах шумной суеты,\nЗвучал мне долго голос нежный\nИ снились милые черты.\n")
STANZA = "В томленьях грусти безнадежной,\nВ тревогах шумной суеты,\nЗвучал мне долго голос нежный\nИ снились милые черты."
BUNDLE = "com.apple.TextEdit"
STARTED = time.monotonic()


class HumanInput(Exception):
    pass


def idle_s():
    return Quartz.CGEventSourceSecondsSinceLastEventType(Quartz.kCGEventSourceStateHIDSystemState, Quartz.kCGAnyInputEventType)


def spin_quiet(s):
    NSRunLoop.currentRunLoop().runUntilDate_(NSDate.dateWithTimeIntervalSinceNow_(s))


def spin(s):
    end = time.monotonic() + s
    while time.monotonic() < end:
        NSRunLoop.currentRunLoop().runUntilDate_(NSDate.dateWithTimeIntervalSinceNow_(0.05))
        if idle_s() < time.monotonic() - STARTED:
            raise HumanInput()


def main():
    if "--visible" not in sys.argv:
        print("SKIP: needs --visible (a TextEdit window shows): only on a GO")
        return 0
    if NSRunningApplication.runningApplicationsWithBundleIdentifier_(BUNDLE):
        print("SKIP: TextEdit is already running (the person's)")
        return 0
    if not AS.AXIsProcessTrusted():
        print("SKIP: no Accessibility here")
        return 0
    rows, ok_all = [], True

    def step(name, fn, check):
        nonlocal ok_all
        t = time.perf_counter()
        try:
            out = fn()
            ok = bool(check(out))
        except HumanInput:
            raise
        except Exception as e:  # noqa: BLE001
            out, ok = f"error: {e}", False
        ms = round((time.perf_counter() - t) * 1000)
        rows.append((name, "ok" if ok else "fail", ms, str(out)[:90]))
        ok_all &= ok
        spin(0.15)
        return out

    ws = NSWorkspace.sharedWorkspace()
    cfg = NSWorkspaceOpenConfiguration.configuration()
    activate = "--activate" in sys.argv  # menu commands need the key window: TextEdit in front (only on a GO)
    before = ws.frontmostApplication()
    cfg.setActivates_(activate)
    cfg.setAddsToRecentItems_(False)
    ws.openApplicationAtURL_configuration_completionHandler_(ws.URLForApplicationWithBundleIdentifier_(BUNDLE), cfg, None)
    try:
        pid = None
        for _ in range(100):
            spin(0.1)
            apps = NSRunningApplication.runningApplicationsWithBundleIdentifier_(BUNDLE)
            if apps:
                pid = apps[0].processIdentifier()
                break
        app_el = AS.AXUIElementCreateApplication(pid)
        for _ in range(100):
            spin(0.1)
            if apps[0].isFinishedLaunching() and ax._attr(app_el, "AXMenuBar") is not None:
                break
        spin(1.0)
        if activate:
            apps[0].activateWithOptions_(0)
            spin(0.5)
        step("new untitled document (File › New)", lambda: ax.press_menu(["File", "New"], app_el), lambda r: r.startswith("pressed"))
        area = None
        for _ in range(80):
            spin(0.1)
            focused = ax._attr(app_el, "AXFocusedWindow")  # a window of an app not activated isn't in AXWindows
            for w in (ax._attr(app_el, "AXWindows") or []) + ([focused] if focused is not None else []):
                if ax._attr(w, "AXDocument") or ax._attr(w, "AXSubrole") != "AXStandardWindow":
                    continue  # only our new untitled document (no file behind it), never the open panel
                for e in ax.walk(w, time.monotonic() + 0.5):
                    if ax._attr(e, "AXRole") == "AXTextArea":
                        area = e
            if area is not None:
                break
        if area is None:
            cg = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionAll, Quartz.kCGNullWindowID)
            print("cg windows of pid:", [(w.get("kCGWindowLayer"), w.get("kCGWindowIsOnscreen"), dict(w.get("kCGWindowBounds")))
                                         for w in cg if w.get("kCGWindowOwnerPID") == pid])
            print("ax children:", [(ax._attr(k, "AXRole"), ax._attr(k, "AXTitle")) for k in ax._attr(app_el, "AXChildren") or []],
                  "focused window:", ax._attr(app_el, "AXFocusedWindow"))
            print("windows:", [(ax._attr(w, "AXTitle"), ax._attr(w, "AXSubrole"), ax._attr(w, "AXDocument"))
                               for w in ax._attr(app_el, "AXWindows") or []])
        assert area is not None, "no untitled document appeared"
        step("put the poem in (AXValue)", lambda: AS.AXUIElementSetAttributeValue(area, "AXValue", POEM),
             lambda r: r == 0 and "чудное" in (ax._attr(area, "AXValue") or ""))
        step("select «чудное мгновенье»", lambda: ax.select_text("чудное мгновенье", el=area),
             lambda r: ax.get_range(area) == (8, 16))
        step("bold (Format › Font › Bold)", lambda: ax.press_menu(["Format", "Font", "Bold"], app_el),
             lambda r: r.startswith("pressed") and is_bold(area, 8, 16))
        print("font of «чудное мгновенье» after Bold:", font_at(area, 8, 16), "| before it was Helvetica")
        step("select line «Передо мной явилась ты»", lambda: ax.select_text("Передо мной явилась ты", el=area),
             lambda r: r.startswith("selected"))
        step("replace the line", lambda: ax.replace_selection("Передо мной возникла ты", el=area),
             lambda r: "возникла ты," in (ax._attr(area, "AXValue") or "") and "явилась" not in (ax._attr(area, "AXValue") or ""))
        step("select the 2nd stanza", lambda: ax.select_text(STANZA, el=area), lambda r: r.startswith("selected"))
        step("cut it", lambda: ax.replace_selection("", el=area), lambda r: "томленьях" not in (ax._attr(area, "AXValue") or ""))
        step("caret before «Я помню»", lambda: ax.place_caret(el=area, before="Я помню"), lambda r: r == "caret at 0")
        step("paste the stanza at the top", lambda: ax.replace_selection(STANZA + "\n\n", el=area),
             lambda r: (ax._attr(area, "AXValue") or "").startswith("В томленьях")
             and (ax._attr(area, "AXValue") or "").index("Я помню") > (ax._attr(area, "AXValue") or "").index("милые черты."))
        print("final text:\n" + (ax._attr(area, "AXValue") or ""))
    except HumanInput:
        print("ABORT: human input")
        ok_all = False
    except AssertionError as e:
        print("FAIL:", e)
        ok_all = False
    finally:
        for a in NSRunningApplication.runningApplicationsWithBundleIdentifier_(BUNDLE):
            a.forceTerminate()  # the untitled document is never saved
        if activate and before is not None and not before.isTerminated():
            spin_quiet(0.5)
            before.activateWithOptions_(0)  # focus back to the app that was in front
            print("focus back to:", before.localizedName())
    for r in rows:
        print(" → ".join(map(str, r[:3])), "|", r[3])
    print("PASS" if ok_all else "FAIL")
    return 0 if ok_all else 1


def font_at(area, loc, length):
    rng = AS.AXValueCreate(AS.kAXValueCFRangeType, (loc, length))
    err, s = AS.AXUIElementCopyParameterizedAttributeValue(area, "AXAttributedStringForRange", rng, None)
    if err != 0 or s is None:
        return {}
    f = s.attribute_atIndex_effectiveRange_("AXFont", 0, None)
    if isinstance(f, tuple):
        f = f[0]
    return {"AXFontName": f.get("AXFontName") if hasattr(f, "get") else str(f)} if f else {}


def raw_font(area):
    rng = AS.AXValueCreate(AS.kAXValueCFRangeType, (8, 16))
    err, s = AS.AXUIElementCopyParameterizedAttributeValue(area, "AXAttributedStringForRange", rng, None)
    return err, (s.attributesAtIndex_effectiveRange_(0, None) if s is not None else None)


def is_bold(area, loc, length):
    return "bold" in str(font_at(area, loc, length).get("AXFontName", "")).lower()


def is_bold_word(area, word):
    r = ax.find_range(ax._attr(area, "AXValue") or "", word)
    return r is not None and is_bold(area, *r)


if __name__ == "__main__":
    sys.exit(main())
