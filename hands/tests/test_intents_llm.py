"""The LLM layer of the fast path without a model: JSON repair and validation, the checks against
the phrase, and the routing (regex first, LLM second, None → the planner) with a fake generator."""

import pytest

from meridian_hands import intents_llm as L
from meridian_hands.intents_llm import decode, from_raw, normalize, summary

APPS = ["Telegram", "Google Chrome", "Safari", "Finder", "Notes", "Slack", "WhatsApp"]


@pytest.fixture
def fake(monkeypatch):
    """A generator that answers from a dict (phrase → raw JSON) and records what it was asked."""
    answers: dict[str, str] = {}
    asked: list[str] = []

    def gen(text):
        asked.append(text)
        return answers.get(text, '{"do":"none"}')

    monkeypatch.setattr(L, "_GEN", gen)
    return answers, asked


# --- decode / normalize -----------------------------------------------------------------------

def test_decode_takes_the_first_object_and_repairs_it():
    assert decode('{"do":"stop"}') == {"do": "stop"}
    assert decode('```json\n{"do":"stop"}\n```') == {"do": "stop"}
    assert decode('sure: {"do":"keys","keys":["left"]} and more {"x":1}') == {"do": "keys", "keys": ["left"]}
    assert decode("{'do':'scroll','dir':'down'}") == {"do": "scroll", "dir": "down"}
    assert decode('{"do":"keys","keys":["left","down",]}') == {"do": "keys", "keys": ["left", "down"]}
    assert decode('{"do":"keys","keys":["left","down"') == {"do": "keys", "keys": ["left", "down"]}  # cut off
    assert decode('{"do":"app","app":"Tele') == {"do": "app", "app": "Tele"}
    assert decode('{"do":"press","label":"a } b"}') == {"do": "press", "label": "a } b"}


def test_decode_gives_up_on_non_json():
    for raw in ("", "none", "[1, 2]", "{not json at all", "keys: left"):
        assert decode(raw) is None, raw


def test_normalize_keeps_the_schema_only():
    assert normalize({"do": "KEYS", "keys": ["Left", "down x2"]}) == {"do": "keys", "keys": ["left", "down", "down"]}
    assert normalize({"kind": "keys", "keys": "left, right"}) == {"do": "keys", "keys": ["left", "right"]}
    assert normalize({"do": "keys", "keys": ["arrow-left"]}) == {"do": "keys", "keys": ["left"]}
    assert normalize({"do": "keys", "keys": ["jump"]}) is None
    assert normalize({"do": "keys", "keys": ["left"] * 13}) is None
    assert normalize({"do": "keys", "keys": []}) is None
    assert normalize({"do": "space", "dir": "left|right"}) is None  # the schema echoed back
    assert normalize({"do": "scroll", "label": "x"}) is None
    assert normalize({"do": "tempo", "dir": "faster"}) == {"do": "tempo", "dir": "faster"}
    assert normalize({"do": "dance"}) is None
    assert normalize({"do": "press", "label": "one two three four five six"}) is None
    assert normalize(None) is None and normalize(["do"]) is None


# --- checks against the phrase ----------------------------------------------------------------

def test_keys_need_a_word_for_every_key():
    assert summary(from_raw('{"do":"keys","keys":["left","down","down"]}',
                            "а давай-ка налево и потом два раза вниз", APPS)) == ("keys", ("left", "down", "down"))
    assert from_raw('{"do":"keys","keys":["left","up"]}', "налево", APPS) is None  # «up» made up
    assert from_raw('{"do":"keys","keys":["left"]}', "напиши Андрею", APPS) is None


def test_the_phrase_count_wins_over_the_model():
    assert summary(from_raw('{"do":"keys","keys":["down","down"]}', "три раза вниз", APPS)) == \
        ("keys", ("down", "down", "down"))
    assert summary(from_raw('{"do":"keys","keys":["right","right","right"]}', "два раза вправо", APPS)) == \
        ("keys", ("right", "right"))
    assert summary(from_raw('{"do":"keys","keys":["left","left"]}', "влево", APPS)) == ("keys", ("left",))


