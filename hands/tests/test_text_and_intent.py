"""Items 6–7 of 16.12: editing text by reference; instructions vs thinking aloud; pointer before pixels."""
import pytest

from meridian_hands import ax, planner
from meridian_hands.actuators import NullActuator
from meridian_hands.ax import Snapshot, find_range
from meridian_hands.planner import Task
from meridian_hands.ui import classify

POEM = "Я помню чудное мгновенье:\nПередо мной явилась ты,\nКак мимолетное виденье,\n\nВ томленьях грусти безнадежной"


# 6 — exact ranges by words
def test_find_range_by_words():
    r = find_range(POEM, "чудное мгновенье")
    assert POEM[r[0]:r[0] + r[1]] == "чудное мгновенье"
    r = find_range(POEM, "мимолётное")  # ё/е, case, punctuation
    assert POEM[r[0]:r[0] + r[1]] == "мимолетное"
    r = find_range(POEM, "Передо мной явилась ты")
    assert POEM[r[0]:r[0] + r[1]] == "Передо мной явилась ты"
    assert find_range(POEM, "нет такого") is None


def test_second_occurrence():
    text = "раз и раз и раз"
    first = find_range(text, "раз")
    second = find_range(text, "раз", first[0] + first[1])
    assert second == (6, 3)


def test_select_tool_routes_to_ax(monkeypatch):
    t = Task("x", None, None, NullActuator(), ask=lambda p, i: "{}")
    monkeypatch.setattr(t, "on_real_screen", lambda: True)
    monkeypatch.setattr(ax, "select_text", lambda text, nth=1: f"selected «{text}»")
    monkeypatch.setattr(ax, "press_menu", lambda path: "pressed " + " › ".join(path))
    assert t._run_step({"tool": "select", "text": "чудное мгновенье"}) == "selected «чудное мгновенье»"
    assert t._run_step({"tool": "menu", "path": ["Format", "Font", "Bold"]}) == "pressed Format › Font › Bold"


# Pointer before pixels on a canvas (Google Docs: 161 elements, all of them browser chrome)
def _docs_like_task():
    t = Task("сделай жирным слово любил", None, None, NullActuator(), ask=lambda p, i: "{}")
    chrome = {f"e{i}": {"role": "Button", "label": f"tab {i}", "frame": (0, 0, 9, 9), "el": None, "page": False}
              for i in range(150)}
    page = {f"p{i}": {"role": "StaticText", "label": "Untitled document", "frame": (0, 0, 9, 9), "el": None, "page": True}
            for i in range(3)}
    t.snap = Snapshot({**chrome, **page})
    t.snap.has_page = True
    t.world = object()
    return t


def test_raw_click_on_a_canvas_is_refused_without_last_resort():
    t = _docs_like_task()
    out = t._run_step({"tool": "click", "x": 300, "y": 150})
    assert out.startswith("failed: refused") and t.actuator.log == []


@pytest.mark.parametrize("step", [  # the three raw clicks of 21:41–21:42 in Google Docs (the last one hit Undo)
    {"tool": "click", "x": 300, "y": 86, "last_resort": True},
    {"tool": "click", "x": 262, "y": 103, "last_resort": True},
    {"tool": "click", "x": 105, "y": 37, "last_resort": True},
    {"tool": "drag", "from": [100, 200], "to": [300, 200]},
])
def test_raw_pixels_on_a_docs_tab_are_refused_even_as_last_resort(step):
    t = _docs_like_task()
    t.snap.title = "Новый документ - Google Документы"
    out = t._run_step(step)
    assert out.startswith("failed: refused") and "pointer step" in out and t.actuator.log == []


def test_select_all_retype_is_refused_unless_asked():
    t = _docs_like_task()
    assert t._run_step({"tool": "key", "keys": ["cmd", "a"]}).startswith("failed: refused")
    t.goal = "выдели весь текст"
    assert not t._run_step({"tool": "key", "keys": ["cmd", "a"]}).startswith("failed: refused")


