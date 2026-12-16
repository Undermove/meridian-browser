"""Accessibility first: find a real control by its label in the front app and press it (AXPress)
or click the centre of its frame, in tens of milliseconds and without Dexter. Also a short
summary of the front window for the planner (what is there, by role and label)."""

from __future__ import annotations

import logging
import re
import time

log = logging.getLogger(__name__)

PRESSABLE = {"AXButton", "AXMenuItem", "AXMenuBarItem", "AXCheckBox", "AXRadioButton", "AXPopUpButton",
             "AXLink", "AXTab", "AXDisclosureTriangle", "AXMenuButton", "AXCell", "AXRow", "AXStaticText",
             "AXTextField", "AXSearchField", "AXTextArea", "AXImage", "AXGroup", "AXComboBox"}
PRESS_ACTION = {"AXButton", "AXMenuItem", "AXMenuBarItem", "AXCheckBox", "AXRadioButton", "AXPopUpButton",
                "AXLink", "AXTab", "AXDisclosureTriangle", "AXMenuButton"}
MAX_NODES = 4000
MAX_S = 0.6


def _attr(e, a):
    import ApplicationServices as AS  # noqa: PLC0415

    err, v = AS.AXUIElementCopyAttributeValue(e, a, None)
    return v if err == 0 else None


def _frame(e):
    import ApplicationServices as AS  # noqa: PLC0415

    pos, size = _attr(e, "AXPosition"), _attr(e, "AXSize")
    if pos is None or size is None:
        return None
    _, p = AS.AXValueGetValue(pos, AS.kAXValueCGPointType, None)
    _, s = AS.AXValueGetValue(size, AS.kAXValueCGSizeType, None)
    return p.x, p.y, s.width, s.height


def _label(e) -> str:
    for a in ("AXTitle", "AXDescription", "AXValue", "AXHelp", "AXPlaceholderValue"):
        v = _attr(e, a)
        if isinstance(v, str) and v.strip():
            return v.strip()
    return ""


def front_app():
    import ApplicationServices as AS  # noqa: PLC0415
    from AppKit import NSWorkspace  # noqa: PLC0415

    app = NSWorkspace.sharedWorkspace().frontmostApplication()
    if app is None:
        return None, ""
    return AS.AXUIElementCreateApplication(app.processIdentifier()), str(app.localizedName() or "")


def walk(root, deadline):
    """Every element under root, breadth first, within the node and time budget."""
    queue, n = [root], 0
    while queue and n < MAX_NODES and time.monotonic() < deadline:
        e = queue.pop(0)
        n += 1
        yield e
        kids = _attr(e, "AXChildren") or []
        queue.extend(kids)


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("ё", "е").lower()).strip(" .,:;!?«»\"'")


def find(label: str, root=None):
    """The best element whose label matches: exact first, then contains. Returns (element, role,
    label, frame) or None."""
    if root is None:
        root, _ = front_app()
    if root is None:
        return None
    want = norm(label)
    if not want:
        return None
    deadline = time.monotonic() + MAX_S
    best = None
    for e in walk(root, deadline):
        role = str(_attr(e, "AXRole") or "")
        if role not in PRESSABLE:
            continue
        text = norm(_label(e))
        if not text:
            continue
        score = 3 if text == want else 2 if text.startswith(want) else 1 if want in text else 0
        if score < 3 and len(text) > max(2 * len(want), len(want) + 16):
            score = 0  # «Заголовок 1» is not the style box «Список Стили. Выбран пункт Заголовок 1.»
        if not score:
            continue
        fr = _frame(e)
        if fr is None or fr[2] < 2 or fr[3] < 2:
            continue
        if best is None or score > best[0] or (score == best[0] and role in PRESS_ACTION and best[2] not in PRESS_ACTION):
            best = (score, e, role, _label(e), fr)
            if score == 3 and role in PRESS_ACTION:
                break
    return best[1:] if best else None


QUOTED = re.compile(r"[\"“«]([^\"”»]{1,80})[\"”»]")


def label_in(instruction: str) -> str | None:
    """The quoted label of a pointer instruction («Click "Send"» → Send)."""
    m = QUOTED.search(instruction)
    return m.group(1).strip() if m else None


def summary(limit: int = 60) -> str:
    """The front window as text: "role: label" of up to `limit` controls (for the planner)."""
    root, name = front_app()
    if root is None:
        return ""
    win = _attr(root, "AXFocusedWindow") or root
    deadline = time.monotonic() + 0.4
    seen, out = set(), []
    for e in walk(win, deadline):
        role = str(_attr(e, "AXRole") or "")
        if role not in PRESSABLE or role == "AXGroup":
            continue
        text = _label(e)
        if not text or (role, text) in seen:
            continue
        seen.add((role, text))
        out.append(f"{role[2:]}: {text[:50]}")
        if len(out) >= limit:
            break
    title = _attr(win, "AXTitle") or ""
    return f"Front app: {name}; window: {title}\n" + "; ".join(out)