def test_key_names_map_to_real_keys():
    assert summary(from_raw('{"do":"keys","keys":["enter"]}', "жми ввод", APPS)) == ("keys", ("return",))
    assert summary(from_raw('{"do":"keys","keys":["close"]}', "закрой это окошко", APPS)) == ("keys", ("cmd+w",))
    assert summary(from_raw('{"do":"keys","keys":["back"]}', "вернись назад", APPS)) == ("keys", ("cmd+[",))


def test_apps_must_resolve_and_be_asked_for():
    assert summary(from_raw('{"do":"app","app":"Telegram"}', "открой мне телегу", APPS)) == ("app", "Telegram")
    assert summary(from_raw('{"do":"app","app":"chrome"}', "запусти хромчик", APPS)) == ("app", "Google Chrome")
    assert from_raw('{"do":"app","app":"YouTube"}', "открой ютуб", APPS) is None  # not installed
    assert from_raw('{"do":"app","app":"Slack"}', "ответь Саше в слаке что всё ок", APPS) is None  # a task
    assert from_raw('{"do":"app","app":"Mail"}', "открой последнее письмо от Маши", APPS + ["Mail"]) is None
    assert summary(from_raw('{"do":"app","app":"Safari"}', "can you open safari for me", APPS)) == ("app", "Safari")


def test_press_label_must_be_in_the_phrase_after_a_click_verb():
    assert summary(from_raw('{"do":"press","label":"Продолжить"}', "тыкни в Продолжить", APPS)) == \
        ("press", "Продолжить")
    assert summary(from_raw('{"do":"press","label":"new game"}', "Нажми New Game", APPS)) == ("press", "New Game")
    assert from_raw('{"do":"press","label":"Continue"}', "тыкни в Продолжить", APPS) is None  # translated
    assert from_raw('{"do":"press","label":"Прочитай вслух"}', "Прочитай вслух что на экране", APPS) is None
    assert summary(from_raw('{"do":"press","label":"энтер"}', "нажми энтер", APPS)) == ("keys", ("return",))


def test_space_scroll_stop_tempo_checks():
    assert summary(from_raw('{"do":"space","dir":"right"}', "switch to the desktop on the right", APPS)) == \
        ("space", "right")
    assert from_raw('{"do":"space","dir":"left"}', "налево", APPS) is None
    assert summary(from_raw('{"do":"scroll","dir":"down"}', "листни чуть ниже", APPS)) == ("scroll", "down")
    assert from_raw('{"do":"scroll","dir":"down"}', "прокрути вниз до раздела с ценами", APPS) is None
    assert summary(from_raw('{"do":"stop"}', "не то, отмени", APPS)) == ("stop",)
    assert from_raw('{"do":"stop"}', "открой заметки", APPS) is None
    assert summary(from_raw('{"do":"tempo","dir":"faster"}', "чуть быстрее", APPS)) == ("tempo", "faster")
    assert summary(from_raw('{"do":"tempo","dir":"faster"}', "не так быстро", APPS)) == ("tempo", "slower")
    assert from_raw('{"do":"tempo","dir":"slower"}', "открой заметки", APPS) is None


def test_yes_and_no_must_agree_with_the_words():
    assert summary(from_raw('{"do":"yes"}', "ага, давай", APPS)) == ("yes",)
    assert from_raw('{"do":"yes"}', "погоди, нет", APPS) is None
    assert summary(from_raw('{"do":"no"}', "не, не отправляй", APPS)) == ("no",)
    assert from_raw('{"do":"no"}', "конечно, шли", APPS) is None


def test_none_and_garbage_go_to_the_planner():
    for raw in ('{"do":"none"}', "", "I think you want to open Telegram", '{"do":"app"}'):
        assert from_raw(raw, "открой мне телегу", APPS) is None


# --- routing ----------------------------------------------------------------------------------

