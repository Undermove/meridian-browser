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
