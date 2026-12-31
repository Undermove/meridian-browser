"""The real Mac: windows, per-window and per-display frames (ScreenCaptureKit), permissions.

Needs Screen Recording for frames and Accessibility for input; both are asked for
by the process macOS holds responsible (Meridian Agents), see `request()`.
"""

from __future__ import annotations

import threading

from PIL import Image

WAIT_S = 5.0


def _wait(start) -> tuple:
    done = threading.Event()
    box: dict = {}

    def handler(*args):
        box["args"] = args
        done.set()

    start(handler)
    if not done.wait(WAIT_S):
        raise TimeoutError("ScreenCaptureKit didn't answer")
    return box["args"]


_PREFLIGHT_LOCK = threading.Lock()


def permissions() -> dict:
    """What macOS allows now, without asking (preflight only: never a prompt).

    PyObjC resolves these lazily, and two threads resolving the same name at once can fail
    (KeyError in objc._lazyimport): one at a time."""
    with _PREFLIGHT_LOCK:
        import ApplicationServices as AS  # noqa: PLC0415
        import Quartz  # noqa: PLC0415

        return {"screen": bool(Quartz.CGPreflightScreenCaptureAccess()), "ax": bool(AS.AXIsProcessTrusted())}


def request(kind: str) -> bool:
    """Asks macOS, which also lists this app in System Settings (no "+" needed)."""
    if kind == "screen":
        import Quartz  # noqa: PLC0415

        return bool(Quartz.CGRequestScreenCaptureAccess())
    if kind == "ax":
        import ApplicationServices as AS  # noqa: PLC0415

        return bool(AS.AXIsProcessTrustedWithOptions({AS.kAXTrustedCheckOptionPrompt: True}))
    raise ValueError(kind)


def shareable():
    import ScreenCaptureKit as SCK  # noqa: PLC0415

    content, error = _wait(lambda h: SCK.SCShareableContent.getShareableContentExcludingDesktopWindows_onScreenWindowsOnly_completionHandler_(True, False, h))
    if content is None:
        raise PermissionError(f"no screen content (Screen Recording?): {error}")
    return content


def windows() -> list[dict]:
    out = []
    for w in shareable().windows():
        app = w.owningApplication()
        f = w.frame()
        if w.windowLayer() != 0 or f.size.width < 100 or f.size.height < 60 or app is None:
            continue
        out.append({"id": int(w.windowID()), "app": str(app.applicationName()), "bundle": str(app.bundleIdentifier()),
                    "pid": int(app.processID()), "title": str(w.title() or ""), "on_screen": bool(w.isOnScreen()),
                    "frame": [f.origin.x, f.origin.y, f.size.width, f.size.height]})
    return out


def _cg_to_pil(cg) -> Image.Image:
    import Quartz  # noqa: PLC0415

    w, h = Quartz.CGImageGetWidth(cg), Quartz.CGImageGetHeight(cg)
    row = Quartz.CGImageGetBytesPerRow(cg)
    data = Quartz.CGDataProviderCopyData(Quartz.CGImageGetDataProvider(cg))
    return Image.frombuffer("RGBA", (w, h), bytes(data), "raw", "BGRA", row, 1).convert("RGB")


class _Shot:
    def __init__(self, content_filter, width: float, height: float):
        import ScreenCaptureKit as SCK  # noqa: PLC0415

        self.SCK = SCK
        self.filter = content_filter
        cfg = SCK.SCStreamConfiguration.alloc().init()
        cfg.setWidth_(int(width))  # in points: the model's scale, half the pixels on Retina
        cfg.setHeight_(int(height))
        cfg.setShowsCursor_(False)  # the engine draws the agent's own pointer
        self.cfg = cfg

    def grab(self) -> Image.Image:
        cg, error = _wait(lambda h: self.SCK.SCScreenshotManager.captureImageWithFilter_configuration_completionHandler_(self.filter, self.cfg, h))
        if cg is None:
            raise RuntimeError(f"capture failed: {error}")
        return _cg_to_pil(cg)


class WindowSource(_Shot):
    """One window, even when it's behind other windows or on another Space (not minimised)."""

    def __init__(self, window_id: int):
        import ScreenCaptureKit as SCK  # noqa: PLC0415

        match = [w for w in shareable().windows() if int(w.windowID()) == window_id]
        if not match:
            raise LookupError(f"no window {window_id}")
        w = match[0]
        f = w.frame()
        self.origin = (f.origin.x, f.origin.y)
        self.pid = int(w.owningApplication().processID())
        self.window_id = window_id
        super().__init__(SCK.SCContentFilter.alloc().initWithDesktopIndependentWindow_(w), f.size.width, f.size.height)


class DisplaySource(_Shot):
    """A whole display without our own overlay windows (foreground mode)."""

    def __init__(self, display_index: int = 0, exclude_pid: int | None = None):
        import ScreenCaptureKit as SCK  # noqa: PLC0415

        content = shareable()
        d = content.displays()[display_index]
        mine = [w for w in content.windows() if exclude_pid and w.owningApplication()
                and int(w.owningApplication().processID()) == exclude_pid]
        f = d.frame()
        self.origin = (f.origin.x, f.origin.y)
        super().__init__(SCK.SCContentFilter.alloc().initWithDisplay_excludingWindows_(d, mine), f.size.width, f.size.height)