def test_regex_first_the_llm_is_not_asked(fake):
    _, asked = fake
    assert summary(L.fast_intent("влево, вниз", APPS)) == ("keys", ("left", "down"))
    assert summary(L.fast_intent("Открой Safari", APPS)) == ("app", "Safari")
    assert summary(L.fast_intent("стоп", APPS)) == ("stop",)
    assert asked == []


def test_the_llm_when_the_regex_has_nothing(fake):
    answers, asked = fake
    answers["а давай-ка налево и потом два раза вниз"] = '{"do":"keys","keys":["left","down","down"]}'
    answers["чуть быстрее"] = '{"do":"tempo","dir":"faster"}'
    assert summary(L.fast_intent("а давай-ка налево и потом два раза вниз", APPS)) == ("keys", ("left", "down", "down"))
    i = L.fast_intent("чуть быстрее", APPS)
    assert i.kind == "tempo" and i.steps == [{"factor": 1.6}]
    assert asked == ["а давай-ка налево и потом два раза вниз", "чуть быстрее"]


def test_the_llm_gets_the_phrase_as_said_without_the_wake_word(fake):
    answers, asked = fake
    answers["тыкни в Продолжить"] = '{"do":"press","label":"Продолжить"}'
    i = L.fast_intent("Меридиан, тыкни в Продолжить", APPS)
    assert asked == ["тыкни в Продолжить"]
    assert i.steps == [{"tool": "pointer", "instruction": 'Click "Продолжить"'}]


def test_an_open_the_regex_cant_resolve_gets_a_second_look(fake):
    answers, asked = fake
    answers["открой мне телегу"] = '{"do":"app","app":"Telegram"}'
    i = L.fast_intent("открой мне телегу", APPS)
    assert i.kind == "app" and i.steps == [{"tool": "app", "name": "Telegram"}]
    assert asked == ["открой мне телегу"]
    assert L.fast_intent("открой папку Прогон доклада", APPS) is None  # the planner


def test_press_of_a_key_name_is_the_key(fake):
    _, asked = fake
    assert summary(L.fast_intent("нажми энтер", APPS)) == ("keys", ("return",))
    assert asked == []


def test_none_goes_to_the_planner(fake):
    answers, _ = fake
    assert L.fast_intent("Напиши Андрею, что созвон переносится", APPS) is None
    answers["найди в интернете рецепт хачапури"] = '{"do":"app","app":"Google Chrome"}'
    assert L.fast_intent("найди в интернете рецепт хачапури", APPS) is None  # no «открой»: a task


def test_yes_no_only_while_a_question_is_open(fake):
    answers, _ = fake
    answers["ага, давай"] = '{"do":"yes"}'
    assert L.fast_intent("ага, давай", APPS) is None
    assert L.fast_intent("ага, давай", APPS, confirm_open=True).kind == "yes"


def test_long_phrases_skip_the_llm(fake):
    _, asked = fake
    long = "открой пожалуйста " + " ".join(["очень"] * 20) + " телегу"
    assert L.parse(long, APPS) is None and asked == []


def test_without_a_model_parse_is_none_and_never_blocks(monkeypatch, tmp_path):
    monkeypatch.setattr(L, "_GEN", None)
    monkeypatch.setattr(L, "LLM", L.LocalLLM(tmp_path / "missing"))
    assert not L.available()
    assert L.parse("открой мне телегу", APPS) is None
    assert summary(L.fast_intent("влево", APPS)) == ("keys", ("left",))


def test_not_loaded_yet_starts_loading_and_answers_none(monkeypatch, tmp_path):
    llm = L.LocalLLM(tmp_path)
    started = []
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "load_soon", lambda: started.append(1))
    monkeypatch.setattr(L, "_GEN", None)
    monkeypatch.setattr(L, "LLM", llm)
    assert L.parse("открой мне телегу", APPS) is None
    assert started == [1]


def test_worker_runs_every_job_on_one_thread(tmp_path):
    import threading

    llm = L.LocalLLM(tmp_path)
    names = {llm._call(lambda: threading.current_thread().name, 5) for _ in range(5)}
    assert names == {"intent-mlx"}