# ---------------------------------------------------------------- the screen as text (ids)

class Snapshot:
    """The front window as text with ids («[e7] Button «Send»»), and what each id is. The planner's
    main view of the screen; steps act by id (press / click / set) in milliseconds."""

    def __init__(self, items: dict, title: str = "", app: str = "", default_button: str = "") -> None:
        self.items = items  # id -> {"role", "label", "frame": (x, y, w, h) global, "el"}
        self.title = title
        self.app = app
        self.default_button = default_button  # what Return presses in this window, if anything

    def text(self, limit: int = 120) -> str:
        lines = [f"[{i}] {it['role']} «{it['label']}»" for i, it in list(self.items.items())[:limit]]
        head = f"App: {self.app}; window: {self.title}" if self.app or self.title else ""
        return "\n".join([head, *lines]).strip()

    def find_label(self, text: str):
        want = norm(text)
        for i, it in self.items.items():
            if norm(it["label"]) == want:
                return i
        for i, it in self.items.items():
            if want and want in norm(it["label"]):
                return i
        return None

    def has(self, text: str) -> bool:
        return self.find_label(text) is not None or norm(text) in norm(self.title)


TEXT_ROLES = PRESSABLE | {"AXHeading", "AXWindow"}
WEB_ROLES = TEXT_ROLES | {"AXStaticText"}  # inside a page, its text is what the person refers to


def web_area(win, budget_s: float = 0.15):
    """The first AXWebArea in the window (a browser tab's page, an Electron app's content), or None."""
    for e in walk(win, time.monotonic() + budget_s):
        if _attr(e, "AXRole") == "AXWebArea":
            return e
    return None


_WEB_AX_ON: set = set()


def enable_web_ax(root, name: str) -> bool:
    """Chromium browsers (Meridian, Chrome, Edge…) and Electron apps build the accessibility tree of
    web content only for assistive tech: AXManualAccessibility asks for it (once per app run).
    Returns True the first time, when the tree needs a moment to appear."""
    import ApplicationServices as AS  # noqa: PLC0415
    from AppKit import NSWorkspace  # noqa: PLC0415

    front = NSWorkspace.sharedWorkspace().frontmostApplication()
    pid = front.processIdentifier() if front is not None else 0
    if not pid or pid in _WEB_AX_ON:
        return False
    _WEB_AX_ON.add(pid)
    err = AS.AXUIElementSetAttributeValue(root, "AXManualAccessibility", True)
    if err != 0:  # not Chromium/Electron; AXEnhancedUserInterface is the older switch some apps honour
        return False
    log.info("web accessibility on for %s (pid %d)", name, pid)
    return True


def snapshot(limit: int = 150) -> Snapshot:
    """The real Mac's front window (Accessibility)."""
    root, name = front_app()
    if root is None:
        return Snapshot({})
    if enable_web_ax(root, name):
        time.sleep(0.4)  # the web content's tree is built on request
    win = _attr(root, "AXFocusedWindow") or root
    items, n, seen = {}, 0, set()
    # A browser or Electron window: the page itself first (its text too), then the window's chrome.
    page = web_area(win)
    parts = [(page, time.monotonic() + 0.4, WEB_ROLES, limit - 40)] if page is not None else []
    parts.append((win, None, TEXT_ROLES, limit))
    for top, deadline, roles, cap in parts:
        deadline = deadline or (time.monotonic() + 0.3 if page is not None else time.monotonic() + 0.5)
        for e in walk(top, deadline):
            if n >= cap:
                break
            role = str(_attr(e, "AXRole") or "")
            if role not in roles or role == "AXGroup":
                continue
            label = _label(e)
            fr = _frame(e)
            if not label or fr is None or fr[2] < 2 or fr[3] < 2:
                continue
            key = (role, label[:60], tuple(round(v) for v in fr))
            if key in seen:
                continue
            seen.add(key)
            n += 1
            items[f"e{n}"] = {"role": role[2:], "label": label[:60], "frame": fr, "el": e, "page": top is page}
    bar = _attr(root, "AXMenuBar")  # the menu bar: present even when the window itself is opaque to AX
    for item in (_attr(bar, "AXChildren") or [])[1:16] if bar is not None else []:
        label = _label(item)
        fr = _frame(item)
        if label and fr is not None:
            n += 1
            items[f"e{n}"] = {"role": "MenuBarItem", "label": label[:40], "frame": fr, "el": item}
    default = _attr(win, "AXDefaultButton")
    snap = Snapshot(items, str(_attr(win, "AXTitle") or ""), name, _label(default) if default is not None else "")
    snap.has_page = page is not None
    return snap