def test_open_reuses_an_empty_doc_in_front():
    from meridian_hands.planner import already_open
    assert already_open("https://docs.google.com/document/create", "Новый документ - Google Документы")
    assert already_open("https://doc.new", "Untitled document - Google Docs")
    assert not already_open("https://docs.google.com/document/create", "Стих - Google Документы")
    assert already_open("https://www.youtube.com", "Lo-fi beats - YouTube")
    assert not already_open("https://www.youtube.com/watch?v=x", "Lo-fi beats - YouTube")


def test_open_step_does_not_open_a_second_new_doc(monkeypatch):
    t = _docs_like_task()
    monkeypatch.setattr(t, "on_real_screen", lambda: True)
    t.snap.title = "Новый документ - Google Документы"
    out = t._run_step({"tool": "open", "target": "https://docs.google.com/document/create"})
    assert out.startswith("not opened: it is already in front")


def test_line_breaks_are_return_keys(monkeypatch):
    from meridian_hands import actuators, safety
    monkeypatch.setattr(safety.GUARD, "check_keys", lambda keys: None)  # not the real screen (a locked Mac)
    posted = []

    class Q:
        kCGEventFlagMaskShift = 1

        @staticmethod
        def CGEventCreateKeyboardEvent(src, code, down):
            return [code, down, None]

        @staticmethod
        def CGEventSetFlags(e, f):
            pass

        @staticmethod
        def CGEventKeyboardSetUnicodeString(e, n, ch):
            e[2] = ch

    a = actuators._Quartz.__new__(actuators._Quartz)
    a.Q, a.source = Q, None
    a.post = posted.append
    a.tag = lambda e: e
    a.not_into_ourselves = lambda: None
    a.type_text("ab\ncd")
    returns = [e for e in posted if e[0] == 36]
    assert len(returns) == 2 and all(e[2] is None for e in returns)  # down+up, no "\n" string


def test_junk_transcripts():
    from meridian_hands.ui import is_junk
    assert is_junk("Że to име wrzu")
    assert not is_junk("Нажми New game") and not is_junk("Открой Telegram")


def test_prompt_prefers_select_then_pointer():
    p = planner.SYSTEM
    assert '{"tool":"select"' in p and "Double-click the word" in p and "never on canvas pages" in p
    assert p.index("(1) exact selection") < p.index("(2) pointer steps")


# 7 — real phrases from the 16.12 log
@pytest.mark.parametrize("phrase,kind", [
    ("так, ну ладно, давай подумаем…", "musing"),
    ("блин, это провал", "musing"),
    ("мне это пока не нужно", "musing"),
    ("Мне это пока, конечно, не используемо.", "musing"),
    ("Блин, какой вообще просто ничего не понимает.", "comment"),
    ("Прекрасно…", "comment"),
    ("Блин, слушай, чувак, ну кажется, что это провал. Блин, а ты можешь, пожалуйста, зачем ты открыл, найти и заменить?", "unsure"),
    ("а теперь вот это слово сделай жирным", "instruction"),
    ("Просто можешь отформатировать нормально стих, который вот тут написан.", "instruction"),
    ("Ну, ты неправильно отредактировал. Редактируй корректно, как я попросил.", "instruction"),
    ("Нет, ты открыл новый чат. А надо просто кликнуть уже по существующему списке.", "instruction"),
    ("Не нужно отправлять сообщения. Я же сказал, просто подредактируй.", "instruction"),
    ("Ага, супер, отлично. Теперь сделай так, чтобы строфы располагались как нужно в этом стихе. Супер.", "instruction"),
    ("Ну напиши ты вторую штрафу блин этого стиха.", "instruction"),
    # verbs outside the old list and questions to it stay instructions (the suite caught these)
    ("Ты меня слышишь?", "instruction"),
    ("Подчеркни каждое слово Space Dive в тексте", "instruction"),
    ("Поиграй сам как можно быстрее: ходов шестьдесят", "instruction"),
    ("Нарисуй прямоугольник посередине и подпиши его Space Dive", "instruction"),
    ("Чат называется Меридиан Ма.", "instruction"),
    ("Мне мне надо список чатов в тайме полистать вверх.", "instruction"),
])

