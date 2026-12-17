"""The second fast layer: a small local LLM (Qwen2.5 Instruct, 4-bit, on MLX) turns a spoken
phrase into the same Intent as intents.match, for free phrasing and ASR noise the regex misses
(«а давай-ка налево и потом два раза вниз», «открой мне телегу», «не то, отмени», «чуть быстрее»).

    fast_intent(text, apps)  regex first (intents.match), then parse(); None → the planner
    parse(text, apps)        the LLM alone; None on any doubt

The model answers one short JSON object (few-shot prompt, greedy, ≤40 new tokens); `decode`
repairs and validates it, and `check` turns it into an Intent only when the phrase itself backs
it up (an arrow needs a direction word, an app must resolve, a label must be in the phrase).

The fixed part of the prompt is prefilled once into a KV cache at load; each phrase only adds its
own ~20 tokens and the cache is trimmed back afterwards. All MLX work runs on ONE thread of its
own (MLX streams are per thread), fed through a queue like voice.Transcriber.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from pathlib import Path

from .intents import SINGLE_KEYS, WAKE, Intent, clean, key, match, resolve_app

log = logging.getLogger(__name__)

MODEL_NAME = "Qwen2.5-0.5B-Instruct-4bit"
MAX_TOKENS = 40
MAX_KEYS = 12
MAX_WORDS = 14  # longer phrases are tasks, not commands: the planner


def default_dir() -> Path:
    env = os.environ.get("MERIDIAN_HANDS_INTENT_MODEL")
    if env:
        return Path(env)
    return Path.home() / "Library/Application Support/Meridian/hands/models" / MODEL_NAME


# --- the prompt -------------------------------------------------------------------------------

SYSTEM = (
    "You turn a short spoken command (Russian or English, maybe misheard) into ONE JSON object. "
    "Schema: {\"do\": one of keys|space|app|scroll|press|stop|tempo|yes|no|none, ...}. "
    "keys: {\"do\":\"keys\",\"keys\":[...]} with items left,right,up,down,enter,esc,space,tab,"
    "back,forward,close,close_all; repeat an item for «два раза», «twice», «пару раз». "
    "space: switch desktop, {\"do\":\"space\",\"dir\":\"left|right\"}. "
    "app: open an application, {\"do\":\"app\",\"app\":\"<app name in English>\"}. "
    "scroll: {\"do\":\"scroll\",\"dir\":\"up|down\"}. "
    "press: click a button, {\"do\":\"press\",\"label\":\"<button text as said>\"}. "
    "stop: stop or cancel. tempo: {\"do\":\"tempo\",\"dir\":\"faster|slower\"}. "
    "yes / no: agreement or refusal. "
    "none: anything else (writing, searching, files, folders, sites, questions, several steps). "
    "Answer with the JSON only."
)

SHOTS: list[tuple[str, str]] = [
    ("а давай-ка налево и потом два раза вниз", '{"do":"keys","keys":["left","down","down"]}'),
    ("вправо-вправо, потом вверх", '{"do":"keys","keys":["right","right","up"]}'),
    ("go left twice", '{"do":"keys","keys":["left","left"]}'),
    ("на лева", '{"do":"keys","keys":["left"]}'),
    ("нажми энтер", '{"do":"keys","keys":["enter"]}'),
    ("закрой это окно", '{"do":"keys","keys":["close"]}'),
    ("вернись назад", '{"do":"keys","keys":["back"]}'),
    ("перейди на рабочий стол справа", '{"do":"space","dir":"right"}'),
    ("switch to the previous desktop", '{"do":"space","dir":"left"}'),
    ("открой мне телегу", '{"do":"app","app":"Telegram"}'),
    ("запусти хромчик", '{"do":"app","app":"Google Chrome"}'),
    ("open the finder", '{"do":"app","app":"Finder"}'),
    ("листни чуть ниже", '{"do":"scroll","dir":"down"}'),
    ("прокрути наверх", '{"do":"scroll","dir":"up"}'),
    ("тыкни в Продолжить", '{"do":"press","label":"Продолжить"}'),
    ("click Sign in", '{"do":"press","label":"Sign in"}'),
    ("не то, отмени", '{"do":"stop"}'),
    ("стоп стоп", '{"do":"stop"}'),
    ("чуть быстрее", '{"do":"tempo","dir":"faster"}'),
    ("помедленней", '{"do":"tempo","dir":"slower"}'),
    ("да, отправляй", '{"do":"yes"}'),
    ("нет, не надо", '{"do":"no"}'),
    ("напиши в телегу маме, что я скоро буду", '{"do":"none"}'),
    ("открой папку загрузки", '{"do":"none"}'),
    ("найди в почте письмо от Маши", '{"do":"none"}'),
    ("сохрани эту картинку на рабочий стол", '{"do":"none"}'),
    ("move this window to the left half", '{"do":"none"}'),
]


PROMPT_STYLE = os.environ.get("MERIDIAN_HANDS_INTENT_PROMPT", "list")


def messages() -> list[dict]:
    """The fixed part: the schema and the examples. "list": the examples as lines in the system
    message (small models copy them better); "chat": as user/assistant turns."""
    if PROMPT_STYLE == "chat":
        out = [{"role": "system", "content": SYSTEM}]
        for said, answer in SHOTS:
            out += [{"role": "user", "content": said}, {"role": "assistant", "content": answer}]
        return out
    lines = "\n".join(f"{said} => {answer}" for said, answer in SHOTS)
    return [{"role": "system", "content": f"{SYSTEM}\nExamples:\n{lines}"}]


# --- the answer: repair, validate, check against the phrase -----------------------------------

KINDS = {"keys", "space", "app", "scroll", "press", "stop", "tempo", "yes", "no", "none"}
KEY_STEPS = {
    "left": ["left"], "right": ["right"], "up": ["up"], "down": ["down"],
    "enter": ["return"], "return": ["return"], "esc": ["escape"], "escape": ["escape"],
    "space": ["space"], "tab": ["tab"],
    "back": ["cmd", "["], "forward": ["cmd", "]"], "close": ["cmd", "w"], "close_all": ["cmd", "alt", "w"],
}
KEY_SAY = {"left": "←", "right": "→", "up": "↑", "down": "↓", "enter": "Enter", "return": "Enter", "esc": "Esc",
           "escape": "Esc", "space": "Пробел", "tab": "Tab", "back": "Назад", "forward": "Вперёд",
           "close": "⌘W", "close_all": "⌘⌥W"}
# What the phrase must contain for each key (stems; ASR-tolerant): no word for it → the model made it up.
KEY_WORDS = {
    "left": r"лев|лева|left|ліво", "right": r"прав|right", "up": r"верх|up\b|вверх|наверх", "down": r"низ|down",
    "enter": r"энтер|ентер|enter|ввод|return|ретерн", "return": r"энтер|ентер|enter|ввод|return",
    "esc": r"эскейп|искейп|ескейп|esc|escape", "escape": r"эскейп|искейп|ескейп|esc|escape",
    "space": r"пробел|space", "tab": r"таб|tab",
    "back": r"назад|back|обратно", "forward": r"вперед|forward",
    "close": r"закр|close", "close_all": r"закр|close",
}
SPACE_WORDS = r"стол|экран|desktop|space|спейс"
SCROLL_WORDS = r"прокрут|листа|листн|листай|пролист|скрол|scroll|ниже|выше|вниз|вверх|наверх|down|up"
STOP_WORDS = r"стоп|стой|хват|отмен|останов|прекрат|не надо|не то|подожди|погоди|stop|cancel|enough|wait|halt|abort"
TEMPO_WORDS = {"faster": r"быстр|faster|speed up|quick|живее|шустр", "slower": r"медлен|slow|не так быстро|тише|спокойн"}
OPEN_WORDS = r"откр|запус|включи|open|launch|start|run\b|покажи|show|переключись на|switch to|go to|перейди в"
NO_WORDS = r"^(нет|не|no|nope|неа)\b|\bнет\b|\bno\b|не надо|не отправ|не шли|отмен|cancel|don'?t"
NOT_APPS = (r"(папк|файл|сайт|страниц|ссылк|документ|письм|вкладк|последн|нов|чат|переписк|диалог|"
            r"folder|file|site|page|link|tab|document|email|mail\b|message|chat|last|new)")
COUNTS = {"два": 2, "две": 2, "пару": 2, "пара": 2, "twice": 2, "two": 2, "2": 2, "три": 3, "трижды": 3,
          "three": 3, "thrice": 3, "3": 3, "четыре": 4, "four": 4, "4": 4, "пять": 5, "five": 5, "5": 5}
REPEATS = re.compile(r"^([a-z_]+)\s*(?:[x×*]\s*(\d+))?$")


def decode(raw: str) -> dict | None:
    """The first JSON object in the model's answer, repaired where it's obviously meant
    (single quotes, a missing closing brace, trailing commas); None if it isn't one."""
    if not raw:
        return None
    s = raw.strip()
    s = re.sub(r"^```(?:json)?\s*|\s*```$", "", s)
    i = s.find("{")
    if i < 0:
        return None
    s = s[i:]
    depth, end, quote = 0, -1, False
    for j, ch in enumerate(s):
        if ch == '"' and (j == 0 or s[j - 1] != "\\"):
            quote = not quote
        elif not quote and ch == "{":
            depth += 1
        elif not quote and ch == "}":
            depth -= 1
            if depth == 0:
                end = j
                break
    if end >= 0:
        s = s[: end + 1]
    else:  # cut off: close what's open
        if quote:
            s += '"'
        s = s.rstrip(", ")
        s += "]" * max(0, s.count("[") - s.count("]")) + "}" * max(1, depth)
    for candidate in (s, s.replace("'", '"'), re.sub(r",\s*([}\]])", r"\1", s.replace("'", '"'))):
        try:
            out = json.loads(candidate)
        except ValueError:
            continue
        return out if isinstance(out, dict) else None
    return None


