"""The owner's live session of 16.12 (19:41–19:49): every slip as a test."""
import json

import pytest

from meridian_hands import intents_llm as L
from meridian_hands.actuators import KEYCODES, KEY_ALIASES, NullActuator
from meridian_hands.ax import Snapshot
from meridian_hands.engine import Pointer, wants_right_click
from meridian_hands.intents import match
from meridian_hands.planner import Task, sent_check
from meridian_hands.ui import strip_lead_filler, yes_no

APPS = ["ChatGPT", "Spotify", "Codex", "Meridian", "Telegram", "Calendar", "Notes", "Slack", "Holst"]


# P0.1 — a yes is short and standalone; any negation is a no
@pytest.mark.parametrize("phrase", ["да", "Да.", "да, отправь", "Отправляй!", "ок", "yes", "Давай"])
def test_short_yes(phrase):
    assert yes_no(phrase) is True


@pytest.mark.parametrize("phrase", [
    "Да, смотри, не надо ничего отправлять ни в коем случае…",
    "Да, смотри, не надо ничего отправлять ни в коем случае",
    "нет", "не надо", "не отправляй", "стой", "Да нет, подожди", "да, но не туда", "no", "don't send it", "отмена",
])
def test_negation_is_no(phrase):
    assert yes_no(phrase) is False


@pytest.mark.parametrize("phrase", ["да, отправь ему стих и потом ещё один в другой тред", "ну отправь, наверное, посмотрим",
                                    "хм", "отправь в тред drum-n-base"])
def test_long_or_unclear_is_not_an_answer(phrase):
    assert yes_no(phrase) is not True


# P0.2 — editing a posted message needs the same yes as sending
def _task(items):
    t = Task("x", None, None, NullActuator(), ask=lambda p, i: "{}")
    t.snap = Snapshot({f"e{i}": {"role": r, "label": lab, "frame": (0, 0, 9, 9), "el": None} for i, (r, lab) in enumerate(items)})
    return t


def test_up_in_a_chat_and_typing_while_editing_are_consequential():
    chat = _task([("TextField", "Message"), ("Button", "Send")])
    assert chat.consequential({"tool": "key", "keys": ["up"]})
    editing = _task([("StaticText", "Edit Message"), ("TextField", "Пушкин")])
    assert editing.consequential({"tool": "type", "text": " ещё строчка"})
    assert editing.consequential({"tool": "key", "keys": ["cmd", "a"]})
    assert editing.consequential({"tool": "key", "keys": ["return"]})
    assert _task([("TextField", "Search")]).consequential({"tool": "key", "keys": ["up"]}) is None


def test_editing_without_a_yes_is_declined():
    reply = {"say": "", "done": False, "steps": [{"tool": "key", "keys": ["up"]}]}
    t = _task([("TextField", "Message"), ("Button", "Send")])
    t.ask = lambda p, i: json.dumps(reply)
    t.confirm = lambda q: False
    assert t.run_step({"tool": "key", "keys": ["up"]}) == "declined"
    assert t.actuator.log == []


# P0.3 — after a send-like key, the screen says what happened
def test_sent_check_is_plain():
    assert "WAS SENT" in sent_check("Мороз и солнце", "")
    assert "not sent" in sent_check("Мороз и солнце", "Мороз и солнце")


def test_send_like_step_reports_the_check(monkeypatch):
    t = _task([("TextField", "Message"), ("Button", "Send")])
    values = iter(["Мороз и солнце", ""])
    t.world = type("W", (), {"focused_value": lambda self: next(values)})()
    monkeypatch.setattr(t, "on_real_screen", lambda: True)
    monkeypatch.setattr("meridian_hands.planner.time.sleep", lambda s: None)
    t.confirm = lambda q: True
    out = t.run_step({"tool": "key", "keys": ["return"], "confirm": "Отправить?"})
    assert "WAS SENT" in out


# P1.4 — the fast path never guesses an app or a stop
@pytest.fixture
def fake(monkeypatch):
    answers = {}
    monkeypatch.setattr(L, "_GEN", lambda text: answers.get(text, '{"do":"none"}'))
    return answers


def test_misroutes_go_to_the_planner(fake):
    fake["открой чат инфраструктура"] = '{"do":"app","app":"ChatGPT"}'
    fake["переключись в спейс персонал в Меридиане"] = '{"do":"app","app":"Spotify"}'
    fake["Закрой кодекс"] = '{"do":"stop"}'
    fake["вернись обратно туда где ты был"] = '{"do":"stop"}'
    fake["Ага"] = '{"do":"app","app":"Telegram"}'  # the prompt's example, made up
    assert L.fast_intent("открой чат инфраструктура", APPS) is None
    assert L.fast_intent("переключись в спейс персонал в Меридиане", APPS) is None
    assert L.fast_intent("Закрой кодекс", APPS) is None
    assert L.fast_intent("Ага", APPS) is None
    assert match("вернись обратно туда где ты был").kind == "back"


def test_named_apps_and_real_stops_still_fast(fake):
    assert L.fast_intent("открой телеграм", APPS).steps == [{"tool": "app", "name": "Telegram"}]
    fake["открой мне телегу"] = '{"do":"app","app":"Telegram"}'
    assert L.fast_intent("открой мне телегу", APPS).kind == "app"
    assert L.fast_intent("стоп", APPS).kind == "stop"


# P1.5 — the keys exist
def test_bracket_and_friends_are_keys():
    for k in ("[", "]", "-", "=", "/", ",", ".", "f5", "forwarddelete"):
        assert k in KEYCODES
    assert KEY_ALIASES["leftbracket"] == "["


# P1.6 — a pointer click is the left button
class Rec(NullActuator):
    pass


def test_plain_click_never_right():
    a = Rec()
    p = Pointer(a, (10, 10))
    fit = type("F", (), {"to_source": lambda self, x, y: (x, y)})()
    p.apply((0.1, 0.1, 0.0, 0.9, 0.0), fit, 0.0)  # the model pressed the right button
    p.apply((0.1, 0.1, 0.0, 0.0, 0.0), fit, 0.1)
    assert [e[3] for e in a.log if e[0] == "press"] == ["left"]
    assert wants_right_click("Right-click the file") and wants_right_click("кликни правой кнопкой")
    assert not wants_right_click('Click "Send"')


# P1.7 — leading filler is dropped
def test_leading_filler():
    assert strip_lead_filler("Ага, супер, открой почту") == "открой почту"
    assert strip_lead_filler("Yeah.") == ""
    assert strip_lead_filler("Mm") == "" and strip_lead_filler("Um, next desktop") == "next desktop"
