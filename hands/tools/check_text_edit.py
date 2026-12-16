"""Text by reference on a real native app, hidden: TextEdit opens a throwaway poem with no window
shown (hides=True, activates=False), and the AX text tools select a word, bold it (menu by name),
replace a line and move a stanza. Skipped when TextEdit is already running (never the person's).
Needs Accessibility (run under the Space Dive helper). usage: python -I check_text_edit.py [--visible]
Hidden (the default) TextEdit creates no AX windows, so the real edit needs --visible (a TextEdit window
shows for a few seconds, behind the front app): only on a GO."""
import os
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import ApplicationServices as AS  # noqa: E402
from AppKit import NSURL, NSRunningApplication, NSWorkspace, NSWorkspaceOpenConfiguration  # noqa: E402
from Foundation import NSDate, NSRunLoop  # noqa: E402

from meridian_hands import ax  # noqa: E402

POEM = ("Я помню чудное мгновенье:\nПередо мной явилась ты,\nКак мимолетное виденье,\nКак гений чистой красоты.\n\n"
        "В томленьях грусти безнадежной,\nВ тревогах шумной суеты,\nЗвучал мне долго голос нежный\nИ снились милые черты.\n")
BUNDLE = "com.apple.TextEdit"


def spin(s):
    NSRunLoop.currentRunLoop().runUntilDate_(NSDate.dateWithTimeIntervalSinceNow_(s))


def main():
    if NSRunningApplication.runningApplicationsWithBundleIdentifier_(BUNDLE):
        print("SKIP: TextEdit is already running (the person's)")
        return 0
    if not AS.AXIsProcessTrusted():
        print("SKIP: no Accessibility here")
        return 0
    d = Path(tempfile.mkdtemp(prefix="sd-textedit-"))
    f = d / "Space Dive test poem.txt"
    f.write_text(POEM)
    ws = NSWorkspace.sharedWorkspace()
    cfg = NSWorkspaceOpenConfiguration.configuration()
    cfg.setActivates_(False)
    cfg.setHides_("--visible" not in sys.argv)  # hidden apps' windows aren't in AX: --visible only on a GO
    cfg.setAddsToRecentItems_(False)
    app_url = ws.URLForApplicationWithBundleIdentifier_(BUNDLE)
    ws.openURLs_withApplicationAtURL_configuration_completionHandler_([NSURL.fileURLWithPath_(str(f))], app_url, cfg, None)
    results, ok = {}, True
    try:
        pid = None
        for _ in range(60):
            spin(0.1)
            apps = NSRunningApplication.runningApplicationsWithBundleIdentifier_(BUNDLE)
            if apps:
                pid = apps[0].processIdentifier()
                break
        app_el = AS.AXUIElementCreateApplication(pid)
        for _ in range(30):
            spin(0.1)
            if ax._attr(app_el, "AXMenuBar") is not None:
                break
        if not (ax._attr(app_el, "AXWindows") or []):
            results["new"] = ax.press_menu(["File", "New"], app_el)  # a fresh untitled document
        area = None
        for _ in range(150):
            spin(0.1)
            for w in ax._attr(app_el, "AXWindows") or []:
                for e in ax.walk(w, time.monotonic() + 0.5):
                    if ax._attr(e, "AXRole") == "AXTextArea":
                        area = e
                        break
            if area is not None:
                if "чудное" not in (ax._attr(area, "AXValue") or ""):
                    AS.AXUIElementSetAttributeValue(area, "AXValue", POEM)
                    spin(0.2)
                if "чудное" in (ax._attr(area, "AXValue") or ""):
                    break
        if area is None:
            kids = ax._attr(app_el, "AXChildren") or []
            print("debug pid", pid, "windows", len(ax._attr(app_el, "AXWindows") or []),
                  "children", [ax._attr(k, "AXRole") for k in kids][:8], "hidden", ax._attr(app_el, "AXHidden"), results)
        assert area is not None, "no text area"

        # 1. select a word, bold it through the menu
        t = time.perf_counter()
        r = ax.select_text("чудное мгновенье", el=area)
        results["select"] = (r, ax.get_range(area), round((time.perf_counter() - t) * 1000))
        ok &= ax.get_range(area) == (8, 16)
        # TextEdit opens .txt as plain text: make it rich first (Format › Make Rich Text), then bold.
        results["rich"] = ax.press_menu(["Format", "Make Rich Text"], app_el)
        spin(0.5)
        ax.select_text("чудное мгновенье", el=area)
        results["bold"] = ax.press_menu(["Format", "Font", "Bold"], app_el)
        spin(0.3)
        rng = AS.AXValueCreate(AS.kAXValueCFRangeType, (8, 16))
        err, attributed = AS.AXUIElementCopyParameterizedAttributeValue(area, "AXAttributedStringForRange", rng, None)
        font = attributed.attribute_atIndex_effectiveRange_("AXFont", 0, None) if err == 0 and attributed else None
        results["font"] = dict(font) if font else None
        ok &= bool(font) and "bold" in str(font.get("AXFontName", "")).lower()

        # 2. replace a line
        ax.select_text("Передо мной явилась ты", el=area)
        results["replace"] = ax.replace_selection("Передо мной возникла ты", el=area)
        value = ax._attr(area, "AXValue")
        ok &= "Передо мной возникла ты," in value and "явилась" not in value

        # 3. move the second stanza to the top
        stanza = "В томленьях грусти безнадежной,\nВ тревогах шумной суеты,\nЗвучал мне долго голос нежный\nИ снились милые черты."
        ax.select_text(stanza, el=area)
        results["cut"] = ax.replace_selection("", el=area)
        results["caret"] = ax.place_caret(el=area, before="Я помню")
        results["paste"] = ax.replace_selection(stanza + "\n\n", el=area)
        value = ax._attr(area, "AXValue")
        ok &= value.startswith("В томленьях грусти") and value.index("Я помню") > value.index("милые черты")
        results["final"] = value
    finally:
        for a in NSRunningApplication.runningApplicationsWithBundleIdentifier_(BUNDLE):
            a.forceTerminate()  # the throwaway document is not saved
        for p in d.iterdir():
            p.unlink()
        d.rmdir()
    for k, v in results.items():
        print(k, ":", v)
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
