"""The fast path: direct commands without the planner."""

from meridian_hands.intents import arrows, match, strip_wake


def kinds(text):
    i = match(text)
    return (i.kind, i.steps) if i else None


def test_window_commands():
    assert kinds("Закрой окно.") == ("keys", [{"tool": "key", "keys": ["cmd", "w"]}])
    assert kinds("закрой все окна") == ("keys", [{"tool": "key", "keys": ["cmd", "alt", "w"]}])
    assert kinds("Close all windows") == ("keys", [{"tool": "key", "keys": ["cmd", "alt", "w"]}])


def test_spaces():
    assert match("Перейди на соседний рабочий стол").kind == "space"
    assert match("следующий экран").steps == [{"tool": "key", "keys": ["ctrl", "right"]}]
    assert match("вернись обратно").steps == [{"tool": "key", "keys": ["ctrl", "left"]}]


def test_arrows_and_keys():
    assert arrows("влево, вниз, влево, вверх") == ["left", "down", "left", "up"]
    assert arrows("прокрути вниз страницу") == []
    assert match("Enter").steps == [{"tool": "key", "keys": ["return"]}]
    assert match("влево").kind == "keys"


def test_scroll_app_press():
    assert match("прокрути вниз").steps == [{"tool": "scroll_here", "ticks": -8}]
    assert match("Открой Safari").steps == [{"tool": "app", "name": "safari"}]
    assert match("открой папку Прогон доклада") is None  # a folder: the planner
    assert match("Нажми New game").steps == [{"tool": "pointer", "instruction": 'Click "New game"'}]


def test_wake_phrase_and_stop():
    assert strip_wake("Меридиан, закрой окно") == ("закрой окно", True)
    assert match("Space Dive, close the window").steps == [{"tool": "key", "keys": ["cmd", "w"]}]
    assert match("стоп").kind == "stop"


def test_everything_else_goes_to_the_planner():
    for text in ("Напиши Андрею, что созвон переносится", "найди в почте письмо от Маши"):
        assert match(text) is None


def test_polite_phrasing_still_takes_the_fast_path():
    assert match("Можешь, пожалуйста, открыть мне соседний рабочий стол?").kind == "space"
    assert match("Пожалуйста, закрой окно").steps == [{"tool": "key", "keys": ["cmd", "w"]}]


def test_a_fixed_plan_runs_once_then_is_done():
    import json
    import types

    from meridian_hands.ui import fixed_plan

    ask = fixed_plan([{"tool": "key", "keys": ["cmd", "w"]}], types.SimpleNamespace())
    first, second = json.loads(ask("", "")), json.loads(ask("", ""))
    assert first["steps"] == [{"tool": "key", "keys": ["cmd", "w"]}] and not first["done"]
    assert second == {"steps": [], "say": "", "done": True}


def test_spoken_variants_of_the_space_switch():
    assert match("А еще раз открой рать соседний рабочий стол.").steps == [{"tool": "key", "keys": ["ctrl", "right"]}]
    assert match("Перейди на соседнюю срабочий стол слева.").steps == [{"tool": "key", "keys": ["ctrl", "left"]}]
    assert match("Ага, перейди на соседний рабочий стол.").kind == "space"


def test_fillers_and_yes_no():
    from meridian_hands.ui import is_filler, yes_no

    for t in ("Mm.", "Um", "I guess.", "Ам", "ну"):
        assert is_filler(t), t
    assert not is_filler("Перейди на вкладку")
    assert yes_no("Да.") is True and yes_no("Отправляй") is True and yes_no("Нет, не надо") is False
    assert yes_no("Поставь эмодзи") is None


def test_arrows_with_interjections_and_2048_in_words(monkeypatch):
    from meridian_hands import intents

    assert arrows("Да, супер влево.") == ["left"]
    assert arrows("Prava.") == ["right"]
    monkeypatch.setattr(intents, "DEMO_2048", "/tmp/2048.html")
    assert match("Открой игру двадцать сорок восемь.").steps == [{"tool": "open", "target": "/tmp/2048.html"}]