def normalize(obj: dict | None) -> dict | None:
    """Field names and values in their one spelling; None for anything off the schema."""
    if not isinstance(obj, dict):
        return None
    kind = str(obj.get("do") or obj.get("kind") or obj.get("type") or "").strip().lower()
    if kind not in KINDS:
        return None
    out: dict = {"do": kind}
    if kind == "keys":
        items = obj.get("keys", obj.get("key"))
        if isinstance(items, str):
            items = re.split(r"[,\s]+", items)
        if not isinstance(items, list) or not items:
            return None
        keys: list[str] = []
        for item in items:
            m = REPEATS.match(str(item).strip().lower().replace("arrow", "").replace("-", "_").strip("_ "))
            if not m or m.group(1) not in KEY_STEPS:
                return None
            keys += [m.group(1)] * int(m.group(2) or 1)
        if len(keys) > MAX_KEYS:
            return None
        out["keys"] = keys
    elif kind in ("space", "scroll", "tempo"):
        d = str(obj.get("dir") or obj.get("direction") or "").strip().lower()
        allowed = {"space": ("left", "right"), "scroll": ("up", "down"), "tempo": ("faster", "slower")}[kind]
        if d not in allowed:
            return None
        out["dir"] = d
    elif kind == "app":
        name = str(obj.get("app") or obj.get("name") or "").strip()
        if not name or len(name) > 40:
            return None
        out["app"] = name
    elif kind == "press":
        label = str(obj.get("label") or obj.get("button") or "").strip(" .,!?«»\"'")
        if not label or len(label.split()) > 5:
            return None
        out["label"] = label
    return out