# Web menus open on AXPress (Docs' «Формат», the style list) but not reliably on a synthetic click at their
# centre; web checkboxes and buttons (Docs' dialogs) are the other way round.
WEB_PRESS_ROLES = {"AXMenuItem", "AXMenuBarItem", "AXMenuButton", "AXPopUpButton", "AXComboBox"}


def press_in_web(el, role: str) -> bool:
    """True when this element should get a real click instead of AXPress."""
    role = role if role.startswith("AX") else "AX" + role  # the snapshot keeps roles without "AX"
    return role not in WEB_PRESS_ROLES and in_web(el)


def in_web(el, depth: int = 40) -> bool:
    """True for an element inside a web page (an AXWebArea above it). Web apps built on Closure and the like
    (Google Docs' dialogs, checkboxes, OK) ignore AXPress yet report success, so these get a real click."""
    for _ in range(depth):
        if el is None:
            return False
        if _attr(el, "AXRole") == "AXWebArea":
            return True
        el = _attr(el, "AXParent")
    return False


def act(snap: Snapshot, eid: str, do: str, value: str = "", actuator=None, origin=(0.0, 0.0)) -> str:
    """Acts on an element of the real Mac by id: press (AXPress), click (a real click at its centre),
    set (AXValue, then focus)."""
    import ApplicationServices as AS  # noqa: PLC0415

    it = snap.items.get(eid)
    if it is None:
        return f"failed: no element {eid}"
    x, y, w, h = it["frame"]
    gx, gy = x + w / 2, y + h / 2
    from .safety import GUARD  # noqa: PLC0415

    GUARD.check_press(gx, gy)
    if do == "set":
        AS.AXUIElementSetAttributeValue(it["el"], "AXFocused", True)
        err = AS.AXUIElementSetAttributeValue(it["el"], "AXValue", value)
        return "set" if err == 0 else f"failed: couldn't set {eid}"
    if do == "press" and not (actuator is not None and press_in_web(it["el"], str(it.get("role", "")))) \
            and AS.AXUIElementPerformAction(it["el"], "AXPress") == 0:
        return "pressed"
    if actuator is None:
        return f"failed: can't click {eid}"
    sx, sy = gx - origin[0], gy - origin[1]
    actuator.move(sx, sy, frozenset())
    actuator.press(sx, sy, "left", 1)
    actuator.release(sx, sy, "left", 1)
    return "clicked"


_CACHE = {"t": 0.0, "snap": None}


def prefetch() -> None:
    """Reads the front window while the person still speaks: ready when the phrase ends."""
    try:
        _CACHE["snap"], _CACHE["t"] = snapshot(), time.monotonic()
    except Exception:  # noqa: BLE001
        pass


class MacWorld:
    """The real Mac as text: snapshot() and act() above (the first look uses a fresh prefetch)."""

    def __init__(self) -> None:
        self.first = True

    def snapshot(self):
        if self.first and _CACHE["snap"] is not None and time.monotonic() - _CACHE["t"] < 6.0:
            self.first = False
            return _CACHE["snap"]
        self.first = False
        return snapshot()

    def act(self, snap, eid, do, value="", actuator=None, origin=(0.0, 0.0)):
        return act(snap, eid, do, value, actuator, origin)

    def focused_value(self) -> str | None:
        """The text in the focused field of the front app (a draft), or None when there isn't one."""
        root, _ = front_app()
        el = _attr(root, "AXFocusedUIElement") if root is not None else None
        v = _attr(el, "AXValue") if el is not None else None
        return v if isinstance(v, str) else None


# ------------------------------------------------------------------ text by reference
def _norm_map(text: str):
    """Lower-cased text with runs of spaces/punctuation folded to one space, plus a map from each
    folded char back to the original index (so a match maps to an exact original range)."""
    out, idx, prev_space = [], [], True
    for i, ch in enumerate(text.replace("ё", "е").replace("Ё", "Е")):
        if ch.isalnum():
            out.append(ch.lower())
            idx.append(i)
            prev_space = False
        elif not prev_space:
            out.append(" ")
            idx.append(i)
            prev_space = True
    return "".join(out), idx


def find_range(text: str, want: str, after: int = 0):
    """(location, length) of `want` in `text`, matching words and ignoring case and punctuation;
    the exact original span (no trailing space). None when absent."""
    hay, idx = _norm_map(text)
    needle, _ = _norm_map(want)
    needle = needle.strip()
    if not needle:
        return None
    start_from = next((k for k, i in enumerate(idx) if i >= after), len(idx))
    k = hay.find(needle, start_from)
    if k < 0:
        return None
    a, b = idx[k], idx[k + len(needle) - 1] + 1
    tail = want.rstrip()[len(want.rstrip().rstrip(".,:;!?…»\"')")):]  # «…черты.» keeps its period
    if tail and text[b:b + len(tail)] == tail:
        b += len(tail)
    return a, b - a


