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
    assert match("вернись обратно").kind == "back"  # where the session was before, not a fixed key
    assert match("вернись обратно туда где ты был").kind == "back"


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


def test_arrows_with_interjections():
    assert arrows("Да, супер влево.") == ["left"]
    assert arrows("Prava.") == ["right"]


def test_app_names_spoken_in_russian():
    from meridian_hands.intents import resolve_app

    names = ["Holst", "Telegram", "Google Chrome", "Finder", "Safari", "System Settings", "Meridian"]
    assert resolve_app("приложение Холст", names) == "Holst"
    assert resolve_app("телеграм", names) == "Telegram"
    assert resolve_app("хром", names) == "Google Chrome"
    assert resolve_app("финдер", names) == "Finder"
    assert resolve_app("додоист нолладжбэйс чатик", names) is None


def test_tempo_and_more_arrow_variants():
    assert match("быстрее").kind == "tempo" and match("ещё быстрее").kind == "tempo"
    assert match("медленнее").kind == "tempo"
    assert match("хватит").kind == "stop"
    assert arrows("а теперь влево вниз влево") == ["left", "down", "left"]
    assert arrows("лева") == ["left"]


def test_repeat_step_plays_fast_and_stops(monkeypatch):
    import threading

    from meridian_hands import planner
    from meridian_hands.actuators import NullActuator

    task = planner.Task.__new__(planner.Task)
    task.actuator = NullActuator()
    task.stop = threading.Event()
    task.source = None
    out = task.run_step({"tool": "repeat", "keys": ["left", "down"], "moves": 20, "rate": 25})
    assert out.startswith("repeated 20")
    assert [e[1] for e in task.actuator.log if e[0] == "keys"][:3] == [("left",), ("down",), ("left",)]


def test_stop_and_a_new_request_in_one_phrase():
    from meridian_hands.intents import split_stop

    assert split_stop("Ладно, хватит играть. Давай лучше откроем холст.") == (True, "Давай лучше откроем холст")
    assert split_stop("Стоп! Закрой окно.") == (True, "Закрой окно")
    assert split_stop("Открой холст.") == (False, "Открой холст.")


def test_shortcuts_run_without_the_planner():
    for text, kind, keys in (("Открой новую вкладку", "tab", ["cmd", "t"]), ("new tab", "tab", ["cmd", "t"]),
                             ("Закрой эту вкладку.", "tab", ["cmd", "w"]), ("обнови страницу", "tab", ["cmd", "r"]),
                             ("верни закрытую вкладку", "tab", ["cmd", "shift", "t"]),
                             ("Скопируй это", "keys", ["cmd", "c"]), ("вставь", "keys", ["cmd", "v"]),
                             ("Разверни окно на весь экран", "keys", ["ctrl", "cmd", "f"]),
                             ("full screen", "keys", ["ctrl", "cmd", "f"]), ("сверни окно", "keys", ["cmd", "m"])):
        assert kinds(text) == (kind, [{"tool": "key", "keys": keys}]), text


def test_volume():
    from meridian_hands.mac import volume_script

    for text, change in (("Сделай погромче", 12), ("тише", -12), ("turn the volume down", -12), ("выключи звук", "off"),
                         ("unmute", "on")):
        assert kinds(text) == ("volume", [{"tool": "volume", "change": change}]), text
    assert "(-12)" in volume_script(-12) and "muted true" in volume_script("off")


def test_a_longer_phrase_with_the_same_words_is_a_task():
    for text in ("скопируй это в письмо маме", "вставь картинку из загрузок", "обнови таблицу продаж", "открой вкладку с почтой",
                 "закрой вкладку с ютубом", "сделай тише музыку в спотифае", "refresh my memory about the plan",
                 "copy the second paragraph", "открой новую вкладку и найди билеты"):
        assert match(text) is None, text