def norm_text(text: str) -> str:
    return clean(text)


def spoken(text: str) -> str:
    """The phrase as said (case and punctuation kept), without a leading wake phrase."""
    t = " ".join(text.split())
    low = t.lower()
    for w in WAKE:
        if low.startswith(w):
            return t[len(w):].lstrip(" ,.!:-")
    return t


CLICK_VERBS = r"(нажм|наж|жми|кликн|клацн|тыкн|ткн|щелкн|щёлкн|click|press|tap|hit)\w*"


def label_in(text: str, label: str) -> str | None:
    """The label as said in the phrase (case kept), or None when it isn't there."""
    low = text.lower().replace("ё", "е")
    want = label.lower().replace("ё", "е")
    i = low.find(want)
    if i >= 0:
        return text[i:i + len(want)]
    # A label in other words (the model translated or reworded it): not trusted.
    return None


def resolve(name: str, apps: list[str]) -> str | None:
    """intents.resolve_app, plus a name that is a whole word of exactly one app («Chrome» → Google Chrome)."""
    real = resolve_app(name, apps)
    if real is not None:
        return real
    low = clean(name)
    hits = [a for a in apps if low and re.search(rf"\b{re.escape(low)}\b", a.lower())]
    return hits[0] if len(hits) == 1 else None