def displays() -> list[dict]:
    """Every active display: its index (for DisplaySource), name, frame in global points (origins
    can be negative), backing scale and whether it has the menu bar (where the Desktop icons are)."""
    import Quartz  # noqa: PLC0415
    from AppKit import NSScreen  # noqa: PLC0415

    names = {}
    for screen in NSScreen.screens():
        number = screen.deviceDescription().get("NSScreenNumber")
        if number is not None:
            names[int(number)] = str(screen.localizedName())
    main = Quartz.CGMainDisplayID()
    out = []
    for i, d in enumerate(shareable().displays()):
        did = int(d.displayID())
        f = d.frame()
        mode = Quartz.CGDisplayCopyDisplayMode(did)
        scale = (Quartz.CGDisplayModeGetPixelWidth(mode) / Quartz.CGDisplayModeGetWidth(mode)) if mode else 1.0
        out.append({"index": i, "id": did, "name": names.get(did, f"Display {did}"),
                    "x": f.origin.x, "y": f.origin.y, "width": f.size.width, "height": f.size.height,
                    "scale": scale, "main": did == main, "builtin": bool(Quartz.CGDisplayIsBuiltin(did))})
    return out


def display_at(x: float, y: float) -> int:
    """The index of the display holding the global point (x, y); the main one if none does."""
    found = displays()
    for d in found:
        if d["x"] <= x < d["x"] + d["width"] and d["y"] <= y < d["y"] + d["height"]:
            return d["index"]
    return next((d["index"] for d in found if d["main"]), 0)


def cursor() -> tuple[float, float]:
    import Quartz  # noqa: PLC0415

    p = Quartz.CGEventGetLocation(Quartz.CGEventCreate(None))
    return p.x, p.y


def active_space() -> int | None:
    """The current Space's id (SkyLight, private: None if it isn't there)."""
    import ctypes  # noqa: PLC0415

    try:
        sky = ctypes.CDLL("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight")
        sky.CGSMainConnectionID.restype = ctypes.c_int
        sky.CGSGetActiveSpace.restype = ctypes.c_uint64
        sky.CGSGetActiveSpace.argtypes = [ctypes.c_int]
        return int(sky.CGSGetActiveSpace(sky.CGSMainConnectionID()))
    except (OSError, AttributeError):
        return None


def space_hotkey(direction: str) -> tuple[int, int] | None:
    """The person's own "Move left/right a space" shortcut (symbolic hotkeys 79/81): keycode and
    flags exactly as macOS expects them; None when it's off."""
    return symbolic_hotkey(79 if direction == "left" else 81)


# macOS symbolic hotkey ids: what the person set (or the default) for these.
HOTKEYS = {"spotlight": 64, "mission control": 32, "app windows": 33, "show desktop": 36, "screenshot area": 30}


def symbolic_hotkey(hid: int) -> tuple[int, int] | None:
    """(keycode, flags) of a symbolic hotkey as the person has it; None when off or unset."""
    from Foundation import NSUserDefaults  # noqa: PLC0415

    domain = NSUserDefaults.standardUserDefaults().persistentDomainForName_("com.apple.symbolichotkeys") or {}
    entry = (domain.get("AppleSymbolicHotKeys") or {}).get(str(hid))
    if not entry or not entry.get("enabled"):
        return None
    params = (entry.get("value") or {}).get("parameters") or []
    if len(params) < 3:
        return None
    return int(params[1]), int(params[2])


def work_display() -> int:
    """The display the person works on: the one holding the front app's focused window (not the
    pointer, which may rest on the other screen); the pointer's display when there's no window."""
    try:
        import os  # noqa: PLC0415

        import ApplicationServices as AS  # noqa: PLC0415
        from AppKit import NSWorkspace  # noqa: PLC0415

        app = NSWorkspace.sharedWorkspace().frontmostApplication()
        if app is not None and app.processIdentifier() != os.getpid():
            el = AS.AXUIElementCreateApplication(app.processIdentifier())
            err, win = AS.AXUIElementCopyAttributeValue(el, "AXFocusedWindow", None)
            if err == 0 and win is not None:
                _, pos = AS.AXUIElementCopyAttributeValue(win, "AXPosition", None)
                _, size = AS.AXUIElementCopyAttributeValue(win, "AXSize", None)
                _, p = AS.AXValueGetValue(pos, AS.kAXValueCGPointType, None)
                _, sz = AS.AXValueGetValue(size, AS.kAXValueCGSizeType, None)
                return display_at(p.x + sz.width / 2, p.y + sz.height / 2)
    except Exception:  # noqa: BLE001
        pass
    return display_at(*cursor())


def volume_script(change) -> str:
    """The Mac's own sound: "off", "on", or so many percent up or down (which also unmutes)."""
    if change in ("off", "on"):
        return f"set volume output muted {'true' if change == 'off' else 'false'}"
    return (f"set volume output volume ((output volume of (get volume settings)) + ({int(change)}))\n"
            "set volume output muted false")


def set_volume(change) -> str:
    import subprocess  # noqa: PLC0415

    # Its own process: AppleScript inside this one belongs on the main thread, and a step runs on another.
    done = subprocess.run(["/usr/bin/osascript", "-e", volume_script(change)], capture_output=True, text=True, timeout=5)
    return f"failed: {done.stderr.strip()[:120]}" if done.returncode else "volume set"
