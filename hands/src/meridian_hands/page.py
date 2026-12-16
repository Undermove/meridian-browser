"""The front browser tab as text, through Meridian's own MCP bridge (`Meridian --mcp-bridge`): the same
local channel Claude Code uses. Read the page, and on canvas editors (Google Docs) find where each word
is drawn, so a selection can be made exactly instead of by guessing pixels.

Meridian's agent-access setting governs it (off/read/ask/full; JavaScript is the person's opt-in), and
the browser shows its usual activity bar and Stop while it is used. Nothing here types or clicks."""
import json
import logging
import os
import subprocess
import threading

log = logging.getLogger(__name__)

# Google Docs draws text on a canvas and mirrors it in an SVG layer for assistive tech: one <rect> per run
# of text, with its words in aria-label and its box in page coordinates.
DOCS_WORDS_JS = r"""
const out = [];
for (const r of document.querySelectorAll('.kix-canvas-tile-content svg rect[aria-label]')) {
  const b = r.getBoundingClientRect();
  if (b.width > 0) out.push({text: r.getAttribute('aria-label'), x: b.left, y: b.top, w: b.width, h: b.height});
}
return {runs: out, dpr: window.devicePixelRatio, inner: [window.innerWidth, window.innerHeight],
        screenX: window.screenX, screenY: window.screenY, outer: [window.outerWidth, window.outerHeight]};
"""


RPC_TIMEOUT_S = 4.0  # a page read through Meridian must not hold up the planner


class Bridge:
    """One `--mcp-bridge` process, started on first use, JSON-RPC over its stdin/stdout."""

    def __init__(self, binary: str, profile: str | None = None):
        self.binary, self.profile = binary, profile
        self.proc = None
        self.quiet_until = 0.0
        self.next_id = 1
        self.lock = threading.Lock()

    def _start(self):
        args = [self.binary, "--mcp-bridge"] + ([f"--user-data-dir={self.profile}"] if self.profile else [])
        self.proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                     text=True, bufsize=1)
        self._rpc("initialize", {"protocolVersion": "2025-06-18", "clientInfo": {"name": "space-dive", "version": "1"},
                                 "capabilities": {}}, timeout_s=10.0)

    def _rpc(self, method, params, timeout_s: float = RPC_TIMEOUT_S):
        import select  # noqa: PLC0415
        import time  # noqa: PLC0415

        rid = self.next_id
        self.next_id += 1
        self.proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": rid, "method": method, "params": params}) + "\n")
        self.proc.stdin.flush()
        deadline = time.monotonic() + timeout_s
        while True:
            left = deadline - time.monotonic()
            if left <= 0 or not select.select([self.proc.stdout], [], [], left)[0]:
                # Meridian holds calls ~20 s while «управляет человек»: don't make the planner wait for it.
                self.quiet_until = time.monotonic() + 120
                raise RuntimeError(f"the Meridian bridge didn't answer in {timeout_s:.0f} s")
            line = self.proc.stdout.readline()
            if not line:
                raise RuntimeError("the Meridian bridge closed")
            msg = json.loads(line)
            if msg.get("id") == rid:
                return msg

    def call(self, name: str, args: dict | None = None):
        import time  # noqa: PLC0415

        if time.monotonic() < self.quiet_until:
            raise RuntimeError("Meridian answered «управляет человек» a moment ago: not asking again yet")
        with self.lock:
            if self.proc is None or self.proc.poll() is not None:
                self._start()
            res = self._rpc("tools/call", {"name": name, "arguments": args or {}}).get("result", {})
        text = (res.get("content") or [{}])[0].get("text", "")
        if res.get("isError"):
            if "управляет человек" in text:
                # The person holds the browser (or Meridian thinks so): each call would wait 20 s.
                self.quiet_until = time.monotonic() + 120
            raise RuntimeError(text)
        try:
            return json.loads(text)
        except ValueError:
            return text

    def close(self):
        if self.proc is not None:
            self.proc.kill()
            self.proc = None


def meridian_binary(pid: int | None = None) -> str:
    """The Meridian that launched this sidecar (its parent), else the installed one."""
    pid = pid or os.getppid()
    try:
        exe = subprocess.run(["ps", "-o", "comm=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
        if exe.endswith("/Meridian"):
            return exe
    except OSError:
        pass
    return "/Applications/Meridian.app/Contents/MacOS/Meridian"


def docs_lines(result: dict) -> list[dict]:
    """Runs from DOCS_WORDS_JS grouped into visual lines (top to bottom), each with its text and box."""
    runs = sorted(result.get("runs", []), key=lambda r: (round(r["y"]), r["x"]))
    lines: list[dict] = []
    for r in runs:
        if lines and abs(lines[-1]["y"] - r["y"]) < max(3, r["h"] * 0.4):
            ln = lines[-1]
            ln["runs"].append(r)
            ln["text"] += r["text"]
            ln["w"] = r["x"] + r["w"] - ln["x"]
        else:
            lines.append({"text": r["text"], "x": r["x"], "y": r["y"], "w": r["w"], "h": r["h"], "runs": [r]})
    return lines


def word_box(lines: list[dict], words: str):
    """The page box (x, y, w, h) of `words` inside one line, by character share of the run it falls in."""
    from .ax import find_range  # noqa: PLC0415

    for ln in lines:
        for r in ln["runs"]:
            hit = find_range(r["text"], words)
            if hit and r["text"]:
                a, n = hit
                per = r["w"] / max(1, len(r["text"]))
                return r["x"] + a * per, r["y"], n * per, r["h"]
    return None


SELECTED_JS = r"""
const f = document.querySelector('.docs-texteventtarget-iframe');
const d = f && f.contentDocument;
return d ? (d.body.innerText || '') : null;
"""


def front_browser_process():
    """(binary, profile or None) of the frontmost app, if it is Meridian."""
    from AppKit import NSWorkspace  # noqa: PLC0415

    app = NSWorkspace.sharedWorkspace().frontmostApplication()
    if app is None or "Meridian" not in str(app.localizedName() or ""):
        return None
    pid = app.processIdentifier()
    args = subprocess.run(["ps", "-ww", "-o", "args=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    binary = str(app.executableURL().path()) if app.executableURL() else meridian_binary(pid)
    profile = None
    for part in args.split(" --"):
        if part.startswith("user-data-dir="):
            profile = part.split("=", 1)[1].strip()
    return binary, profile


_BRIDGES: dict = {}


def bridge_for_front():
    which = front_browser_process()
    if which is None:
        return None
    if which not in _BRIDGES:
        _BRIDGES[which] = Bridge(*which)
    return _BRIDGES[which]


def docs_text_lines(bridge=None) -> list[dict]:
    bridge = bridge or bridge_for_front()
    if bridge is None:
        return []
    res = bridge.call("run_javascript", {"code": DOCS_WORDS_JS})
    return docs_lines(res if isinstance(res, dict) else {})


def selected_text(bridge=None):
    bridge = bridge or bridge_for_front()
    return None if bridge is None else bridge.call("run_javascript", {"code": SELECTED_JS})
