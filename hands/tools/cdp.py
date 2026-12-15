"""A headless Chromium tab as a source + actuator, for tests that never touch the real screen."""

from __future__ import annotations

import base64
import io
import itertools
import json
import os
import subprocess
import tempfile
import time
import urllib.request

from PIL import Image
from websockets.sync.client import connect

HEADLESS = os.path.expanduser(
    "~/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell")


class Tab:
    def __init__(self, width=1280, height=800, port=9335):
        self.w, self.h = width, height
        self.profile = tempfile.mkdtemp(prefix="hands-cdp-")
        self.proc = subprocess.Popen([HEADLESS, f"--remote-debugging-port={port}", f"--user-data-dir={self.profile}",
                                      f"--window-size={width},{height}", "--hide-scrollbars", "about:blank"],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list") as r:
                    pages = [p for p in json.load(r) if p["type"] == "page"]
                if pages:
                    break
            except OSError:
                pass
            time.sleep(0.2)
        self.ws = connect(pages[0]["webSocketDebuggerUrl"], max_size=64 << 20)
        self.ids = itertools.count(1)
        self.call("Emulation.setDeviceMetricsOverride", width=width, height=height, deviceScaleFactor=1, mobile=False)
        self.call("Page.enable")

    def call(self, method, **params):
        n = next(self.ids)
        self.ws.send(json.dumps({"id": n, "method": method, "params": params}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == n:
                if "error" in m:
                    raise RuntimeError(f"{method}: {m['error']}")
                return m["result"]

    def eval(self, expr):
        return self.call("Runtime.evaluate", expression=expr, returnByValue=True)["result"].get("value")

    def goto(self, url):
        self.call("Page.navigate", url=url)
        time.sleep(0.6)

    def close(self):
        try:
            self.ws.close()
        finally:
            self.proc.terminate()

    # Source
    def grab(self) -> Image.Image:
        data = self.call("Page.captureScreenshot", format="png")["data"]
        return Image.open(io.BytesIO(base64.b64decode(data))).convert("RGB")


class TabActuator:
    def __init__(self, tab: Tab):
        self.tab = tab
        self.buttons = 0

    def _m(self, kind, x, y, **kw):
        self.tab.call("Input.dispatchMouseEvent", type=kind, x=x, y=y, buttons=self.buttons, **kw)

    def move(self, x, y, buttons):
        self._m("mouseMoved", x, y, button="left" if "left" in buttons else "none")

    def press(self, x, y, button, clicks):
        self.buttons |= 1 if button == "left" else 2
        self._m("mousePressed", x, y, button=button, clickCount=clicks)

    def release(self, x, y, button, clicks):
        self.buttons &= ~(1 if button == "left" else 2)
        self._m("mouseReleased", x, y, button=button, clickCount=clicks)

    def scroll(self, x, y, ticks):
        self.tab.call("Input.dispatchMouseEvent", type="mouseWheel", x=x, y=y, deltaX=0, deltaY=-100 * ticks)

    def type_text(self, text):
        self.tab.call("Input.insertText", text=text)

    def keys(self, names):
        key = names[-1]
        named = {"enter": ("Enter", 13), "tab": ("Tab", 9), "escape": ("Escape", 27), "backspace": ("Backspace", 8)}
        k, code = named.get(key.lower(), (key, ord(key.upper()[0])))
        for kind in ("keyDown", "keyUp"):
            self.tab.call("Input.dispatchKeyEvent", type=kind, key=k, windowsVirtualKeyCode=code)