def test_classify_real_phrases(phrase, kind):
    assert classify(phrase) == kind


def test_text_range_keeps_the_final_period():
    text = "И снились милые черты.\n"
    r = find_range(text, "И снились милые черты.")
    assert text[r[0]:r[0] + r[1]] == "И снились милые черты."


# Docs run 1 (21:58): undo wiped an earlier task's edit; ⌘⌥Z toggled screen-reader mode; bold leaked.
def _docs_real(monkeypatch):
    t = _docs_like_task()
    t.snap.title = "Новый документ - Google Документы"
    monkeypatch.setattr(t, "canvas_doc_in_front", lambda: True)
    return t


def test_undo_is_capped_by_this_tasks_own_edits(monkeypatch):
    t = _docs_real(monkeypatch)
    assert t._run_step({"tool": "key", "keys": ["cmd", "z"]}).startswith("failed: refused: undo")
    t._run_step({"tool": "type", "text": "стояла"})
    assert not t._run_step({"tool": "key", "keys": ["cmd", "z"]}).startswith("failed")
    assert t._run_step({"tool": "key", "keys": ["cmd", "z"]}).startswith("failed: refused: undo")  # 2nd: not ours


def test_screen_reader_toggle_is_refused(monkeypatch):
    t = _docs_real(monkeypatch)
    for keys in (["cmd", "alt", "z"], ["command", "option", "z"]):
        assert t._run_step({"tool": "key", "keys": keys}).startswith("failed: refused")
    assert t.actuator.log == []


def test_a_docs_replacement_clears_inherited_formatting(monkeypatch):
    t = _docs_real(monkeypatch)
    t._run_step({"tool": "type", "text": "Передо мной стояла ты,"})
    assert t.actuator.log[0] == ("keys", ("cmd", "\\")) and t.actuator.log[1] == ("type", "Передо мной стояла ты,")
    t.actuator.log.clear()
    t._run_step({"tool": "type", "text": "строка 1\nстрока 2"})  # writing a whole poem: no clearing
    assert t.actuator.log == [("type", "строка 1\nстрока 2")]


def test_docs_steps_report_what_docs_selected(monkeypatch):
    t = _docs_real(monkeypatch)
    monkeypatch.setattr(t, "on_real_screen", lambda: True)
    monkeypatch.setattr(ax, "focused_selection", lambda: ("чудное мгновенье", "Я помню чудное мгновенье:"))
    monkeypatch.setattr(t, "_run_step", lambda step: "released")
    assert t.run_step({"tool": "pointer", "instruction": "Double-click …"}).endswith("Docs reports selected: «чудное мгновенье»")


def test_prompt_teaches_docs_editing():
    p = planner.SYSTEM
    assert "Never press ⌘⌥Z" in p and "Never ⌘F to select" in p and "{\"tool\":\"select\"" in p and "дисплея Брайля" in p


def test_the_bridge_goes_quiet_after_person_in_control():
    from meridian_hands.page import Bridge
    b = Bridge("/nonexistent")
    b.proc = type("P", (), {"poll": lambda self: None})()
    calls = []
    b._rpc = lambda m, p: calls.append(m) or {"result": {"isError": True, "content": [{"text": "управляет человек — …"}]}}
    with pytest.raises(RuntimeError):
        b.call("run_javascript", {"code": "1"})
    with pytest.raises(RuntimeError, match="not asking again"):
        b.call("run_javascript", {"code": "1"})
    assert len(calls) == 1