def repeat_count(keys: list[str], t: str) -> list[str]:
    """«три раза вниз» with one key named once: the phrase's count wins over the model's
    (small models miscount repeats)."""
    if len(set(keys)) != 1:
        return keys
    k = keys[0]
    mentions = len(re.findall(KEY_WORDS[k], t))
    counts = [COUNTS[w] for w in t.split() if w in COUNTS]
    if mentions == 1 and len(counts) == 1 and re.search(r"раз|times|twice|thrice|трижды", t):
        return [k] * counts[0]
    if mentions == 1 and not counts:
        return [k]
    return keys


def check(obj: dict, text: str, apps: list[str]) -> Intent | None:
    """The Intent, when the phrase backs the model's answer up; None on any doubt."""
    t = norm_text(text)
    kind = obj["do"]
    if kind == "none":
        return None
    if kind == "keys":
        for k in set(obj["keys"]):
            if not re.search(KEY_WORDS[k], t):
                log.info("intent llm: %r has no word for %s", text, k)
                return None
        keys = repeat_count(obj["keys"], t)
        steps = [key(*KEY_STEPS[k]) for k in keys]
        return Intent("keys", steps, " ".join(KEY_SAY[k] for k in keys))
    if kind == "space":
        if not re.search(SPACE_WORDS, t):
            return None
        d = obj["dir"]
        return Intent("space", [key("ctrl", d)], "Рабочий стол " + ("←" if d == "left" else "→"))
    if kind == "app":
        if not re.search(OPEN_WORDS, t):  # «ответь Саше в слаке»: the app is named, but it's a task
            return None
        tail = re.split(OPEN_WORDS, re.sub(r"\b(пожалуйста|мне|ка|please|for me|can you|could you)\b", " ", t))[-1].split()
        if len(tail) > 3 or (tail and re.match(NOT_APPS, tail[0])):  # «открой последнее письмо от Маши»
            return None
        real = resolve(obj["app"], apps)
        if real is None:
            return None
        return Intent("app", [{"tool": "app", "name": real}], f"Открываю {real}")
    if kind == "scroll":
        if not re.search(SCROLL_WORDS, t) or re.search(r"\bдо\b|\buntil\b|\btill\b|\bпока\b|\bнайд|\bfind", t):
            return None  # «прокрути до цен»: scrolling to something is the planner's
        down = obj["dir"] == "down"
        return Intent("scroll", [{"tool": "scroll_here", "ticks": -8 if down else 8}], "Прокрутка " + ("↓" if down else "↑"))
    if kind == "press":
        label = label_in(text, obj["label"])
        if label is None:
            return None
        before = text[: text.lower().replace("ё", "е").find(label.lower().replace("ё", "е"))]
        if not re.search(CLICK_VERBS, before.lower()):  # «нажми/кликни/тыкни … <label>», nothing else
            return None
        if clean(label) in SINGLE_KEYS:  # «нажми энтер» is a key, not a button
            return Intent("keys", [key(*SINGLE_KEYS[clean(label)])], clean(label))
        return Intent("press", [{"tool": "pointer", "instruction": f'Click "{label}"'}], f"Нажимаю «{label}»")
    if len(t.split()) > 8:  # stop / tempo / yes / no are short
        return None
    if kind == "stop":
        return Intent("stop", say="Стоп") if re.search(STOP_WORDS, t) else None
    if kind == "tempo":
        d = obj["dir"]
        other = "slower" if d == "faster" else "faster"
        if re.search(TEMPO_WORDS["slower"], t):  # «не так быстро» is slower, whatever the model says
            d = "slower"
        elif not re.search(TEMPO_WORDS[d], t) or re.search(TEMPO_WORDS[other], t):
            return None
        return Intent("tempo", [{"factor": 1.6 if d == "faster" else 0.6}], "Быстрее" if d == "faster" else "Медленнее")
    said_no = bool(re.search(NO_WORDS, t))
    if kind == "yes":
        return None if said_no else Intent("yes", say="Да")
    if kind == "no":
        return Intent("no", say="Нет") if said_no else None
    return None


