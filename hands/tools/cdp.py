"""A headless Chromium tab as a source + actuator, for tests that never touch the real screen."""

from __future__ import annotations

import base64
import io
import glob
import itertools
import json
import os
import subprocess
import tempfile
import time
import urllib.request

from PIL import Image
from websockets.sync.client import connect

HEADLESS = os.environ.get("HANDS_HEADLESS") or next(iter(sorted(glob.glob(os.path.expanduser(
    "~/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell")),
    reverse=True)), "chrome-headless-shell")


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
        """Keys as a browser gets them: arrows, Return, Escape, Tab, Backspace, Space and letters, with
        ⌘/⌃/⌥/⇧ (CDP modifiers: Alt=1, Ctrl=2, Meta=4, Shift=8)."""
        mods = {"alt": 1, "option": 1, "ctrl": 2, "control": 2, "cmd": 4, "command": 4, "meta": 4, "shift": 8}
        m = sum(mods[n.lower()] for n in names[:-1] if n.lower() in mods)
        key = names[-1]
        named = {"enter": ("Enter", 13), "return": ("Enter", 13), "tab": ("Tab", 9), "escape": ("Escape", 27),
                 "esc": ("Escape", 27), "backspace": ("Backspace", 8), "delete": ("Backspace", 8), "space": (" ", 32),
                 "left": ("ArrowLeft", 37), "up": ("ArrowUp", 38), "right": ("ArrowRight", 39), "down": ("ArrowDown", 40),
                 "home": ("Home", 36), "end": ("End", 35)}
        k, code = named.get(key.lower(), (key, ord(key.upper()[0])))
        code_name = {"ArrowLeft": "ArrowLeft", "ArrowUp": "ArrowUp", "ArrowRight": "ArrowRight", "ArrowDown": "ArrowDown",
                     "Enter": "Enter", "Escape": "Escape", "Tab": "Tab", "Backspace": "Backspace", " ": "Space"}.get(k, f"Key{k.upper()}" if len(k) == 1 and k.isalpha() else k)
        for kind in ("keyDown", "keyUp"):
            params = dict(type=kind, key=k, code=code_name, windowsVirtualKeyCode=code, nativeVirtualKeyCode=code, modifiers=m)
            if kind == "keyDown" and k == "Enter":
                params["text"] = "\r"
            self.tab.call("Input.dispatchKeyEvent", **params)


class TabAX:
    """The headless tab's accessibility tree as the same Snapshot the real Mac gives (ids, roles,
    labels, frames in page pixels): the suite's stand-in for macOS Accessibility."""

    ROLES = {"button", "link", "textbox", "searchbox", "combobox", "option", "listitem", "menuitem", "checkbox",
             "radio", "tab", "heading", "cell", "row", "textField", "TextField", "StaticText"}

    def __init__(self, tab: Tab):
        self.tab = tab

    def snapshot(self, limit=150):
        from meridian_hands.ax import Snapshot

        self.tab.call("Accessibility.enable")
        nodes = self.tab.call("Accessibility.getFullAXTree").get("nodes", [])
        items, n = {}, 0
        for nd in nodes:
            role = (nd.get("role") or {}).get("value", "")
            name = (nd.get("name") or {}).get("value", "")
            if nd.get("ignored") or role not in self.ROLES or not name or not nd.get("backendDOMNodeId"):
                continue
            try:
                box = self.tab.call("DOM.getBoxModel", backendNodeId=nd["backendDOMNodeId"])["model"]["border"]
            except Exception:  # noqa: BLE001
                continue
            xs, ys = box[0::2], box[1::2]
            fr = (min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))
            if fr[2] < 2 or fr[3] < 2:
                continue
            n += 1
            items[f"e{n}"] = {"role": role.capitalize(), "label": str(name)[:60], "frame": fr, "el": nd["backendDOMNodeId"]}
            if n >= limit:
                break
        title = self.tab.eval("document.title") or ""
        return Snapshot(items, title, "Browser")

    def act(self, snap, eid, do, value="", actuator=None, origin=(0.0, 0.0)):
        it = snap.items.get(eid)
        if it is None:
            return f"failed: no element {eid}"
        x, y, w, h = it["frame"]
        cx, cy = x + w / 2, y + h / 2
        if do == "set":
            self.tab.call("DOM.focus", backendNodeId=it["el"])
            self.tab.call("Input.insertText", text=value)
            return "set"
        actuator.move(cx, cy, frozenset())
        actuator.press(cx, cy, "left", 1)
        actuator.release(cx, cy, "left", 1)
        return "clicked" if do == "click" else "pressed"
