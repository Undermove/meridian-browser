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