def focused_text(root=None):
    """The focused editable text element of the front app (a document, a field) with its text."""
    if root is None:
        root, _ = front_app()
    el = _attr(root, "AXFocusedUIElement") if root is not None else None
    for _ in range(4):  # the focus may sit on a child of the text area
        if el is None:
            return None, ""
        v = _attr(el, "AXValue")
        if isinstance(v, str) and _attr(el, "AXSelectedTextRange") is not None:
            return el, v
        el = _attr(el, "AXParent")
    return None, ""


def set_range(el, location: int, length: int) -> bool:
    import ApplicationServices as AS  # noqa: PLC0415

    value = AS.AXValueCreate(AS.kAXValueCFRangeType, (location, length))
    return AS.AXUIElementSetAttributeValue(el, "AXSelectedTextRange", value) == 0


def get_range(el):
    import ApplicationServices as AS  # noqa: PLC0415

    v = _attr(el, "AXSelectedTextRange")
    if v is None:
        return None
    ok, r = AS.AXValueGetValue(v, AS.kAXValueCFRangeType, None)
    if not ok:
        return None
    return (r.location, r.length) if hasattr(r, "location") else (int(r[0]), int(r[1]))


def select_text(want: str, el=None, nth: int = 1) -> str:
    """Selects exactly `want` (by its words) in the focused text; the nth occurrence."""
    if el is None:
        el, text = focused_text()
    else:
        text = _attr(el, "AXValue") or ""
    if el is None:
        return "failed: no focused text to select in (click into the text first)"
    at, r = 0, None
    for _ in range(max(1, nth)):
        r = find_range(text, want, at)
        if r is None:
            return f"failed: «{want[:40]}» isn't in the focused text"
        at = r[0] + r[1]
    if not set_range(el, *r):
        return "failed: this text doesn't take a selection through Accessibility; select with the pointer"
    return f"selected «{text[r[0]:r[0] + r[1]][:60]}» ({r[1]} chars at {r[0]})"


def place_caret(el=None, after: str = "", before: str = "") -> str:
    if el is None:
        el, text = focused_text()
    else:
        text = _attr(el, "AXValue") or ""
    if el is None:
        return "failed: no focused text"
    if after or before:
        r = find_range(text, after or before)
        if r is None:
            return f"failed: «{(after or before)[:40]}» isn't in the focused text"
        at = r[0] + r[1] if after else r[0]
    else:
        at = len(text)
    return f"caret at {at}" if set_range(el, at, 0) else "failed: can't place the caret here"


def replace_selection(new: str, el=None) -> str:
    """Puts `new` in place of the selection (AXSelectedText), without typing."""
    import ApplicationServices as AS  # noqa: PLC0415

    if el is None:
        el, _ = focused_text()
    if el is None:
        return "failed: no focused text"
    ok = AS.AXUIElementSetAttributeValue(el, "AXSelectedText", new) == 0
    return "replaced" if ok else "failed: type the new text instead"


def press_menu(path: list[str], app_el=None) -> str:
    """Presses a menu item by its names (["Format", "Font", "Bold"]) in the front app's menu bar."""
    if app_el is None:
        app_el, _ = front_app()
    bar = _attr(app_el, "AXMenuBar") if app_el is not None else None
    node = bar
    for depth, name in enumerate(path):
        want = norm(name)
        kids = _attr(node, "AXChildren") or []
        if depth > 0 and len(kids) == 1 and _attr(kids[0], "AXRole") == "AXMenu":
            kids = _attr(kids[0], "AXChildren") or []
        hit = next((k for k in kids if norm(_label(k)) == want), None) or \
            next((k for k in kids if norm(_label(k)).startswith(want)), None)
        if hit is None:
            return f"failed: no menu item «{name}» (have: {', '.join(_label(k) for k in kids[:12])})"
        node = hit
    import ApplicationServices as AS  # noqa: PLC0415

    return "pressed " + " › ".join(path) if AS.AXUIElementPerformAction(node, "AXPress") == 0 else "failed: menu item didn't press"


def focused_selection(root=None) -> tuple[str, str]:
    """(selected text, the focused field's text) of the front app's focused element: for Google Docs, its
    hidden editing field, which holds the selection (and the paragraph, with braille support on)."""
    if root is None:
        root, _ = front_app()
    el = _attr(root, "AXFocusedUIElement") if root is not None else None
    if el is None:
        return "", ""
    sel = _attr(el, "AXSelectedText")
    val = _attr(el, "AXValue")
    clean = lambda t: str(t or "").replace("\u200b", "").strip()  # noqa: E731
    return clean(sel), clean(val) if isinstance(val, str) else ""
