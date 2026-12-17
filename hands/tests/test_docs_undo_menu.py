from meridian_hands.planner import is_undo_step


def test_undo_by_menu_and_button_counts_as_undo():
    assert is_undo_step({"tool": "menu", "path": ["Правка", "Отменить"]})
    assert is_undo_step({"tool": "pointer", "instruction": 'Click the "Отменить" item at the top of the open "Правка" menu (not "Повторить")'})
    assert is_undo_step({"tool": "pointer", "instruction": "Click the Undo button (curved left arrow) at the left of the Google Docs toolbar"})
    assert not is_undo_step({"tool": "pointer", "instruction": 'Click the "Найти и заменить" item in the open "Правка" menu'})
    assert not is_undo_step({"tool": "ax", "id": "e120", "do": "press", "label": "Правка"})
    assert not is_undo_step({"tool": "menu", "path": ["Формат", "Стили абзацев"]})


def test_web_elements_are_found_by_walking_up_to_the_web_area(monkeypatch):
    from meridian_hands import ax
    tree = {"cb": {"AXRole": "AXCheckBox", "AXParent": "grp"}, "grp": {"AXRole": "AXGroup", "AXParent": "web"},
            "web": {"AXRole": "AXWebArea", "AXParent": "win"}, "win": {"AXRole": "AXWindow", "AXParent": None},
            "btn": {"AXRole": "AXButton", "AXParent": "win"}}
    monkeypatch.setattr(ax, "_attr", lambda e, a: tree.get(e, {}).get(a))
    assert ax.in_web("cb")
    assert not ax.in_web("btn")


class FakeDocs:
    """A Google Docs stand-in: paragraphs, a caret (line, col) and a selection, driven by keys; it reports
    what the braille field would (selected text, the caret's paragraph)."""

    def __init__(self, lines):
        self.lines, self.line, self.col, self.anchor = lines, 3, 5, None

    def keys(self, ks):
        ks = [k.lower() for k in ks]
        if ks == ["cmd", "up"]:
            self.line, self.col, self.anchor = 0, 0, None
        elif ks == ["down"]:
            self.line, self.anchor = min(self.line + 1, len(self.lines) - 1), None
            self.col = min(self.col, len(self.lines[self.line]))
        elif ks == ["cmd", "left"]:
            self.col, self.anchor = 0, None
        elif ks == ["right"]:
            self.col, self.anchor = self.col + 1, None
        elif ks == ["shift", "right"]:
            self.anchor = self.col if self.anchor is None else self.anchor
            self.col += 1

    def report(self):
        p = self.lines[self.line]
        sel = p[self.anchor:self.col] if self.anchor is not None else ""
        return sel, p


def test_docs_select_by_keyboard_is_confirmed_by_docs(monkeypatch):
    from meridian_hands import ax
    from meridian_hands.actuators import NullActuator
    from meridian_hands.planner import Task
    docs = FakeDocs(["Я помню чудное мгновенье:", "Передо мной явилась ты,", "", "Как гений чистой красоты."])
    act = NullActuator()
    act.keys = docs.keys
    monkeypatch.setattr(ax, "focused_selection", docs.report)
    t = Task("x", None, None, act, ask=lambda p, i: "{}")
    assert t.docs_key_select("чудное мгновенье") == "selected «чудное мгновенье» (Docs confirms)"
    assert t.docs_key_select("Передо мной явилась ты,").startswith("selected «Передо мной явилась ты,»")
    assert t.docs_key_select("нет такого").startswith("failed:")
    monkeypatch.setattr(ax, "focused_selection", lambda: ("", ""))
    assert t.docs_key_select("чудное") is None  # braille support off: Docs reports nothing


def test_toolbar_undo_by_ax_label_counts():
    assert is_undo_step({"tool": "ax", "id": "e113", "do": "press", "label": "Отменить (⌘Z)"})


def test_web_menus_keep_axpress_and_web_buttons_get_a_click(monkeypatch):
    from meridian_hands import ax
    tree = {"m": {"AXParent": "web"}, "web": {"AXRole": "AXWebArea"}}
    monkeypatch.setattr(ax, "_attr", lambda e, a: tree.get(e, {}).get(a))
    assert not ax.press_in_web("m", "MenuItem") and not ax.press_in_web("m", "AXPopUpButton")
    assert ax.press_in_web("m", "CheckBox") and ax.press_in_web("m", "AXButton")


def test_a_long_label_that_merely_contains_the_words_is_not_the_target(monkeypatch):
    from meridian_hands import ax
    els = {"box": ("AXStaticText", "Список Стили. Выбран пункт Заголовок 1."), "item": ("AXMenuItem", "Заголовок 1 Ctrl+Alt+1")}
    monkeypatch.setattr(ax, "walk", lambda root, deadline: iter(["box"]))
    monkeypatch.setattr(ax, "_attr", lambda e, a: els[e][0] if a == "AXRole" else None)
    monkeypatch.setattr(ax, "_label", lambda e: els[e][1])
    monkeypatch.setattr(ax, "_frame", lambda e: (0, 0, 50, 20))
    assert ax.find("Заголовок 1", root="app") is None
    monkeypatch.setattr(ax, "walk", lambda root, deadline: iter(["box", "item"]))
    assert ax.find("Заголовок 1", root="app")[0] == "item"


def test_a_silent_meridian_bridge_times_out_quickly_and_goes_quiet():
    import subprocess
    import time
    import pytest
    from meridian_hands.page import Bridge
    b = Bridge("/nonexistent")
    b.proc = subprocess.Popen(["/bin/sleep", "30"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        t = time.monotonic()
        with pytest.raises(RuntimeError, match="didn't answer"):
            b._rpc("tools/call", {}, timeout_s=0.3)
        assert time.monotonic() - t < 2 and b.quiet_until > time.monotonic()
    finally:
        b.proc.kill()