def from_raw(raw: str, text: str, apps: list[str]) -> Intent | None:
    obj = normalize(decode(raw))
    if obj is None:
        if raw:
            log.info("intent llm: unusable answer %r for %r", raw, text)
        return None
    return check(obj, text, apps)


# --- the model, on one thread of its own ------------------------------------------------------

class LocalLLM:
    """Qwen2.5 Instruct (4-bit, MLX) with the fixed prompt prefilled once. Every MLX call runs on
    the worker thread; callers wait on a queue (with a timeout, so the UI never hangs on it)."""

    def __init__(self, model_dir: Path | None = None) -> None:
        import queue  # noqa: PLC0415

        self.model_dir = Path(model_dir) if model_dir else default_dir()
        self.model = None
        self.tokenizer = None
        self.cache = None
        self.prefix_len = 0
        self.load_seconds = 0.0
        self.jobs: queue.Queue = queue.Queue()
        self.worker: threading.Thread | None = None
        self.lock = threading.Lock()
        self.loading = False

    def available(self) -> bool:
        d = self.model_dir
        if not ((d / "model.safetensors").exists() and (d / "config.json").exists() and (d / "tokenizer.json").exists()):
            return False
        try:
            import mlx_lm  # noqa: F401, PLC0415
        except ImportError:
            return False
        return True

    @property
    def loaded(self) -> bool:
        return self.model is not None

    def _ensure_worker(self) -> None:
        with self.lock:
            if self.worker is None or not self.worker.is_alive():
                self.worker = threading.Thread(target=self._run, daemon=True, name="intent-mlx")
                self.worker.start()

    def _run(self) -> None:
        while True:
            fn, box, done = self.jobs.get()
            try:
                box["value"] = fn()
            except BaseException as error:  # noqa: BLE001 - handed to the caller
                box["error"] = error
            finally:
                done.set()

    def _call(self, fn, timeout: float):
        self._ensure_worker()
        if threading.current_thread() is self.worker:
            return fn()
        box: dict = {}
        done = threading.Event()
        self.jobs.put((fn, box, done))
        if not done.wait(timeout):
            raise TimeoutError("intent model didn't answer")
        if "error" in box:
            raise box["error"]
        return box.get("value")

    def _load_here(self):
        if self.model is not None:
            return
        import mlx.core as mx  # noqa: PLC0415
        from mlx_lm import load  # noqa: PLC0415
        from mlx_lm.models.cache import make_prompt_cache  # noqa: PLC0415

        t = time.perf_counter()
        model, tokenizer = load(str(self.model_dir))
        prefix = tokenizer.apply_chat_template(messages(), tokenize=False)
        ids = tokenizer.encode(prefix, add_special_tokens=False)
        cache = make_prompt_cache(model)
        model(mx.array(ids)[None], cache=cache)
        mx.eval([c.state for c in cache])
        self.model, self.tokenizer, self.cache, self.prefix_len = model, tokenizer, cache, len(ids)
        self.prefix = prefix
        self._generate_here("влево")  # warm the kernels
        self.load_seconds = time.perf_counter() - t
        log.info("intent llm: %s loaded in %.1f s (prompt %d tokens)", self.model_dir.name, self.load_seconds, len(ids))

    def load(self, timeout: float = 120.0) -> None:
        """Load now and wait (the eval tool, tests on a real model)."""
        self._call(self._load_here, timeout)

    def load_soon(self) -> None:
        """Start loading in the background; parse() answers None until it's ready."""
        with self.lock:
            if self.loading or self.model is not None:
                return
            self.loading = True

        def job():
            try:
                self._load_here()
            except Exception:  # noqa: BLE001
                log.exception("intent llm: load failed")
            finally:
                self.loading = False

        self._ensure_worker()
        self.jobs.put((job, {}, threading.Event()))

    def _generate_here(self, text: str) -> str:
        import mlx.core as mx  # noqa: PLC0415
        from mlx_lm.generate import generate_step  # noqa: PLC0415
        from mlx_lm.models.cache import trim_prompt_cache  # noqa: PLC0415

        tok = self.tokenizer
        full = tok.apply_chat_template(messages() + [{"role": "user", "content": text}],
                                       tokenize=False, add_generation_prompt=True)
        if not full.startswith(self.prefix):
            raise RuntimeError("chat template doesn't extend the cached prefix")
        ids = tok.encode(full[len(self.prefix):], add_special_tokens=False)
        out: list[int] = []
        eos = set(tok.eos_token_ids) if getattr(tok, "eos_token_ids", None) else {tok.eos_token_id}
        try:
            for token, _ in generate_step(mx.array(ids), self.model, max_tokens=MAX_TOKENS,
                                          sampler=lambda logits: mx.argmax(logits, axis=-1),
                                          prompt_cache=self.cache):
                token = int(token)
                if token in eos:
                    break
                out.append(token)
                if _closed(tok.decode(out)):
                    break
        finally:
            added = self.cache[0].offset - self.prefix_len
            if added > 0:
                trim_prompt_cache(self.cache, added)
        return tok.decode(out)

    def generate(self, text: str, timeout: float = 2.0) -> str:
        return self._call(lambda: self._generate_here(text), timeout)


