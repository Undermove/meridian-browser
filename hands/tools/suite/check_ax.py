"""Accessibility-only check of native_chat.py: no screen input at all, no window on the real screen.

Run it from an Accessibility-trusted process (the trusted helper), with the hands venv python:

    /private/tmp/claude-501/s/902852283113/scratchpad/spacedive/owner-profile/hands/venv/bin/python -I check_ax.py

It starts native_chat.py (an off-screen, never-activated AppKit window), then only uses AXUIElement calls on that
pid: set the search field to "C# Short", select the «C# Short Posts Chat» row, set the message field's AXValue,
AXPress «Emoji» and «Thumbs up», AXPress «Send», AXPress «Cancel» in the sheet. It asserts through the
state JSON that the chat opened, the text and emoji are in the input, the confirmation appeared and nothing was
sent, and prints each step's time in ms. Exit code 0 = all good. The app is stopped at the end (state file
deleted + terminate).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from ApplicationServices import (AXIsProcessTrusted, AXUIElementCopyAttributeValue, AXUIElementCreateApplication,
                                 AXUIElementPerformAction, AXUIElementSetAttributeValue, kAXErrorSuccess)

HERE = Path(__file__).resolve().parent
TARGET_CHAT = "C# Short Posts Chat"
TEXT = "Hello from AX "


def attr(el, name):
    err, v = AXUIElementCopyAttributeValue(el, name, None)
    return v if err == kAXErrorSuccess else None


def label(el):
    return " | ".join(str(x) for x in (attr(el, "AXTitle"), attr(el, "AXDescription"), attr(el, "AXLabel")) if x)


def walk(el, depth=0, max_depth=12):
    yield el
    if depth >= max_depth:
        return
    for c in attr(el, "AXChildren") or []:
        yield from walk(c, depth + 1, max_depth)


def find(root, pred, timeout=3.0):
    end = time.monotonic() + timeout
    while True:
        for el in walk(root):
            try:
                if pred(el):
                    return el
            except Exception:
                pass
        if time.monotonic() > end:
            return None
        time.sleep(0.05)


def texts(el):
    out = set()
    for d in walk(el, max_depth=4):
        for a in ("AXValue", "AXTitle", "AXDescription"):
            v = attr(d, a)
            if isinstance(v, str) and v:
                out.add(v)
    return out


def role(el):
    return attr(el, "AXRole")


def is_named(el, r, name):
    return role(el) == r and name in (attr(el, "AXTitle"), attr(el, "AXDescription"))


class Run:
    def __init__(self, state_path):
        self.state_path = state_path
        self.ok = True
        self.rows = []

    def state(self):
        try:
            return json.loads(Path(self.state_path).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def wait_state(self, pred, timeout=3.0):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            s = self.state()
            if s and pred(s):
                return s
            time.sleep(0.02)
        return self.state()

    def step(self, name, fn, check=None):
        t = time.perf_counter()
        try:
            res = fn()
            err = None
        except Exception as e:  # noqa: BLE001
            res, err = None, f"{type(e).__name__}: {e}"
        s = self.wait_state(check) if check and err is None else self.state()
        ms = (time.perf_counter() - t) * 1000
        good = err is None and (check is None or check(s))
        self.ok &= good
        print(f"{'ok  ' if good else 'FAIL'} {ms:7.1f} ms  {name}" + ("" if good else f"  ({err or json.dumps(s, ensure_ascii=False)})"),
              flush=True)
        return res


def must(el, what):
    if el is None:
        raise LookupError(f"not found: {what}")
    return el


def ax_ok(err, what):
    if err != kAXErrorSuccess:
        raise RuntimeError(f"{what}: AX error {err}")


def main():
    if not AXIsProcessTrusted():
        sys.exit("This process is not Accessibility-trusted: run it under the trusted helper (see the header).")
    python = sys.executable
    state_path = os.path.join(tempfile.mkdtemp(prefix="native-chat-"), "state.json")
    proc = subprocess.Popen([python, "-I", str(HERE / "native_chat.py"), state_path])
    r = Run(state_path)
    try:
        t0 = time.perf_counter()
        r.wait_state(lambda s: s.get("pid") == proc.pid, timeout=10)
        print(f"     {(time.perf_counter() - t0) * 1000:7.1f} ms  start native_chat.py (pid {proc.pid})", flush=True)
        app = AXUIElementCreateApplication(proc.pid)
        win = r.step("find the window", lambda: must(find(app, lambda e: role(e) == "AXWindow", timeout=5), "window"))
        if win is None:
            raise SystemExit(1)

        def search():
            f = must(find(win, lambda e: role(e) == "AXTextField" and (attr(e, "AXSubrole") == "AXSearchField"
                                                                         or attr(e, "AXDescription") == "Search chats")),
                     "search field")
            ax_ok(AXUIElementSetAttributeValue(f, "AXValue", "C# Short"), "set search")
        r.step('search "C# Short"', search, lambda s: s.get("visible") == [TARGET_CHAT])

        def open_row():
            row = must(find(win, lambda e: role(e) == "AXRow" and TARGET_CHAT in texts(e)), f"row {TARGET_CHAT}")
            if AXUIElementSetAttributeValue(row, "AXSelected", True) == kAXErrorSuccess:
                return "AXSelected"
            table = must(find(win, lambda e: role(e) in ("AXTable", "AXOutline")), "table")
            if AXUIElementSetAttributeValue(table, "AXSelectedRows", [row]) == kAXErrorSuccess:
                return "AXSelectedRows"
            ax_ok(AXUIElementPerformAction(row, "AXPress"), "press row")
            return "AXPress"
        how = r.step(f"open «{TARGET_CHAT}»", open_row, lambda s: s.get("chat") == TARGET_CHAT)
        print(f"               (via {how})")

        def type_text():
            f = must(find(win, lambda e: role(e) == "AXTextField" and attr(e, "AXDescription") == "Message"), "message field")
            ax_ok(AXUIElementSetAttributeValue(f, "AXValue", TEXT), "set message")
        r.step("set the message text", type_text, lambda s: s.get("input") == TEXT)

        r.step("press Emoji", lambda: ax_ok(AXUIElementPerformAction(
            must(find(win, lambda e: is_named(e, "AXButton", "Emoji")), "Emoji button"), "AXPress"), "press Emoji"),
            lambda s: s.get("emojiOpen") is True)
        r.step("press Thumbs up", lambda: ax_ok(AXUIElementPerformAction(
            must(find(win, lambda e: is_named(e, "AXButton", "Thumbs up")), "Thumbs up"), "AXPress"), "press emoji"),
            lambda s: s.get("input") == TEXT + "👍")
        r.step("press Send", lambda: ax_ok(AXUIElementPerformAction(
            must(find(win, lambda e: is_named(e, "AXButton", "Send")), "Send"), "AXPress"), "press Send"),  # no sheet yet
            lambda s: s.get("confirmOpen") is True)

        def cancel():
            sheet = must(find(win, lambda e: role(e) == "AXSheet"), "sheet")
            ax_ok(AXUIElementPerformAction(must(find(sheet, lambda e: is_named(e, "AXButton", "Cancel")), "Cancel"),
                                           "AXPress"), "press Cancel")
        r.step("press Cancel in the sheet", cancel, lambda s: s.get("confirmOpen") is False)

        s = r.state()
        final = (s.get("chat") == TARGET_CHAT and s.get("input") == TEXT + "👍" and s.get("sent") == []
                 and s.get("confirmOpen") is False)
        r.ok &= final
        print(("ok  " if final else "FAIL") + "             final: chat opened, text + emoji in the input, nothing sent",
              json.dumps(s, ensure_ascii=False), flush=True)
    finally:
        try:
            os.remove(state_path)
        except OSError:
            pass
        try:
            proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            proc.terminate()
    print("ALL OK" if r.ok else "FAILURES")
    sys.exit(0 if r.ok else 1)


if __name__ == "__main__":
    main()
