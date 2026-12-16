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