def _closed(s: str) -> bool:
    depth, quote = 0, False
    for j, ch in enumerate(s):
        if ch == '"' and (j == 0 or s[j - 1] != "\\"):
            quote = not quote
        elif not quote and ch == "{":
            depth += 1
        elif not quote and ch == "}":
            depth -= 1
            if depth == 0:
                return True
    return False


LLM: LocalLLM | None = None
_GEN = None  # a test hook: a callable(text) -> raw answer, instead of the model


def _llm() -> LocalLLM:
    global LLM  # noqa: PLW0603
    if LLM is None:
        LLM = LocalLLM()
    return LLM


def available() -> bool:
    return _GEN is not None or _llm().available()


def load(timeout: float = 120.0) -> None:
    if _GEN is None:
        _llm().load(timeout)


def load_soon() -> None:
    """Start loading in the background (≈1 s); a no-op without the model or once loaded."""
    if _GEN is None and _llm().available():
        _llm().load_soon()


def parse(text: str, apps: list[str], timeout: float = 1.0) -> Intent | None:
    """The LLM's reading of the phrase as an Intent, or None (not loaded yet, not sure, a task for
    the planner). Never blocks on loading: the first call starts it in the background."""
    rest = spoken(text)
    if not rest or len(rest.split()) > MAX_WORDS:
        return None
    if _GEN is not None:
        raw = _GEN(rest)
    else:
        llm = _llm()
        if not llm.available():
            return None
        if not llm.loaded:
            llm.load_soon()
            return None
        t = time.perf_counter()
        try:
            raw = llm.generate(rest, timeout)
        except Exception as error:  # noqa: BLE001
            log.warning("intent llm: %s", error)
            return None
        log.info("intent llm: %r -> %r in %.0f ms", rest, raw, (time.perf_counter() - t) * 1000)
    return from_raw(raw, rest, apps)


LLM_MAX_WORDS = 5  # the local model only for short commands; longer or ambiguous phrases go to the planner
STOP_WORDS = re.compile(r"\b(стоп|стой|хватит|останов\w*|прекрати\w*|отмен\w*|пауза|stop|enough|cancel|halt|pause)\b")
POINTER_WORDS = re.compile(r"\b(мыш[ькеиуо]\w*|курсор\w*|mouse|cursor|pointer)\b")
INSIDE_APP = re.compile(r"\b(чат\w*|chat|канал\w*|channel|тред\w*|thread|переписк\w*|диалог\w*|спейс\w*|space|вкладк\w*|tab)\b")


