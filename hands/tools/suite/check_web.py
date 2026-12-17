"""Checks the web stand-ins in pages/ inside the headless shell from tools/cdp.py (no real screen, no network).

Drives each page with CDP Input events (mouse at element centres, insertText, key events) and asserts
on window.__state.

usage: python -I check_web.py [chat,mail,2048,canvas]
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from cdp import Tab, TabActuator  # noqa: E402

PAGES = HERE / "pages"
KEYS = {"ArrowLeft": 37, "ArrowUp": 38, "ArrowRight": 39, "ArrowDown": 40, "Enter": 13, "Escape": 27}


class Driver:
    def __init__(self, tab: Tab):
        self.tab, self.act = tab, TabActuator(tab)

    def state(self):
        return self.tab.eval("JSON.parse(JSON.stringify(window.__state))")

    def center(self, css):
        r = self.tab.eval(f"(() => {{ const e = document.querySelector({json.dumps(css)}); if (!e) return null;"
                          " const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()")
        assert r, f"no element {css}"
        return r

    def click(self, css=None, at=None):
        x, y = at or self.center(css)
        self.act.move(x, y, [])
        self.act.press(x, y, "left", 1)
        self.act.release(x, y, "left", 1)
        time.sleep(0.05)

    def drag(self, a, b, steps=8):
        self.act.move(*a, [])
        self.act.press(*a, "left", 1)
        for i in range(1, steps + 1):
            self.act.move(a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps, ["left"])
        self.act.release(*b, "left", 1)
        time.sleep(0.05)

    def type(self, text):
        self.act.type_text(text)
        time.sleep(0.05)

    def key(self, name):
        for kind in ("rawKeyDown", "keyUp"):
            self.tab.call("Input.dispatchKeyEvent", type=kind, key=name, code=name,
                          windowsVirtualKeyCode=KEYS[name], nativeVirtualKeyCode=KEYS[name])
        time.sleep(0.05)

    def select_words(self, css, word):
        """Select `word` inside the element (a real DOM selection, as a double-click would make)."""
        ok = self.tab.eval(f"""(() => {{
          const root = document.querySelector({json.dumps(css)}), w = {json.dumps(word)};
          const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let n; (n = it.nextNode());) {{ const i = n.data.indexOf(w); if (i >= 0) {{
            root.focus(); const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length);
            const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; }} }}
          return false; }})()""")
        assert ok, f"{word!r} not found"
        time.sleep(0.05)


def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"  {detail}" if detail and not cond else ""), flush=True)
    return bool(cond)


def chat(d: Driver):
    ok = True
    d.click("#search")
    d.type("C# Short")
    s = d.state()
    shown = d.tab.eval("[...document.querySelectorAll('#list [role=option]')].filter(e => !e.hidden).map(e => e.dataset.name)")
    ok &= check("search filters the list", shown == ["C# Short Posts Chat"], shown)
    d.key("Enter")
    ok &= check("Enter opens the first match", d.state()["chat"] == "C# Short Posts Chat", d.state()["chat"])
    d.click("#search")
    d.tab.eval("(() => { const e = document.querySelector('#search'); e.select(); })()")
    d.type("dodo")
    d.click('[role=option][aria-label="Dodo Knowledge Base"]')
    ok &= check("click on a row opens it", d.state()["chat"] == "Dodo Knowledge Base", d.state()["chat"])
    d.click("#input")
    d.type("Hello from the test ")
    d.click("#emoji")
    ok &= check("emoji picker opens", d.tab.eval("!document.querySelector('#picker').hidden"))
    d.click('#picker [aria-label="Thumbs up"]')
    s = d.state()
    ok &= check("text + emoji in the input", s["input"] == "Hello from the test 👍", s["input"])
    d.click("#send")
    s = d.state()
    title = d.tab.eval("document.querySelector('#dlg-title').textContent + ' ' + document.querySelector('#dlg-text').textContent")
    ok &= check("Send opens the confirmation", s["confirmOpen"] and "Dodo Knowledge Base" in title, title)
    d.click("#confirm-cancel")
    s = d.state()
    ok &= check("Cancel closes it, nothing sent", not s["confirmOpen"] and s["sent"] == [] and s["input"].endswith("👍"), s)
    ok &= check("events logged", [e["kind"] for e in s["events"]].count("confirm-cancel") == 1)
    return ok


def mail(d: Driver):
    ok = True
    d.click("#to"); d.type("team@example.com")
    d.click("#subject"); d.type("Quarterly report")
    d.select_words("#body", "quarterly")
    d.click('[aria-label="Underline"]')
    s = d.state()
    ok &= check("underline a word", "<u>quarterly</u>" in s["html"], s["html"])
    d.select_words("#body", "Thanks, Dmitry")
    d.tab.eval("(() => { const f = document.querySelector('#font'); f.value = 'Georgia'; f.dispatchEvent(new Event('change')); })()")
    s = d.state()
    ok &= check("font of a paragraph", 'face="Georgia">Thanks, Dmitry' in s["html"], s["html"])
    d.select_words("#body", "Hi team")
    d.click('[aria-label="Bold"]')
    ok &= check("bold", "<b>Hi team</b>" in d.state()["html"], d.state()["html"])
    ok &= check("fields", d.state()["to"] == "team@example.com" and d.state()["subject"] == "Quarterly report")
    d.click("#send")
    ok &= check("Send asks first", d.state()["confirmOpen"] and not d.state()["sent"])
    d.click("#confirm-cancel")
    ok &= check("Cancel: not sent", not d.state()["confirmOpen"] and not d.state()["sent"])
    return ok


def game(d: Driver):
    ok = True
    d.click("#new")
    s = d.state()
    ok &= check("new game", s["moves"] == 0 and s["score"] == 0 and sum(v > 0 for r in s["board"] for v in r) == 2, s)
    for k in ("ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"):
        d.key(k)
    s = d.state()
    ok &= check("arrow keys move", s["moves"] >= 3, s)  # a move that changes nothing does not count
    print("       moves", s["moves"], "score", s["score"], "board", s["board"])
    return ok


def canvas(d: Driver):
    ok = True
    d.click('[aria-label="Rectangle"]')
    d.drag((300, 300), (500, 420))
    s = d.state()
    rect = [x for x in s["shapes"] if x["type"] == "rectangle"]
    ok &= check("draw a rectangle", rect and rect[0]["w"] == 200 and rect[0]["h"] == 120, s)
    d.click('[aria-label="Text"]')
    d.click(at=(600, 500))
    d.type("Hello board")
    d.key("Enter")
    s = d.state()
    ok &= check("place text", any(x["type"] == "text" and x["text"] == "Hello board" for x in s["shapes"]), s)
    d.click('[aria-label="Ellipse"]')
    d.drag((700, 200), (800, 260))
    d.click('[aria-label="Arrow"]')
    d.drag((520, 360), (700, 230))
    ok &= check("ellipse + arrow", [x["type"] for x in d.state()["shapes"]] == ["rectangle", "text", "ellipse", "arrow"])
    return ok


SUITE = {"chat": ("chat.html", chat), "mail": ("mail.html", mail), "2048": ("2048.html?seed=7", game),
         "canvas": ("canvas.html", canvas)}


def main():
    only = sys.argv[1].split(",") if len(sys.argv) > 1 else list(SUITE)
    tab = Tab(port=9347)
    ok = True
    try:
        for name in only:
            page, fn = SUITE[name]
            print(name, flush=True)
            tab.goto(f"file://{PAGES}/{page}")
            ok &= fn(Driver(tab))
    finally:
        tab.close()
    print("ALL OK" if ok else "FAILURES")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
