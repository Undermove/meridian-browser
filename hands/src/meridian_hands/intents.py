"""The fast path: direct spoken commands become steps at once, without the planner (RU/EN).

match(text) -> Intent | None. Anything it doesn't know goes to the planner. Arrow words
are also matched on partial transcripts (act while speaking): `arrows(text)` gives every arrow
said so far, so the caller runs only the new ones.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

WAKE = ("меридиан", "спейс дайв", "спейсдайв", "space dive", "spacedive", "meridian")

ARROW_WORDS = {
    "влево": "left", "налево": "left", "лево": "left", "left": "left",
    "вправо": "right", "направо": "right", "право": "right", "right": "right", "права": "right", "prava": "right",
    "лева": "left", "leva": "left", "вверх": "up", "верх": "up", "вниз": "down", "низ": "down",
    "вверх": "up", "наверх": "up", "up": "up",
    "вниз": "down", "down": "down",
}
FILLERS = {"и", "потом", "еще", "then", "and", "again", "раз", "давай", "да", "супер", "ага", "окей", "ok", "теперь", "так",
           "отлично", "хорошо", "ну", "now", "а", "сделай", "жми", "иди", "ход", "двигай", "go", "press", "move"}
SINGLE_KEYS = {
    "enter": ["return"], "энтер": ["return"], "ввод": ["return"], "return": ["return"],
    "escape": ["escape"], "эскейп": ["escape"], "эскейп.": ["escape"], "esc": ["escape"],
    "пробел": ["space"], "space": ["space"], "tab": ["tab"], "таб": ["tab"],
}


@dataclass
class Intent:
    kind: str                      # keys | tab | space | app | scroll | volume | press | stop
    steps: list[dict] = field(default_factory=list)
    say: str = ""


def clean(text: str) -> str:
    t = text.lower().replace("ё", "е")
    t = re.sub(r"[^\w\s'-]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t


POLITE = re.compile(r"\b(пожалуйста|можешь|можете|мне|ка|please|can you|could you)\b")
INFINITIVES = {"открыть": "открой", "закрыть": "закрой", "перейти": "перейди", "нажать": "нажми",
               "прокрутить": "прокрути", "запустить": "запусти", "переключиться": "переключись", "вернуться": "вернись"}


def strip_wake(text: str) -> tuple[str, bool]:
    """The command without a leading wake phrase or politeness («можешь, пожалуйста, открыть мне…»),
    and whether a wake phrase was there."""
    t = clean(text)
    woke = False
    for w in WAKE:
        if t.startswith(w):
            t, woke = t[len(w):].strip(" ,"), True
            break
    t = re.sub(r"\s+", " ", POLITE.sub(" ", t)).strip()
    t = " ".join(INFINITIVES.get(w, w) for w in t.split())
    return t, woke


def arrows(text: str) -> list[str]:
    """Every arrow said in this text, in order (for acting while the person speaks)."""
    words = [w for w in clean(text).split() if w not in FILLERS]
    # Only a run of arrows counts: "прокрути вниз страницы" in a sentence isn't one.
    if words and all(w in ARROW_WORDS for w in words):
        return [ARROW_WORDS[w] for w in words]
    return []


def key(*names: str) -> dict:
    return {"tool": "key", "keys": list(names)}


# Whole phrases only, never a part of one: «скопируй это в письмо маме» is a task for the planner.
# kind "tab": only with a web browser in front (the caller checks), the same keys mean other things elsewhere.
SHORTCUTS = (
    ("tab", r"(открой |создай )?(новую|новая) вкладку?|(open )?(a )?new tab", ("cmd", "t"), "Новая вкладка"),
    ("tab", r"закрой( эту| текущую)? вкладку|close( the| this)? tab", ("cmd", "w"), "Закрываю вкладку"),
    ("tab", r"(верни|открой|восстанови) (последнюю )?закрытую вкладку|reopen( the)?( last)?( closed)? tab",
     ("cmd", "shift", "t"), "Возвращаю вкладку"),
    ("tab", r"(обнови|перезагрузи)( эту| текущую)?( страницу| вкладку)?|(reload|refresh)( the| this)?( page| tab)?",
     ("cmd", "r"), "Обновляю"),
    ("keys", r"(скопируй|копируй)( это| выделенное)?|copy( this| that| it)?", ("cmd", "c"), "Копирую"),
    ("keys", r"(вставь|вставляй)( это| сюда| скопированное)?|paste( this| that| it)?( here)?", ("cmd", "v"), "Вставляю"),
    ("keys", r"(на |во )?(весь|полный) экран|(открой|разверни|сделай)( это| окно)? (на|во) (весь|полный) экран|"
             r"(go |enter |exit )?full ?screen", ("ctrl", "cmd", "f"), "Весь экран"),
    ("keys", r"сверни( это| текущее)? окно|minimi[sz]e( the| this)?( window)?", ("cmd", "m"), "Сворачиваю"),
)
VOLUME = (
    (r"(сделай )?(по)?громче|(прибавь|увеличь) (звук|громкость)|louder|(turn )?(the )?volume up|turn (it|the volume) up",
     12, "Громче"),
    (r"(сделай )?(по)?тише|(убавь|уменьши) (звук|громкость)|quieter|(turn )?(the )?volume down|turn (it|the volume) down",
     -12, "Тише"),
    (r"(выключи|отключи|убери) звук|без звука|mute( the)?( sound| volume)?", "off", "Без звука"),
    (r"(включи|верни) звук|unmute( the)?( sound| volume)?", "on", "Звук включён"),
)


def match(text: str) -> Intent | None:
    t, _ = strip_wake(text)
    if not t:
        return None
    if t in ("стоп", "stop", "хватит", "остановись", "стой", "достаточно", "enough", "все хватит", "хватит играть"):
        return Intent("stop", say="Стоп")
    if re.fullmatch(r"(еще |ещё |even |а )?(быстрее|побыстрее|faster|быстрей)", t):
        return Intent("tempo", [{"factor": 1.6}], "Быстрее")
    if re.fullmatch(r"(еще |ещё |а )?(медленнее|помедленнее|slower|медленней)", t):
        return Intent("tempo", [{"factor": 0.6}], "Медленнее")
    a = arrows(t)
    if a:
        return Intent("keys", [key(x) for x in a], " ".join({"left": "←", "right": "→", "up": "↑", "down": "↓"}[x] for x in a))
    if t in SINGLE_KEYS:
        return Intent("keys", [key(*SINGLE_KEYS[t])], t)
    if re.fullmatch(r"(закрой|закрыть) (все|всё) окна( finder| финдера)?|close all( the)? windows", t):
        return Intent("keys", [key("cmd", "alt", "w")], "⌘⌥W")
    if re.fullmatch(r"(закрой|закрыть)( это)? окно|close( the| this)? window", t):
        return Intent("keys", [key("cmd", "w")], "⌘W")
    if re.fullmatch(r"(вернись|верни|вернёмся|вернемся|go back|return)( обратно| назад| back)?(,? туда,? где (ты |мы |я )?(был|были|была))?", t):
        return Intent("back", [], "Возвращаюсь")
    if re.search(r"\b(предыдущ|прошл|лев)\w* (рабоч\w* )?(стол|экран)|previous (desktop|space)", t) or (
            re.search(r"\b(сосед|следующ)\w* \w*(рабоч\w* )?(стол|экран)", t) and re.search(r"\bслева\b|\bвлево\b", t)):
        if len(t.split()) <= 9:
            return Intent("space", [key("ctrl", "left")], "Рабочий стол ←")
    if re.search(r"\b(сосед|следующ|прав)\w* \w*(рабоч\w* )?(стол|экран)|next (desktop|space)", t) and len(t.split()) <= 9:
        return Intent("space", [key("ctrl", "right")], "Рабочий стол →")
    if t in ("назад", "back", "go back"):
        return Intent("keys", [key("cmd", "[")], "Назад")
    if t in ("вперед", "forward", "go forward"):
        return Intent("keys", [key("cmd", "]")], "Вперёд")
    for kind, pattern, keys, say in SHORTCUTS:
        if re.fullmatch(pattern, t):
            return Intent(kind, [key(*keys)], say)
    for pattern, change, say in VOLUME:
        if re.fullmatch(pattern, t):
            return Intent("volume", [{"tool": "volume", "change": change}], say)
    m = re.fullmatch(r"(прокрути|пролистай|листай|scroll)( страницу| page)? (вниз|вверх|down|up)", t)
    if m:
        down = m.group(3) in ("вниз", "down")
        return Intent("scroll", [{"tool": "scroll_here", "ticks": -8 if down else 8}], "Прокрутка " + ("↓" if down else "↑"))
    m = re.fullmatch(r"(открой|запусти|open|launch) (приложение |app )?(.+)", t)
    if m and len(m.group(3).split()) <= 3 and not re.match(
            r"(папк|файл|сайт|страниц|ссылк|документ|письм|вкладк|folder|file|site|page|link|tab|the )", m.group(3)):
        return Intent("app", [{"tool": "app", "name": m.group(3)}], f"Открываю {m.group(3)}")
    m = re.fullmatch(r"(нажми|кликни|щелкни|click|press)( на| on)? (кнопку |button )?(.+)", t)
    if m and len(m.group(4).split()) <= 5:
        label = text_after(text, m.group(4))
        return Intent("press", [{"tool": "pointer", "instruction": f'Click "{label}"'}], f"Нажимаю «{label}»")
    return None


def text_after(original: str, cleaned_tail: str) -> str:
    """The label as the person said it (case kept), found in the original text."""
    low = original.lower().replace("ё", "е")
    i = low.find(cleaned_tail.split()[0]) if cleaned_tail else -1
    out = original[i:] if i >= 0 else cleaned_tail
    return out.strip(" .,!?«»\"")


TRANSLIT = {"а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ж": "zh", "з": "z", "и": "i", "й": "y",
            "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
            "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sch", "ъ": "", "ы": "y", "ь": "", "э": "e",
            "ю": "yu", "я": "ya"}
KNOWN = {"хром": "Google Chrome", "телеграм": "Telegram", "телеграмм": "Telegram", "финдер": "Finder",
         "сафари": "Safari", "почта": "Mail", "заметки": "Notes", "календарь": "Calendar", "терминал": "Terminal",
         "настройки": "System Settings", "системные настройки": "System Settings", "меридиан": "Meridian",
         "холст": "Holst", "слак": "Slack", "зум": "zoom.us", "музыка": "Music", "фото": "Photos"}


def latin(text: str) -> str:
    return "".join(TRANSLIT.get(ch, ch) for ch in text.lower())


def resolve_app(spoken: str, names: list[str]) -> str | None:
    """The app the person means: exact, a known Russian name, or the closest name by spelling
    and transliteration (Холст → Holst, Телеграм → Telegram)."""
    import difflib  # noqa: PLC0415

    s = clean(spoken)
    s = re.sub(r"^(приложение|программу|программа|app|the) ", "", s)
    if not s:
        return None
    lows = {n.lower(): n for n in names}
    if s in lows:
        return lows[s]
    for word in (s, s.split()[0] if s.split() else s):
        if word in KNOWN and KNOWN[word].lower() in lows:
            return lows[KNOWN[word].lower()]
    best, score = None, 0.0
    for low, name in lows.items():
        for cand in (s, latin(s)):
            r = difflib.SequenceMatcher(None, cand, low).ratio()
            if low.startswith(cand) and len(cand) >= 3:
                r = max(r, 0.9)
            if r > score:
                best, score = name, r
    return best if score >= 0.78 else None


def split_stop(text: str) -> tuple[bool, str]:
    """«Ладно, хватит играть. Давай лучше откроем холст.» → (True, "Давай лучше откроем холст"):
    a phrase that starts with a stop and goes on with a new request."""
    parts = [p.strip() for p in re.split(r"[.!?]+", text) if p.strip()]
    if len(parts) > 1:
        first = re.sub(r"^(ладно|ну|ок|окей|так|все|всё)[ ,]+", "", clean(parts[0]))
        m = match(first)
        if m is not None and m.kind == "stop":
            return True, ". ".join(parts[1:])
    return False, text