def named_in(app: str, text: str) -> bool:
    """The app is named in the phrase itself (a word that resolves to exactly it), not guessed."""
    t = clean(text)
    if app.lower() in t:
        return True
    words = [w for w in re.findall(r"[\w-]+", t) if len(w) >= 3]
    words += [w[:-1] for w in words if len(w) >= 5]  # «телегу» → «телег» (Russian endings)
    chunks = words + [" ".join(p) for p in zip(words, words[1:])]
    return any(resolve_app(c, [app]) == app for c in chunks)


def trusted(intent: Intent | None, text: str, by_model: bool) -> Intent | None:
    """A fast-path intent only when it's safe to act without the planner."""
    if intent is None:
        return None
    t = clean(text)
    if intent.kind in ("keys", "scroll") and POINTER_WORDS.search(t):
        return None  # «переведи мышку влево»: the mouse, not the arrow keys; the planner moves it
    n = len(spoken(text).split())
    if by_model and n > LLM_MAX_WORDS:
        plain = intent.kind in ("tempo", "scroll") or (intent.kind == "keys" and all(
            len(st.get("keys", [])) == 1 for st in intent.steps))  # arrows and single keys, no shortcuts
        if not plain or n > MAX_WORDS:
            return None
    if intent.kind == "app":
        name = intent.steps[0].get("name")
        if name is not None and (not named_in(name, text) or (INSIDE_APP.search(t) and name.lower() not in t)):
            return None  # «открой чат инфраструктура» is a chat in the front app, not ChatGPT
    if intent.kind == "stop" and not STOP_WORDS.search(t):
        return None  # «закрой кодекс», «вернись туда, где был» are tasks, not a stop
    if by_model and intent.kind == "press":
        m = re.search(r'Click "(.*)"', intent.steps[0].get("instruction", ""))
        label = clean(m.group(1)) if m else ""
        if not label or label not in t:
            return None
    return intent


def fast_intent(text: str, apps: list[str], confirm_open: bool = False) -> Intent | None:
    intent = _fast_intent(text, apps, confirm_open)
    by_model = getattr(intent, "_by_model", False)
    return trusted(intent, text, by_model)


def _fast_intent(text: str, apps: list[str], confirm_open: bool = False) -> Intent | None:
    """Regex first, then the LLM; None means the planner. An «открой X» the regex caught but no app
    matches gets a second look from the LLM («открой мне телегу»). Yes/no only while a question
    is open (`confirm_open`), otherwise they're nothing to do here."""
    intent = match(text)
    if intent is not None and intent.kind == "press":  # «нажми энтер»: the key, not a button called so
        m = re.search(r'Click "(.*)"', intent.steps[0].get("instruction", ""))
        name = clean(m.group(1)) if m else ""
        if name in SINGLE_KEYS:
            return Intent("keys", [key(*SINGLE_KEYS[name])], name)
    if intent is not None and intent.kind == "app" and "name" in intent.steps[0]:
        real = resolve_app(intent.steps[0]["name"], apps)
        if real is not None:
            return Intent("app", [{"tool": "app", "name": real}], f"Открываю {real}")
        intent = None
    if intent is not None:
        return intent
    intent = parse(text, apps)
    if intent is not None and intent.kind in ("yes", "no") and not confirm_open:
        return None
    if intent is not None:
        intent._by_model = True
    return intent


def summary(intent: Intent | None):
    """A comparable shape for tests and the eval: None, ("keys", ("left", "cmd+w")), ("app", name),
    ("space"|"scroll"|"tempo", dir), ("press", label), ("stop",), ("yes",), ("no",)."""
    if intent is None:
        return None
    k = intent.kind
    if k == "keys":
        return ("keys", tuple("+".join(s["keys"]) for s in intent.steps))
    if k == "space":
        return ("space", intent.steps[0]["keys"][1])
    if k == "app":
        return ("app", intent.steps[0].get("name") or intent.steps[0].get("target"))
    if k == "scroll":
        return ("scroll", "down" if intent.steps[0]["ticks"] < 0 else "up")
    if k == "tempo":
        return ("tempo", "faster" if intent.steps[0]["factor"] > 1 else "slower")
    if k == "press":
        m = re.search(r'Click "(.*)"', intent.steps[0]["instruction"])
        return ("press", m.group(1) if m else "")
    return (k,)
