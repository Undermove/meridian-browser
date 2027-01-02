"""The planning loop: a big model looks at the screen and plans; Dexter-1 does the pointer work.

Each round: frame -> planner (JSON: what to say, steps, done) -> steps run -> new frame.
The planner sees the result of every round, so it verifies and corrects; Dexter
never has to know when the whole task is done, and a scroll stops when the text
the planner named is on screen (ocr.shows).

`ask(prompt, image_path) -> str` is injected: `claude -p` here, Meridian's own AI
backend when the sidecar runs inside Meridian.
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from . import ocr
from .actuators import Actuator, Stopped
from .pitfalls import NotATarget, session_problem
from .safety import GUARD, HAND_OVER, PermissionDialog, goal_asks_to_deny
from .engine import Engine
from .frames import Source

log = logging.getLogger(__name__)

MAX_ROUNDS = 12
MAX_STEPS_PER_ROUND = 12  # a batch may cross screens (OpenSkydive): pointer steps wait for their targets
PLANNER_MAX_SIDE = 768  # smaller frames plan faster; the AX summary carries the labels
PLANNER_TEXT_SIDE = 448  # when the screen reads well as text, the picture is only a glance
POINTER_TIMEOUT_S = 12.0
SCROLL_TIMEOUT_S = 8.0

SYSTEM = """You drive a Mac for the person. A fast pointer model does the clicks. You see the screen image.
Reply with ONE JSON object, steps FIRST:
{"steps":[...up to 12...],"say":"<short, in the task's language>","done":<true only if THIS image shows the task done, exactly as asked: the right folder, the right file>,"failed":<true when it can't be done: then say why; never done:true for a goal that wasn't met>}
Steps:
{"tool":"pointer","instruction":"Click the \\"Submit\\" button"} one target; verb first (Click/Double-click/Right-click/Drag/Scroll); quote visible text; say where if ambiguous
{"tool":"pointer","instruction":"Scroll down the \\"Country\\" list","until_text":"Uruguay"} scrolling to find something: always until_text
{"tool":"scroll","x":420,"y":300,"ticks":-5} wheel at a pixel of THIS image, negative = down
{"tool":"drag","from":[300,200],"to":[520,340]} press, move and release between pixels of THIS image (drawing shapes, sliders, moving things); {"tool":"click","x":420,"y":300} one click at a pixel, for canvases and spots without a label; {"tool":"move","x":420,"y":300} moves the mouse pointer there without clicking (hover; «наведи/передвинь мышку»: the mouse, never arrow keys; its position is given below)
{"tool":"type","text":"hi"} into the focused field (click it first) | {"tool":"key","keys":["enter"]} | {"tool":"wait","seconds":1}
{"tool":"display","index":1} switches which MONITOR you see and act on (the list is below; Desktop icons are on the main one). Only with 2+ displays and words that clearly mean a monitor.
In Russian «экран», «рабочий стол», «соседний/следующий экран» usually mean a Space (desktop): switch Spaces with {"tool":"key","keys":["ctrl","right"]} / ["ctrl","left"].
{"tool":"open","target":"https://… | ~/Desktop/Видео | tg://resolve?domain=…"} opens a URL, file or folder directly (faster than clicking)
{"tool":"annotate","text":"…","x":420,"y":300,"color":"red","size":28} writes on the screen at a pixel of THIS image; {"tool":"annotate","clear":true} removes it. For explaining and drawing attention.
To talk (questions, «ты меня слышишь?»), put the answer in "say" with done:true and no steps.
For search boxes (chat lists, Finder, Settings, mail) type the name and press Return rather than hunting visually.
{"tool":"repeat","keys":["left","down","right","down"],"moves":60,"rate":10} plays a key cycle fast with no thinking in between (games, repeated presses); check the result in the next frame and send another repeat. «быстрее/медленнее» change its pace live.
{"tool":"ax","id":"e7","do":"press|click|set","value":"…"} acts on an element of the screen-as-text by id in milliseconds: press buttons, click rows/cells, set text fields. PREFER these over pointer steps; pointer (Dexter) only for things not in the list (canvas, games, video).
Add "expect":{"text":"<a label or title that shows when it worked>"} to the reply: when it appears after your steps the task ends with no extra round. Plan the whole script at once.
Editing text by reference (documents, notes, mail, fields): {"tool":"select","text":"чудное мгновенье","nth":1} selects exactly those words in the focused text (click into the text first); then type to replace it, or format it ({"tool":"key","keys":["cmd","b"]} bold, ["cmd","i"] italic, or {"tool":"menu","path":["Format","Font","Bold"]}). {"tool":"caret","after":"…"} / {"tool":"caret","before":"…"} puts the cursor there (no text: the end). To move a line or stanza: select it, ⌘X, caret, ⌘V. «это/вот это слово» = the word the person just mentioned or the current selection.
{"tool":"menu","path":["Format","Font","Bold"]} presses a menu bar item by its names (any app; the reliable way to reach a command).
{"tool":"windows"} lists the windows on the current Space (app: title); its result comes back to you in the next round
{"tool":"app","name":"Finder"} brings that app to the front (starts it if needed). Keys and typing go to the FRONTMOST app (its name is in the menu bar): bring the right one forward first.
Stay in the window you are working in: never press buttons or shortcuts that move the page to another window, Space or browser (e.g. «Open in <Space>», ⌘O in Meridian) unless asked.
Web apps (Google Docs, Sheets, Figma, Notion…): never guess the app's keyboard shortcuts (they differ from the desktop ones and do harm); use the app's own menus and toolbar by name. Never press ⌘⌥Z (it toggles Docs' screen-reader mode; the hands manage it).
Google Docs editing (its page is a canvas; clicks by eye miss lines in dense text): select exact words or a whole line = {"tool":"select","text":"<the words exactly as in the document>"}: the hands walk the document by keyboard and the result says what Docs itself reports as selected (check it). Never ⌘F to select (its box often doesn't take the typing, which then lands in the text). Replace a line or words = select them, then type the new text (the selection is replaced, the rest keeps its formatting). Several lines (a stanza) = select its first line, then shift+down until the step result shows the whole stanza selected; ⌘X; select the target line, press left (caret at its start); ⌘V. «над стихом / в начале» = the very top: ⌘↑, Return, up, then type. Styles: Формат › Стили абзацев › Заголовок 1 (or the «Обычный текст» style box). Then format with ⌘B/⌘I or a menu by name. Pointer steps (double-click a word, drag) only when select fails. Undo (⌘Z, Правка › Отменить, the toolbar button) only for your own edits in this task. If Docs reports nothing, turn on Инструменты › Специальные возможности › «Включить поддержку дисплея Брайля» once.
The task is a speech transcript and may contain mishearings: map odd words by sound and context («штрафу» → «строфу», «растишее» → «четверостишие»). Ask one short question only if it is truly ambiguous.
After Return or Send, a step result may carry "CHECK: …": trust it over your guess, and say plainly whether it was sent. Never press ↑ in an empty message field of a chat (it edits your last message).
Before opening anything, look at what is in front: if the target is already there (the same site, an empty new document of that kind, a tab with that title), use it instead of opening another.
«Новый документ / новая заметка» with no app named and no answer earlier in this session: ask once «Где: TextEdit, Заметки или Google Документы?» (done:true, no steps); after that use the answer.
Never select all (⌘A) to retype or reformat text: edit the exact range. Multi-line text: type it as it should look; each line break becomes Return.
When an ax press reports "pressed", look at the next screen text for its result before trying another way; don't redo a step that worked.
Do what was asked literally: «create/add/new X» makes a NEW item even when one with the same name already exists or is open (never edit, move or reuse an existing item instead); say so if you think it's a duplicate.
Dates and times: set them through the screen-as-text (an ax "set" on the date/time field, or focus it and type the whole value) rather than clicking a guessed spot in a picker.
«The first link/result» of a search means the first ordinary web result: skip AI overviews/answers, ads, «sponsored», videos, images, maps, «people also ask» and news carousels; prefer acting by its id or link text over coordinates.
Selecting and pointing, in this order: (1) exact selection through the screen text when the text is there ({"tool":"select"}, ax steps); (2) pointer steps (Dexter) when the window exposes no text for the target: «Double-click the word "любил" in line 3», «Triple-click the line "Я вас любил"», «Drag from the start of "Я вас любил" to the end of that line»; then ⌘B/⌘I or a menu by name; toolbar buttons (Undo, Bold) by a pointer step naming them, or a menu by name. Raw {"tool":"click","x":…,"y":…} never on canvas pages (Google Docs and the like refuse it); elsewhere only as a last resort with "last_resort":true and a reason.
When the screen-as-text is nearly empty (Electron or canvas apps such as Holst), prefer a pointer step (it finds small targets precisely) over guessing click coordinates, and work from the picture: name the target by its visible text, icon or shape AND its position («the "+" button at the top left of the slide panel»), prefer keyboard shortcuts and menu bar items (they are in the text even when the window isn't), and check the result in the next frame.
Windows that show a picture of a screen (a video, a screenshot, a remote desktop) are only pictures: never aim at things inside them; say where the real one is.
If the same pointer step failed twice, change approach (another app, the keyboard: in Finder ⌘⇧D opens the Desktop, typing a name selects it, ⌘↓ opens it).
Add "confirm":"<question>" to a step that sends, posts, buys or deletes; it runs only if the person agrees.
System permission or security prompts (Allow/OK/Open System Settings, passwords, Keychain): never accept them; only Don't Allow/Cancel, and only when the person asked. Otherwise reply done=false with say "Это системное разрешение — решите сами".
Plan the whole path at once, across screens: a control that an earlier step opens is named by its visible text in a pointer step (Dexter waits for it to show). You get a new image after the batch, or as soon as a step fails (the steps after it are dropped). Never type passwords.
Each step starts playing the moment you finish writing it, while you write the rest: write steps in the order they play and never write a step you may want to take back (a step with "confirm" still waits for the person's «да»).
Give every step a "sid" ("s1", "s2"…; never reuse one in this task; it is not an ax element id). When the person says something while your steps play, you get the steps still queued, by sid, and reply {"edit":{"set":[steps],"remove":["s4"]},"say":"…"}: a step in "set" with a queued sid replaces it, with a new sid it goes after the queue; "remove" drops queued sids; {"edit":{}} keeps the queue; "stop":true drops the whole queue and you plan again from a new image.
"look":{"x":…,"y":…,"w":…,"h":…} (pixels of THIS image) in a reply: your next image is that area, enlarged (check bold text, a checkbox, a small label). A reply without "look" brings back the whole screen.
"area":{"x":…,"y":…,"w":…,"h":…} on a pointer step limits Dexter to that part of THIS image (a menu, a panel, a list), with some margin; only for a target THIS image shows.
Prefer keyboard shortcuts when they are certain (⌘W, ⌘Q, ⌘⇧D in Finder, ⌘L in browsers…): they are faster than pointing."""


@dataclass
class Round:
    say: str
    steps: list[dict]
    results: list[str] = field(default_factory=list)


def parse_reply(text: str) -> dict:
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        raise ValueError(f"planner gave no JSON: {text[:200]!r}")
    reply = json.loads(match.group(0))
    steps = reply.get("steps") or []
    if not isinstance(steps, list):
        raise ValueError("steps must be a list")
    reply["steps"] = steps[:MAX_STEPS_PER_ROUND]
    reply["done"] = bool(reply.get("done"))
    reply["failed"] = bool(reply.get("failed"))
    reply["say"] = str(reply.get("say") or "")
    return reply


NEED_CLAUDE = "Нужен Claude Code: установите его в Meridian → Настройки → AI"
# Where Claude Code lands when PATH doesn't say (an app started from Finder has
# PATH=/usr/bin:/bin:/usr/sbin:/sbin): its own installer, the old local install, Homebrew.
CLAUDE_PLACES = (".local/bin/claude", ".claude/local/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude")


def find_claude(home: Path | None = None, path: str | None = None, places: tuple = CLAUDE_PLACES) -> str | None:
    """The `claude` executable: PATH first, then the usual install places; None when there is none."""
    found = shutil.which("claude", path=path)
    if found:
        return found
    home = home or Path.home()
    for place in places:
        candidate = home / place if not place.startswith("/") else Path(place)
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    return None


def claude_env(exe: str) -> dict:
    """The environment for `claude`: PATH completed, so it finds its own tools from a Finder-started app."""
    env = dict(os.environ)
    parts = [str(Path(exe).parent), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
    for part in env.get("PATH", "").split(os.pathsep):
        if part and part not in parts:
            parts.append(part)
    env["PATH"] = os.pathsep.join(parts)
    return env


def planner_ready() -> str | None:
    """None when the planner can run, else what to tell the person."""
    return None if find_claude() else NEED_CLAUDE


class PlannerError(RuntimeError):
    """Claude didn't answer; the text is what the person is told."""


def planner_trouble(text: str) -> str:
    """What to tell the person when Claude Code answers with an error instead of a plan."""
    t = text.lower()
    if re.search(r"authenticat|oauth|log ?in|logged|api key|401", t):
        return "Claude просит войти заново: Meridian → Настройки → AI"
    if re.search(r"usage limit|hit your .*limit|limit reached|out of .*usage|credit balance", t):
        return "Лимит Claude исчерпан, попробуйте позже"
    if re.search(r"overloaded|rate.?limit|\b(429|5\d\d)\b", t):
        return "Claude сейчас перегружен, попробуйте через минуту"
    if re.search(r"connect|network|timed? ?out|enotfound|socket|fetch failed", t):
        return "Нет связи с Claude: проверьте интернет"
    return "Claude не ответил" + (f": {text.strip()[:140]}" if text.strip() else "")


def claude_ask(model: str = "sonnet", timeout_s: float = 120.0) -> Callable[[str, str], str]:
    """The planner through Claude Code (`claude -p`), reading the frame from a file."""

    def ask(prompt: str, image_path: str) -> str:
        exe = find_claude()
        if exe is None:
            raise RuntimeError(NEED_CLAUDE)
        cmd = [exe, "-p", "--output-format", "json", "--model", model, "--strict-mcp-config", "--allowedTools", "Read",
               "--disallowedTools", "Agent", "Task", "Bash", "Write", "Edit", "WebFetch", "WebSearch",
               "--add-dir", str(Path(image_path).parent)]
        out = subprocess.run(cmd, input=f"{prompt}\n\nThe screen image: {image_path}", capture_output=True,
                             text=True, timeout=timeout_s, check=False, env=claude_env(exe))
        if out.returncode != 0:
            raise RuntimeError(f"claude -p failed: {out.stderr[-400:]}")
        return json.loads(out.stdout).get("result", "")

    ask.ready = planner_ready
    return ask


class StepStream:
    """Pulls complete step objects out of a JSON reply while it is still being written."""

    def __init__(self) -> None:
        self.text = ""
        self.pos = None  # index just after "steps": [
        self.taken = 0

    def feed(self, chunk: str) -> list[dict]:
        self.text += chunk
        if self.pos is None:
            m = re.search(r'"steps"\s*:\s*\[', self.text)
            if not m:
                return []
            self.pos = m.end()
        out = []
        depth, start, in_str, esc = 0, None, False, False
        i = self.pos
        while i < len(self.text):
            c = self.text[i]
            if in_str:
                if esc:
                    esc = False
                elif c == "\\":
                    esc = True
                elif c == '"':
                    in_str = False
            elif c == '"':
                in_str = True
            elif c == "{":
                if depth == 0:
                    start = i
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0 and start is not None:
                    try:
                        out.append(json.loads(self.text[start:i + 1]))
                    except json.JSONDecodeError:
                        pass
                    self.pos = i + 1
                    start = None
            elif c == "]" and depth == 0:
                self.pos = i
                break
            i += 1
        self.taken += len(out)
        return out


# The planner processes running now: a stop ends them at once.
LIVE: set = set()
LIVE_LOCK = threading.Lock()


def stop_planners() -> int:
    with LIVE_LOCK:
        procs = list(LIVE)
    for proc in procs:
        try:
            proc.kill()
        except OSError:
            pass
    return len(procs)


class ClaudeSession:
    """One `claude -p` that stays open (stream-json in and out): no start-up per round, and the
    screen goes inline as an image block (no Read tool round-trip). Started ahead of time (when
    the bar opens), one per task; `fresh()` hands out the warm one and starts the next."""

    ARGS = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
            "--include-partial-messages", "--strict-mcp-config", "--disallowedTools", "Agent", "Task", "Bash",
            "Write", "Edit", "WebFetch", "WebSearch", "Read", "Glob", "Grep"]

    def __init__(self, model: str) -> None:
        self.model = model
        self.proc = None
        self.lock = threading.Lock()

    def start(self) -> None:
        exe = find_claude()
        if exe is None:
            raise RuntimeError(NEED_CLAUDE)
        cwd = tempfile.mkdtemp(prefix="hands-planner-")
        self.proc = subprocess.Popen([exe, *self.ARGS, "--model", self.model], stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
                                     env=claude_env(exe), cwd=cwd)
        with LIVE_LOCK:
            LIVE.add(self.proc)

    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def close(self) -> None:
        if self.proc is not None:
            try:
                self.proc.kill()
                self.proc.wait(2)
            except Exception:  # noqa: BLE001
                pass
            with LIVE_LOCK:
                LIVE.discard(self.proc)
            self.proc = None

    def turn(self, prompt: str, image_path: str, timeout_s: float = 120.0):
        """Yields the reply's text as it is written."""
        import base64  # noqa: PLC0415

        if not self.alive():
            self.start()
        data = base64.b64encode(Path(image_path).read_bytes()).decode()
        message = {"type": "user", "message": {"role": "user", "content": [
            {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": data}},
            {"type": "text", "text": prompt}]}}
        self.proc.stdin.write(json.dumps(message) + "\n")
        self.proc.stdin.flush()
        t0 = time.perf_counter()
        m = self.metrics = {"ttft_s": None, "thinking_s": 0.0, "first_text_s": None, "out_tokens": None,
                            "in_tokens": None, "gen_s": None, "done_s": None}
        think_from = None

        def at():
            return round(time.perf_counter() - t0, 2)

        deadline = time.monotonic() + timeout_s
        for line in self.proc.stdout:
            if time.monotonic() > deadline:
                break
            try:
                event = json.loads(line)
            except json.JSONDecodeError:
                continue
            if event.get("type") == "stream_event":
                ev = event["event"]
                kind = ev.get("type")
                if kind == "content_block_delta" and m["ttft_s"] is None:
                    m["ttft_s"] = at()
                if kind == "content_block_start" and (ev.get("content_block") or {}).get("type") in ("thinking", "redacted_thinking"):
                    think_from = time.perf_counter()
                elif kind == "content_block_stop" and think_from is not None:
                    m["thinking_s"] += time.perf_counter() - think_from
                    think_from = None
                elif kind == "message_start":
                    u = (ev.get("message") or {}).get("usage") or {}
                    m["in_tokens"] = (u.get("input_tokens") or 0) + (u.get("cache_read_input_tokens") or 0) \
                        + (u.get("cache_creation_input_tokens") or 0)
                elif kind == "message_delta":
                    m["out_tokens"] = ((ev.get("usage") or {}).get("output_tokens"))
                delta = ev.get("delta") or {}
                if delta.get("type") == "text_delta":
                    if m["first_text_s"] is None:
                        m["first_text_s"] = at()
                    yield delta["text"]
            elif event.get("type") == "result":
                if event.get("is_error"):
                    # «OAuth session expired», a usage limit…: an answer with no plan in it is not "done".
                    raw = str(event.get("result") or event.get("subtype") or "")
                    log.warning("planner: claude answered with an error: %s", raw[:300])
                    raise PlannerError(planner_trouble(raw))
                m["done_s"] = at()
                m["thinking_s"] = round(m["thinking_s"], 2)
                if m["first_text_s"] is not None:
                    m["gen_s"] = round(m["done_s"] - m["first_text_s"], 2)
                return
        log.warning("planner: claude ended without an answer (exit code %s)", self.proc.poll() if self.proc else "-")
        raise PlannerError(planner_trouble(""))


ROTATE_AFTER = 8   # turns (each with a screenshot) before a fresh conversation
HISTORY_LINES = 24  # text lines of the session carried into the fresh one


def claude_session(model: str = "sonnet"):
    """The planner as a warm, persistent session per task (see ClaudeSession)."""
    state = {"warm": None, "current": None}

    def warm():
        """Start the next task's session now (the bar opened)."""
        if state["warm"] is None or not state["warm"].alive():
            s = ClaudeSession(model)
            try:
                s.start()
            except RuntimeError:
                return
            state["warm"] = s

    def new_task():
        # In a voice session one conversation spans every phrase («туда», «это», «ещё раз»).
        if state.get("keep") and state["current"] is not None and state["current"].alive():
            return
        if state["current"] is not None:
            state["current"].close()
        warm()
        state["current"], state["warm"] = state["warm"], None
        state["turns"] = 0
        if not state.get("keep"):
            state["log"] = []

    def keep(on: bool):
        """A voice session: keep one conversation until it ends (then a fresh one)."""
        state["keep"] = on
        if not on and state["current"] is not None:
            state["current"].close()
            state["current"] = None

    def ask(prompt: str, image_path: str):
        if state["current"] is not None and state.get("turns", 0) >= ROTATE_AFTER:
            # A long session would carry every screenshot so far (each round slower): a fresh
            # conversation that gets the history as text only.
            log.info("planner: conversation rotated after %d turns (history kept as text)", state["turns"])
            state["current"].close()
            state["current"] = None
            state["carry"] = "\n".join(state.get("log", [])[-HISTORY_LINES:])
        if state["current"] is None or not state["current"].alive():
            state["current"] = None
            new_task()
        turns = state.get("turns", 0)
        state["turns"] = turns + 1
        if turns and prompt.startswith(SYSTEM):  # the rules were sent on the first turn
            prompt = "Same rules as before." + prompt[len(SYSTEM):]
        elif state.get("carry"):
            prompt += "\n\nEarlier in this voice session (text only):\n" + state.pop("carry")
        task_line = next((ln for ln in prompt.splitlines() if ln.startswith("The person's task:")), "")
        reply = []
        try:
            for chunk in state["current"].turn(prompt, image_path):
                reply.append(chunk)
                yield chunk
        except (PlannerError, OSError):
            # The next phrase gets a new process (it reads a fresh sign-in), not this one again.
            if state["current"] is not None:
                state["current"].close()
            state["current"] = None
            if state["warm"] is not None:
                state["warm"].close()
            state["warm"] = None
            raise
        text = "".join(reply)
        ask.last_metrics = dict(getattr(state["current"], "metrics", {}) or {}) if state["current"] else {}
        m = re.search(r'"say"\s*:\s*"([^"]{0,160})', text)
        steps = re.findall(r'"tool"\s*:\s*"(\w+)"', text)
        asked = task_line.removeprefix("The person's task: ")[:120]
        entry = f"{asked} → steps {steps[:8]}; said: {m.group(1) if m else ''}"
        state.setdefault("log", []).append(entry)

    ask.streams = True
    ask.ready = planner_ready
    ask.warm = warm
    ask.new_task = new_task
    ask.keep = keep
    return ask


def claude_stream(model: str = "sonnet", timeout_s: float = 120.0):
    """Like claude_ask, but yields the reply's text as it is written (pipelining)."""

    def ask(prompt: str, image_path: str):
        exe = find_claude()
        if exe is None:
            raise RuntimeError(NEED_CLAUDE)
        cmd = [exe, "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
               "--model", model, "--strict-mcp-config", "--allowedTools", "Read",
               "--disallowedTools", "Agent", "Task", "Bash", "Write", "Edit", "WebFetch", "WebSearch",
               "--add-dir", str(Path(image_path).parent)]
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
                                env=claude_env(exe))
        with LIVE_LOCK:
            LIVE.add(proc)
        proc.stdin.write(f"{prompt}\n\nThe screen image: {image_path}")
        proc.stdin.close()
        deadline = time.monotonic() + timeout_s
        try:
            for line in proc.stdout:
                if time.monotonic() > deadline:
                    break
                try:
                    event = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if event.get("type") == "stream_event":
                    delta = event["event"].get("delta") or {}
                    if delta.get("type") == "text_delta":
                        yield delta["text"]
        finally:
            proc.kill()
            proc.wait()
            with LIVE_LOCK:
                LIVE.discard(proc)

    ask.streams = True
    ask.ready = planner_ready
    return ask


BROWSERS = re.compile(r"^(meridian|google chrome|chrome|chromium|safari|arc|firefox|microsoft edge|brave browser|opera|"
                      r"vivaldi|orion|zen|dia|comet|yandex)", re.I)


NEW_DOC_URL = re.compile(r"(docs?\.new|docs\.google\.com/document/(create|u/\d+/create)|sheets?\.new|slides?\.new)", re.I)
EMPTY_DOC_TITLE = re.compile(r"^(Новый документ|Untitled document|Новая таблица|Untitled spreadsheet|Новая презентация"
                             r"|Untitled presentation)\b", re.I)


def already_open(target: str, front_title: str) -> str:
    """The front window already shows what the open step would open: the same new empty document, or
    the same site. Returns its title, else ""."""
    if not front_title or not is_url(target):
        return ""
    kind = {"doc": "Документы|Docs", "sheet": "Таблицы|Sheets", "slide": "Презентации|Slides"}
    if NEW_DOC_URL.search(target):
        for key, names in kind.items():
            if key in target.lower() or (key == "doc" and "document" in target.lower()):
                if EMPTY_DOC_TITLE.search(front_title) and re.search(names, front_title, re.I):
                    return front_title
        return ""
    host = re.sub(r"^www\.", "", re.sub(r"^[a-z]+://", "", target.lower()).split("/")[0])
    site = host.split(".")[-2] if host.count(".") >= 1 else host
    path = re.sub(r"^[a-z]+://[^/]+", "", target.lower()).strip("/")
    if not path and site and re.search(rf"\b{re.escape(site)}\b", front_title, re.I):
        return front_title  # the site's home page is asked for and the site is in front
    return ""


def front_browser() -> str:
    """The front app's name when it is a web browser, else ""."""
    from AppKit import NSWorkspace  # noqa: PLC0415

    front = NSWorkspace.sharedWorkspace().frontmostApplication()
    name = str(front.localizedName() or "") if front is not None else ""
    return name if BROWSERS.match(name) else ""


def default_browser() -> str:
    """The app macOS opens web links with."""
    from AppKit import NSURL, NSFileManager, NSWorkspace  # noqa: PLC0415

    app = NSWorkspace.sharedWorkspace().URLForApplicationToOpenURL_(NSURL.URLWithString_("https://example.com"))
    return str(NSFileManager.defaultManager().displayNameAtPath_(app.path())).removesuffix(".app") if app else ""


HOVER = re.compile(r"\bhover|\bmove the (mouse|cursor|pointer)|навед|подвед", re.I)


def _screen_state():
    """A cheap fingerprint of what's in front: the front app and its on-screen windows (ids, sizes)."""
    import Quartz as Q  # noqa: PLC0415
    from AppKit import NSWorkspace  # noqa: PLC0415

    front = NSWorkspace.sharedWorkspace().frontmostApplication()
    pid = front.processIdentifier() if front is not None else 0
    wins = Q.CGWindowListCopyWindowInfo(Q.kCGWindowListOptionOnScreenOnly | Q.kCGWindowListExcludeDesktopElements,
                                        Q.kCGNullWindowID) or []
    mine = tuple(sorted((w.get("kCGWindowNumber"), tuple((w.get("kCGWindowBounds") or {}).values()))
                        for w in wins if w.get("kCGWindowOwnerPID") == pid and w.get("kCGWindowLayer", 0) == 0))
    return pid, mine


REACT_S = 0.25  # what an app needs to start showing the result of a click
SLOW_S = 1.0  # how long a click that changed nothing so far is given
DRAW_S = 1.2  # the longest wait for it to finish drawing
OPENERS = ("pointer", "click", "ax", "key", "menu", "open")  # steps that open things; typing and scrolling show at once


def glance(image) -> bytes:
    """A frame small enough to compare: a few letters or a blinking caret don't show in it, a page does."""
    return image.convert("L").resize((64, 40)).tobytes()


def looks_changed(a: bytes, b: bytes) -> bool:
    return sum(abs(x - y) > 10 for x, y in zip(a, b, strict=True)) >= len(a) // 200


def settle(seconds: float, real: bool = True, quiet_s: float = 0.4, step_s: float = 0.1, stop=None, look=None) -> str:
    """«wait N»: up to N seconds, but done as soon as the screen has changed (an app came forward, a
    window or sheet opened, the page in it drew something) and then stayed still for a moment. A long
    wait is for something that loads, often blank first: it has to stay still for a whole second.
    Nothing changes: the full N. `look` gives the current frame."""
    t0 = time.monotonic()
    if seconds > 1.5:
        quiet_s = max(quiet_s, 1.0)

    def seen():
        return (_screen_state() if real else None), (glance(look()) if look is not None else b"")

    def differs(a, b) -> bool:
        return a[0] != b[0] or looks_changed(a[1], b[1])

    if not real and look is None:
        while time.monotonic() - t0 < seconds:
            if stop is not None and stop.is_set():
                return "stopped"
            time.sleep(min(step_s, seconds))
        return "waited"
    first = last = seen()
    changed, still_since = False, t0
    while time.monotonic() - t0 < seconds:
        if stop is not None and stop.is_set():  # a stop is acknowledged within 0.1 s, even mid-wait
            return "stopped"
        time.sleep(step_s)
        now = seen()
        if differs(now, last):
            last, still_since = now, time.monotonic()
        changed = changed or differs(now, first)
        if changed and time.monotonic() - still_since >= quiet_s:
            return f"waited {time.monotonic() - t0:.1f} s (the screen changed and settled)"
    return "waited"


def sent_check(before: str | None, after: str | None) -> str:
    """Said plainly to the planner after a send-like step: the draft field before vs after."""
    if before and before.strip() and not (after or "").strip():
        return "CHECK: the draft field is now empty, so it WAS SENT/POSTED (do not say it wasn't)"
    if before and after and before.strip() == after.strip():
        return "CHECK: the draft is still in the field: not sent"
    return "CHECK: look at the screen text to see whether it was sent before saying so"


def typed_check(text: str, before: str | None, read, wait_s: float = 0.8) -> str:
    """Typing's own result: did the focused field take the text? `read` gives the field as it is now.
    An unchanged field stops the batch, so that no Enter or click follows a text that isn't there."""
    if before is None or not text.strip():
        return "typed"  # no field that can be read (a canvas, an app without accessibility): nothing is known
    deadline = time.monotonic() + wait_s
    while True:
        after = read()
        if after is None or after != before:
            return "typed"
        if time.monotonic() > deadline:
            break
        time.sleep(0.1)
    if text.strip() in before:
        return "typed"  # the same words over themselves: nothing to see
    return ("failed: the text field did not change after typing. Look at the new image first: if the text is there,"
            " go on without typing it again; if it isn't, put the caret in the field and type it once more")


def is_url(t: str) -> bool:
    """A link of any scheme (https:, mailto:, x-apple.systempreferences:, …), not a path."""
    return "://" in t or bool(re.match(r"^[a-z][a-z0-9+.-]{2,}:(?![\\/])", t, re.I)) and not t.lower().startswith("file:")


def open_target(target: str) -> str:
    """A URL, a file or a folder, opened by macOS (NSWorkspace); never an app by bundle guess."""
    from pathlib import Path as _P  # noqa: PLC0415

    from AppKit import NSURL, NSWorkspace  # noqa: PLC0415

    t = target.strip()
    if not t:
        return "failed: nothing to open"
    if is_url(t):
        url = NSURL.URLWithString_(t)
    else:
        p = _P(t).expanduser()
        if not p.exists():
            return f"failed: no such file or folder {t}"
        url = NSURL.fileURLWithPath_(str(p))
    ok = NSWorkspace.sharedWorkspace().openURL_(url)
    time.sleep(0.6)
    return "opened" if ok else f"failed: couldn't open {t}"


def list_windows() -> str:
    """The normal windows on screen now (the current Space): "App: title" (titles need Screen Recording)."""
    import Quartz as Q  # noqa: PLC0415

    seen = []
    for w in Q.CGWindowListCopyWindowInfo(Q.kCGWindowListOptionOnScreenOnly | Q.kCGWindowListExcludeDesktopElements,
                                          Q.kCGNullWindowID) or []:
        if w.get("kCGWindowLayer", 0) != 0 or os.getpid() == w.get("kCGWindowOwnerPID"):
            continue
        b = w.get("kCGWindowBounds") or {}
        if b.get("Width", 0) < 80 or b.get("Height", 0) < 60:
            continue
        seen.append(f"{w.get('kCGWindowOwnerName')}: {w.get('kCGWindowName') or '(untitled)'}")
    log.info("windows on this Space: %s", seen)
    return "windows: " + ("; ".join(seen[:20]) if seen else "none")


def step_trouble(step: dict) -> str:
    """A failed step of the fast path, in the person's words."""
    if step.get("tool") == "app":
        return f"{step.get('name', 'приложение')} не открывается"
    if [str(k).lower() for k in step.get("keys", [])][:1] == ["ctrl"]:
        return "дальше рабочих столов нет, или переключение по ⌃← ⌃→ выключено"
    return "шаг не сработал"


def wait_front(ws, pid: int, seconds: float) -> bool:
    """Whether the app is frontmost within `seconds` (a switch to its Space takes most of a second)."""
    end = time.monotonic() + seconds
    while True:
        front = ws.frontmostApplication()
        if front is not None and front.processIdentifier() == pid:
            return True
        if time.monotonic() >= end:
            return False
        time.sleep(0.05)


def ax_front(pid: int) -> None:
    """Accessibility's own way to the front: macOS 14+ may ignore an activation asked by a background app."""
    import ApplicationServices as AS  # noqa: PLC0415

    AS.AXUIElementSetAttributeValue(AS.AXUIElementCreateApplication(pid), "AXFrontmost", True)


def bring_forward(name: str) -> str:
    """The app called `name` to the front, started if it isn't running."""
    from AppKit import NSWorkspace  # noqa: PLC0415

    ws = NSWorkspace.sharedWorkspace()
    for app in ws.runningApplications():
        if str(app.localizedName() or "").lower() == name.lower():
            app.unhide()
            pid = app.processIdentifier()
            url = app.bundleURL()
            ways = [("activate", lambda: app.activateWithOptions_(1 << 1)), ("accessibility", lambda: ax_front(pid))]
            if url is not None:  # as a click in the Dock: also opens a window when there is none
                ways.append(("open", lambda: ws.openURL_(url)))
            for how, go in ways:
                try:
                    go()
                except Exception:  # noqa: BLE001
                    log.exception("app %s: %s", name, how)
                if wait_front(ws, pid, 0.8):
                    log.info("app %s: in front (%s)", name, how)
                    return "in front"
            front = ws.frontmostApplication()
            log.info("app %s: asked; frontmost is %s", name, front.localizedName() if front else "-")
            return f"failed: {name} didn't come to the front"
    if ws.launchApplication_(name):
        time.sleep(1.0)
        return "started"
    return f"failed: no app called {name!r}"


def routed(goal: str, fast, smart, replay=None):
    """The planner for one task: a remembered skill first (its steps and check, no LLM), then the
    fast model for a short request's first round, the smart one for the rest and after any trouble."""
    state = {"round": 0}
    simple = len(goal.split()) <= 8

    def ask(prompt: str, image_path: str):
        state["round"] += 1
        if replay is not None and state["round"] == 1:
            log.info("skill replay: %d steps", len(replay["steps"]))
            yield json.dumps({"steps": replay["steps"], "say": "", "done": False, "expect": replay.get("expect")})
            return
        use = fast if (fast is not None and simple and state["round"] == (2 if replay else 1)) else smart
        log.info("planner: %s", "fast model" if use is fast else "smart model")
        yield from use(prompt, image_path)

    ask.streams = True
    ask.ready = getattr(smart, "ready", None)
    ask.new_task = lambda: [getattr(m, "new_task", lambda: None)() for m in (fast, smart) if m is not None]
    return ask


# Controls whose press sends, deletes, buys or publishes: always asked, whatever the planner says.
CONSEQUENTIAL = re.compile(r"\b(send|delete|buy|pay|place order|post|publish|submit|transfer|empty trash|edit message|"
                           r"edit post|save edit)\b|"
                           r"\b(отправ|удал|купить|покуп|оплат|заказ|опубликов|перевест|очистить корзину|редактировать сообщение|"
                           r"изменить сообщение)", re.I)
# The screen says a posted message is being edited: typing or Return there changes it for everyone.
EDITING = re.compile(r"\b(edit(ing)? message|editing)\b|редактирование|изменение сообщения|изменить сообщение", re.I)

# What Return can do through a visible control: send or publish (never delete/buy: those need the default button).
SENDS = re.compile(r"\b(send|post|publish|submit|reply)\b|\b(отправ|опубликов|ответить)", re.I)

# Steps that reach the real Mac outside the screen being driven.
# Plan once (A/B): one planner call writes the whole plan with a visible check per step; the hands run it
# without the planner, which is called again only when a check fails, a step is impossible or times out.
PLAN_ONCE = os.environ.get("MERIDIAN_HANDS_PLAN_ONCE", "0") == "1"
PLAN_ONCE_RULES = """
PLAN ONCE: your steps run back to back WITHOUT you; you are asked again only if one fails. Give ALL the steps that finish the task (3–8, more if needed) now, not just the first ones. Give each step whose effect shows as text a check: "check":{"appears":"<text that shows after it>"} or "check":{"gone":"<text that disappears>"}. Set "done":true when the plan finishes the task (it is verified afterwards)."""

UNDO_TEXT = re.compile(r"\bundo\b|«отменить»|\"отменить\"|отменить действие|отмените", re.I)
EDIT_MENUS = {"правка", "edit"}


def is_undo_step(step: dict) -> bool:
    """An undo by another road (the Edit menu's item, the toolbar's Undo button), so it counts against the
    same cap as ⌘Z: the cap was dodged in a 16.12 run by clicking Правка › Отменить three times."""
    tool = step.get("tool")
    if tool == "menu":
        path = [str(p).strip().lower() for p in step.get("path", [])]
        return bool(path) and path[0] in EDIT_MENUS and path[-1] in ("undo", "отменить")
    if tool in ("pointer", "ax"):
        if re.match(r"\s*(отменить|undo)\b", str(step.get("label", "")), re.I):
            return True  # the toolbar's «Отменить (⌘Z)»
        text = str(step.get("instruction", "")) + " " + str(step.get("label", ""))
        return bool(UNDO_TEXT.search(text))
    return False


EDIT_KEYS = {"backspace", "delete", "forwarddelete", "enter", "return", "tab"}
EDIT_CHORDS = [["cmd", "x"], ["cmd", "v"], ["b", "cmd"], ["cmd", "i"], ["cmd", "u"], ["alt", "cmd", "1"], ["alt", "cmd", "2"],
               ["alt", "cmd", "0"]]
SELECT_ALL_ASKED = re.compile(r"\b(вс[её]|весь|всю|целиком|полностью|select all|everything)\b", re.I)
CANVAS_TITLES = re.compile(r"Google (Docs|Документы|Sheets|Таблицы|Slides|Презентации)|Figma|Miro|Holst|Холст", re.I)

REAL_MAC_TOOLS = {"app", "open", "windows", "display", "scroll_here", "select", "caret", "menu", "volume"}

# The tempo of a running "repeat" step, changed live by «быстрее» / «медленнее».
TEMPO = {"rate": 10.0}
STEER = os.environ.get("MERIDIAN_HANDS_STEER", "1") != "0"  # edit the queue when the person speaks meanwhile
EARLY = os.environ.get("MERIDIAN_HANDS_EARLY", "1") != "0"  # start on a partial phrase (voice)


class AreaSource:
    """Part of a source (the planner's "area" hint for Dexter): frames are that crop; its origin moves with it."""

    def __init__(self, source, box: tuple[float, float, float, float]):
        self.source, self.box = source, box
        ox, oy = getattr(source, "origin", (0.0, 0.0))
        self.origin = (ox + box[0], oy + box[1])

    def grab(self):
        x, y, w, h = self.box
        return self.source.grab().crop((round(x), round(y), round(x + w), round(y + h)))

    def __getattr__(self, name):
        return getattr(self.source, name)


class AreaActuator:
    """The actuator for an AreaSource: points of the crop are moved back by the crop's corner."""

    def __init__(self, actuator, dx: float, dy: float):
        self.actuator, self.dx, self.dy = actuator, dx, dy

    def move(self, x, y, buttons):
        return self.actuator.move(x + self.dx, y + self.dy, buttons)

    def press(self, x, y, button, clicks):
        return self.actuator.press(x + self.dx, y + self.dy, button, clicks)

    def release(self, x, y, button, clicks):
        return self.actuator.release(x + self.dx, y + self.dy, button, clicks)

    def scroll(self, x, y, ticks):
        return self.actuator.scroll(x + self.dx, y + self.dy, ticks)

    def __getattr__(self, name):
        return getattr(self.actuator, name)


def apply_edit(pending: list[dict], edit: dict) -> list[dict]:
    """OpenSkydive's edit of a running batch: a step in "set" with a queued id replaces it, with a new id it
    goes after the queue; "remove" drops queued ids. Steps that already started are not in `pending`."""
    out = list(pending)
    for key in edit.get("remove") or []:
        out = [st for st in out if str(st.get("sid")) != str(key)]
    for st in edit.get("set") or []:
        if not isinstance(st, dict) or not st.get("tool"):
            continue
        at = next((i for i, q in enumerate(out) if st.get("sid") is not None and str(q.get("sid")) == str(st["sid"])), None)
        if at is None:
            out.append(st)
        else:
            out[at] = st
    return out


class Task:
    """One goal, run to the end (or stopped). Thread-safe stop/pause from outside."""

    def __init__(self, goal: str, engine: Engine | None, source: Source, actuator: Actuator,
                 ask: Callable[[str, str], str], confirm: Callable[[str], bool] = lambda q: False,
                 news: Callable[[dict], None] = lambda e: None, engine_loader: Callable[[], Engine] | None = None,
                 world=None, skills=None):
        self.goal = goal
        self.engine = engine  # None: loaded by engine_loader at the first pointer step
        self.engine_loader = engine_loader
        self.confirmed: set = set()  # consequential actions the person already said yes to in this task
        self.world = world  # the screen as text: ax (the real Mac) or a stand-in; None: picture only
        self.snap = None
        self.plan_once = PLAN_ONCE
        self.verify_async = True
        self.verify_ask = None  # a separate planner session for the background check (never the busy one)
        self.skills = skills
        self.source = source
        self.actuator = actuator
        self.ask = ask
        self.confirm = confirm
        self.news = news
        self.stop = threading.Event()
        self.pause = threading.Event()
        self.rounds: list[Round] = []
        self.cursor = None
        self.dir = Path(tempfile.mkdtemp(prefix="hands-"))
        self.displays: list[dict] = []
        self.display_index = 0
        self.inbox: list[str] = []  # what the person said while this task runs (newest wins)
        self.said: list[str] = []   # those messages, once the planner has seen them
        self.words = threading.Event()
        self.speaking = False  # started on a partial phrase: the rest of it is still coming
        self.steers = 0

    def tell(self, words: str, final: bool = True) -> None:
        """The person said more while the task runs: the planner gets it at once (an edit of the queued steps)
        or at its next round, instead of a stop and a fresh start. A final phrase that grew out of the partial
        the task started on replaces it as the task."""
        words = str(words).strip()
        if not words:
            return
        with LIVE_LOCK:
            if self.speaking and final:
                self.speaking = False
                if words != self.goal:
                    self.inbox.append(f"(the whole phrase) {words}")
                self.goal = words
            elif self.speaking:
                self.goal = words  # a longer partial
            else:
                self.inbox.append(words)
        log.info("task heard%s: %r", "" if final else " (partial)", words)
        self.words.set()

    def take_inbox(self) -> list[str]:
        with LIVE_LOCK:
            got, self.inbox = self.inbox, []
            self.words.clear()
        self.said.extend(got)
        return got

    def has_unread(self) -> bool:
        return bool(self.inbox)

    def wait_for_words(self, timeout_s: float = 8.0) -> bool:
        """Started early on a partial phrase: wait for the person to finish it (or say more)."""
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline and not self.stop.is_set():
            if self.words.wait(0.1):
                self.words.clear()
                return True
        self.speaking = False
        return False

    def prompt(self) -> str:
        history = "\n".join(
            f"Round {i + 1}: planned {json.dumps(r.steps, ensure_ascii=False)} -> {r.results}"
            for i, r in enumerate(self.rounds[-4:])
        )
        screens = ""
        if self.displays and len(self.displays) > 1:
            screens = "\nDisplays: " + "; ".join(
                f"{d['index']}: {d['name']} {int(d['width'])}x{int(d['height'])}{' (main, menu bar, Desktop icons)' if d['main'] else ''}"
                f"{' <- you see this one' if d['index'] == self.display_index else ''}" for d in self.displays)
        ui = self.snap.text() if self.snap is not None and self.snap.items else ""
        ui = (f"\nThe screen as text (act on these by id with ax steps; the picture is only a glance):\n{ui}"
              if ui else "")
        if self.on_real_screen():
            try:
                from AppKit import NSWorkspace  # noqa: PLC0415

                running = sorted({str(a.localizedName()) for a in NSWorkspace.sharedWorkspace().runningApplications()
                                  if a.localizedName() and a.activationPolicy() == 0})
                ui += "\nRunning apps (use these exact names in app steps): " + ", ".join(running)
                from . import mac  # noqa: PLC0415

                (gx, gy), (ox, oy) = mac.cursor(), getattr(self.source, "origin", (0.0, 0.0))
                (lx, ly), k = getattr(self, "look_origin", (0.0, 0.0)), getattr(self, "planner_scale", 1.0)
                ui += f"\nThe mouse pointer is at x={round((gx - ox - lx) * k)}, y={round((gy - oy - ly) * k)} of THIS image"
                front = front_browser()
                browser = default_browser()
                if front:
                    ui += (f"\nA browser is in front: {front}. «This browser» = this front window; open steps open"
                           " links in a new tab here.")
                elif browser:
                    ui += f"\nThe person's browser (\"the browser\" means this one; URLs open there): {browser}"
                places = getattr(self, "places_text", "")
                if places:
                    ui += ("\nWhere this session has been (oldest first; «that browser / there / on that desktop» = the"
                           f" previous place, go back there first): {places}")
                if self.canvas_doc_in_front():
                    try:
                        from . import page  # noqa: PLC0415

                        lines = page.docs_text_lines()
                        if lines:
                            ui += ("\nThe document's visible text, line by line (read from the page; select by these words"
                                   " with {\"tool\":\"select\",\"text\":\"first words\",\"to\":\"last words\"}):\n"
                                   + "\n".join(f"  {i + 1}: {ln['text']}" for i, ln in enumerate(lines[:60])))
                        else:
                            ui += "\nThe document's visible text: (empty)"
                    except Exception as error:  # noqa: BLE001
                        log.info("docs text through Meridian: %s", error)
                notes = getattr(self, "session_notes", None)
                if notes:
                    ui += ("\nThe person also said earlier, thinking aloud or commenting (context only, NOT"
                           " instructions): " + " | ".join(notes[-6:]))
                said = getattr(self, "remarks", None)
                if said:
                    ui += ("\nThe person said meanwhile (comments or extra wishes for THIS task; follow any concrete"
                           " wish, ignore praise): " + " | ".join(said[-5:]))
            except Exception:  # noqa: BLE001
                pass
        rules = PLAN_ONCE_RULES if self.plan_once else ""
        if not self.on_real_screen():
            rules += "\nHere select, caret and menu steps are NOT available: use pointer steps (and ax steps by id)."
        said = self.said + self.inbox
        if said:
            rules += ("\nThe person said after the task (newest wins; follow corrections, drop what a later message"
                      " cancels): " + " | ".join(f"{i + 2}: {w}" for i, w in enumerate(said[-6:])))
        if self.speaking:
            rules += ("\nThe person is STILL SPEAKING: the task below is the start of a phrase cut at a pause (speech"
                      " recognition; words may be misheard, filler carries nothing). Do only the steps that are already"
                      " certain from it and that the rest of the phrase can't change; leave the unfinished part. If no"
                      " step is certain yet, reply with no steps and done:false: you get the rest. Never ask for it.")
        return f"{SYSTEM}{rules}{screens}{ui}\n\nThe person's task: {self.goal}\n{('So far:\n' + history) if history else ''}"

    def run(self) -> dict:
        from .pitfalls import Awake  # noqa: PLC0415

        with Awake():  # the display stays on while the task runs, never while idle
            return self._run()

    def _run(self) -> dict:
        started = time.perf_counter()
        ready = getattr(self.ask, "ready", None)
        missing = ready() if ready else None
        if missing:  # e.g. no Claude Code: say what to do instead of failing round after round
            return self.finish("unavailable", started, missing)
        log.info("task start: %s", self.goal)
        if hasattr(self.ask, "new_task"):
            self.ask.new_task()
        GUARD.deny_asked = goal_asks_to_deny(self.goal)
        self.handed_over = ""
        for n in range(MAX_ROUNDS):
            if self.stop.is_set():
                return self.finish("stopped", started)
            self.let_it_draw()
            self.look()  # the screen as text (ids) first, the picture smaller when the text is rich
            self.take_inbox()  # what the person said meanwhile goes into this round's prompt
            path = self.snapshot(n)
            log.info("round %d: planner asked (frame %s, %d elements)", n + 1, path, len(self.snap.items) if self.snap else 0)
            t = time.perf_counter()
            round_ = Round("", [])
            self.rounds.append(round_)
            if getattr(self.ask, "streams", False):
                reply, end = self.pipelined(path, round_, t)
            else:
                try:
                    reply = parse_reply(self.ask(self.prompt(), str(path)))
                except ValueError:
                    reply = parse_reply(self.ask(self.prompt() + "\n\nReply with the JSON object only.", str(path)))
                self.news({"kind": "plan", "say": reply["say"], "steps": reply["steps"], "think_s": round(time.perf_counter() - t, 1)})
                end = None
                for step in reply["steps"]:
                    end = self.step_and_report(step, round_)
                    if end:
                        break
            round_.say = reply.get("say", "")
            lk = reply.get("look")
            if isinstance(lk, dict):
                try:
                    self.look_box = tuple(float(lk[key]) for key in ("x", "y", "w", "h"))
                except (KeyError, TypeError, ValueError):
                    self.look_box = None
            if end in ("stopped", "paused", "declined"):
                return self.finish(end, started, getattr(self, "paused_why", "") if end == "paused" else "")
            if end == "handed over":
                return self.finish("handed over", started, HAND_OVER)
            if reply.get("failed"):
                return self.finish("not_done", started, round_.say)
            if self.plan_once and end is None and round_.steps:
                # Every step ran and every check held: done now; the planner verifies in the background
                # (live), or right here (headless suite, verify_async off): a miss replans from this point.
                if self.verify_async and self.verify_ask is not None:
                    self.remember(reply.get("expect"))
                    result = self.finish("done", started, round_.say)
                    self.verify_later(round_.say)
                    return result
                if not self.verify_async:
                    ok, why = self.verify_now()
                    if not ok:
                        round_.results[-1] = f"{round_.results[-1]}; VERIFY: the task is NOT done yet: {why}"
                        continue
                self.remember(reply.get("expect"))
                return self.finish("done", started, round_.say)
            # The script said how success looks: checked locally, no extra planner round.
            if end is None and round_.steps and not self.has_unread() and self.expect_met(reply.get("expect")):
                log.info("expectation met: %s", reply.get("expect"))
                self.remember(reply.get("expect"))
                return self.finish("done", started, round_.say)
            if not round_.steps and self.look_box is not None and not reply.get("done"):
                round_.results.append("looked closer: the next image is the area you asked for")
                continue
            if not round_.steps and getattr(self, "speaking", False) and not reply.get("done"):
                # Started on a partial phrase and nothing is clear yet: wait for the rest of it.
                if self.wait_for_words():
                    self.rounds.pop()
                    continue
            if not round_.steps and self.has_unread():
                continue  # the person said more: another round with it
            if not round_.steps and (reply.get("done") or end is None):
                self.rounds.pop()
                last = self.rounds[-1].results[-1:] if self.rounds else []
                if getattr(self.ask, "fixed", False) and last and str(last[0]).startswith("failed"):
                    return self.finish("not_done", started, "Не получилось: " + step_trouble(self.rounds[-1].steps[-1]))
                self.remember(None)
                return self.finish("done", started, round_.say)
        return self.finish("rounds", started, f"Сделал {MAX_ROUNDS} раундов и остановился, чтобы не делать лишнего. Скажите, продолжать ли.")

    def let_it_draw(self) -> None:
        """After an action the next decision is made on what it led to, not on the frame before it: the
        screen gets a moment to react, then has to hold still briefly. A moving one (a video) isn't waited out."""
        acted, self.acted_at = getattr(self, "acted_at", None), None
        if acted is None:
            return
        t = time.monotonic()
        self.stop.wait(max(0.0, REACT_S - (t - acted)))
        last, before = glance(self.source.grab()), getattr(self, "seen_before", None)
        while before is not None and len(before) == len(last) and not looks_changed(before, last) \
                and time.monotonic() - acted < SLOW_S and not self.stop.wait(0.1):
            last = glance(self.source.grab())  # nothing yet: a page may answer a click only after its server does
        t_draw = time.monotonic()
        while time.monotonic() - t_draw < DRAW_S and not self.stop.wait(0.12):
            now = glance(self.source.grab())
            if not looks_changed(last, now):
                break
            last = now
        log.info("the screen after the action: %.2f s", time.monotonic() - t)

    def look(self) -> None:
        if self.world is None:
            self.snap = None
            return
        t = time.perf_counter()
        try:
            self.snap = self.world.snapshot()
        except Exception:  # noqa: BLE001 - no text: the picture alone
            log.exception("screen as text")
            self.snap = None
        log.info("screen as text: %d elements in %.0f ms", len(self.snap.items) if self.snap else 0,
                 (time.perf_counter() - t) * 1000)
        self.maybe_preload()

    def canvas_doc_in_front(self) -> bool:
        return bool(self.snap is not None and CANVAS_TITLES.search(str(getattr(self.snap, "title", "") or ""))
                    and front_browser().startswith("Meridian"))

    def docs_key_select(self, text: str, to: str = "", max_lines: int = 80) -> str | None:
        """Exact selection in Google Docs by keyboard, checked letter by letter against what Docs itself
        reports (its hidden editing field, filled with braille support on): from the top, line by line,
        until the caret's paragraph holds the words; then → to their start and ⇧→ over them.
        None when Docs reports nothing (braille support off): the caller says so."""
        from . import ax  # noqa: PLC0415

        want = text if not to else None
        keys = self.actuator.keys

        def report():
            time.sleep(0.08)
            return ax.focused_selection()

        keys(["cmd", "up"])
        _, para = report()
        if not para:
            return None
        seen = []
        same = 0
        for _ in range(max_lines):
            if self.stop.is_set():
                return "stopped"
            lo = para.lower()
            start = lo.find(text.lower())
            if start >= 0:
                if to:
                    end_at = lo.find(to.lower(), start)
                    if end_at < 0:
                        return f"failed: «{to[:40]}» isn't after «{text[:40]}» in the same paragraph"
                    length = end_at + len(to) - start
                else:
                    length = len(text)
                keys(["cmd", "left"])
                for _ in range(start):
                    keys(["right"])
                for _ in range(length):
                    keys(["shift", "right"])
                got, _ = report()
                want = para[start:start + length]
                if got.strip() == want.strip():
                    return f"selected «{got[:80]}» (Docs confirms)"
                return f"selection is «{got[:80]}», not «{want[:80]}»: fix it with ⇧←/⇧→"
            seen.append(para)
            keys(["down"])
            _, nxt = report()
            same = same + 1 if nxt == para else 0
            if not nxt or same >= 6:  # the end of the document (a long paragraph repeats a few times)
                break
            para = nxt
        shown = " / ".join(dict.fromkeys(seen))[:300]
        return f"failed: «{text[:40]}» isn't in the document (paragraphs: {shown})"

    def page_select(self, text: str, to: str = "") -> str:
        """Exact selection on a canvas document (Google Docs), from where the page itself drew the words
        (read through Meridian's bridge): a drag from the first letter to the last, then a check of what
        the document reports as selected."""
        from . import ax, page  # noqa: PLC0415

        try:
            bridge = page.bridge_for_front()
            lines = page.docs_text_lines(bridge)
            if not lines:  # the page draws on a plain canvas (no text layer): the braille field instead
                raise RuntimeError("no text layer on this page")
        except Exception as error:  # noqa: BLE001
            if not to:  # with braille support on, Docs' field takes a selected range directly
                try:
                    direct = ax.select_text(text)
                    got, _ = ax.focused_selection()
                    if direct.startswith("selected") and got.strip().lower() == text.strip().lower():
                        return f"selected «{got[:80]}» (Docs confirms)"
                except Exception:  # noqa: BLE001
                    pass
            keyed = self.docs_key_select(text, to)
            if keyed is not None:
                return keyed
            return f"failed: can't read the document through Meridian ({error}); use a pointer step"
        start = page.word_box(lines, text)
        end = page.word_box(lines, to) if to else start
        if start is None or end is None:
            shown = " / ".join(ln["text"] for ln in lines[:12])
            return f"failed: «{(to or text)[:40]}» isn't on the visible page (lines: {shown[:300]})"
        root, _ = ax.front_app()
        win = ax._attr(root, "AXFocusedWindow") if root is not None else None
        area = ax.web_area(win, 0.4) if win is not None else None
        frame = ax._frame(area) if area is not None else None
        if frame is None:
            return "failed: no page area found; use a pointer step"
        ox, oy = getattr(self.source, "origin", (0.0, 0.0))
        x0, y0 = frame[0] + start[0] + 1 - ox, frame[1] + start[1] + start[3] / 2 - oy
        x1, y1 = frame[0] + end[0] + end[2] - 1 - ox, frame[1] + end[1] + end[3] / 2 - oy
        self.actuator.move(x0, y0, frozenset())
        self.actuator.press(x0, y0, "left", 1)
        for i in range(1, 13):
            self.actuator.move(x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12, frozenset({"left"}))
            time.sleep(0.012)
        self.actuator.release(x1, y1, "left", 1)
        time.sleep(0.15)
        try:
            got = page.selected_text(bridge)
        except Exception:  # noqa: BLE001
            got = None
        want = f"{text}…{to}" if to else text
        if got is None:
            return f"selected «{want[:60]}» by the page's own layout (not confirmed)"
        return f"selected «{str(got).strip()[:80]}»"

    def window_is_opaque(self) -> bool:
        """The front window gives (almost) no text: a canvas, a game, an app drawn without Accessibility."""
        snap = getattr(self, "snap", None)
        if snap is None or getattr(self, "world", None) is None:
            return False
        if CANVAS_TITLES.search(str(getattr(snap, "title", "") or "")):
            return True  # drawn on a canvas: its words aren't targets by id, even when some text shows
        if getattr(snap, "has_page", False):  # a browser tab: the page counts, not the browser's own buttons
            return sum(1 for it in snap.items.values() if it.get("page")) < 15
        inside = [it for it in snap.items.values() if it["role"] not in ("MenuBarItem",)]
        return len(inside) < 15

    def maybe_preload(self) -> None:
        """A window with little or no text (Electron, canvases): Dexter will likely be needed, so it
        starts loading now, in parallel with the planner, instead of at the first pointer step."""
        if self.engine is not None or self.engine_loader is None or getattr(self, "preloading", False):
            return
        if not self.on_real_screen():
            return
        inside = sum(1 for it in (self.snap.items.values() if self.snap else []) if it["role"] != "MenuBarItem")
        if inside >= 15:
            return
        self.preloading = True
        ocr.ready()  # warms up in the background
        log.info("few elements in the window (%d): Dexter starts loading now", inside)
        threading.Thread(target=self.engine_loader, daemon=True, name="dexter-preload").start()

    def expect_met(self, expect) -> bool:
        if not expect or self.world is None:
            return False
        text = expect.get("text") if isinstance(expect, dict) else str(expect)
        if not text:
            return False
        for _ in range(8):  # the screen may take a moment
            snap = self.world.snapshot()
            if snap.has(str(text)):
                self.snap = snap
                return True
            time.sleep(0.15)
        return False

    def remember(self, expect) -> None:
        """A task that worked becomes a skill (label-based steps; ids change), replayed next time.
        Only short, clear requests whose success was checked (not complaints or long monologues)."""
        if self.skills is None or not expect or len(self.goal.split()) > 8:
            return
        steps = [st for r in self.rounds for st, res in zip(r.steps, r.results)
                 if not str(res).startswith("failed") and st.get("tool") not in ("wait", "windows")]
        if steps and all(st.get("tool") != "ax" or st.get("label") for st in steps):
            clean = [{k: v for k, v in st.items() if k != "id"} for st in steps]
            self.skills.save(self.goal, self.snap.app if self.snap else "", clean, expect)

    def on_real_screen(self) -> bool:
        """The task drives the person's real screen (the HID actuator on a display source)."""
        from .actuators import HidActuator  # noqa: PLC0415

        return isinstance(self.actuator, HidActuator)

    def field_reader(self):
        """Reads the focused field's text on the real screen; None where it can't tell (a canvas document)."""
        value = getattr(self.world, "focused_value", None) if self.on_real_screen() else None
        if value is None or self.canvas_doc_in_front():
            return None

        def read():
            try:
                return value()
            except Exception:  # noqa: BLE001
                return None
        return read

    def ax_click(self, instruction: str) -> str | None:
        """Accessibility first: a real control with the quoted label is pressed or clicked at its
        centre in tens of ms; None hands the step to Dexter (canvas, web without AX, no label)."""
        from . import ax  # noqa: PLC0415

        label = ax.label_in(instruction)
        if not label or not self.on_real_screen():
            return None  # a headless tab or another app's window: Accessibility of the real Mac is not ours to use
        t = time.perf_counter()
        found = ax.find(label)
        if found is None:
            log.info("AX: no %r (%.0f ms), Dexter instead", label, (time.perf_counter() - t) * 1000)
            return None
        element, role, text, (x, y, w, h) = found
        gx, gy = x + w / 2, y + h / 2
        ox, oy = getattr(self.source, "origin", (0.0, 0.0))
        sx, sy = gx - ox, gy - oy
        double = instruction.lower().startswith(("double-click", "double click"))
        right = instruction.lower().startswith(("right-click", "right click"))
        button = "right" if right else "left"
        if role in ax.PRESS_ACTION and not double and not right and not ax.press_in_web(element, role):
            import ApplicationServices as AS  # noqa: PLC0415

            from .safety import GUARD  # noqa: PLC0415

            GUARD.check_press(gx, gy)  # the permission-prompt guardrail holds for AX presses too
            if AS.AXUIElementPerformAction(element, "AXPress") == 0:
                log.info("AX: pressed %s «%s» in %.0f ms", role, text, (time.perf_counter() - t) * 1000)
                return "pressed (AX)"
        self.actuator.move(sx, sy, frozenset())
        for n in ((1, 2) if double else (1,)):
            self.actuator.press(sx, sy, button, n)
            self.actuator.release(sx, sy, button, n)
        self.cursor = None
        log.info("AX: %s «%s» clicked at (%.0f, %.0f) in %.0f ms", role, text, gx, gy, (time.perf_counter() - t) * 1000)
        return "released (AX)"

    def text_click(self, instruction: str) -> str | None:
        """Then the words themselves: a label that is on the screen exactly once is clicked where it's
        written, in 0.1 s. None hands the step to Dexter (no words, several of them, a field or an icon)."""
        asked = ocr.CLICK_ON_TEXT.match(instruction.strip())
        if asked is None or not ocr.ready():
            return None
        t = time.perf_counter()
        at = ocr.find_label(self.source.grab(), asked["label"], (asked["kind"] or "").strip().lower() == "link")
        took = (time.perf_counter() - t) * 1000
        if at is None:
            log.info("text: no single %r (%.0f ms), Dexter instead", asked["label"], took)
            return None
        how = (asked["how"] or "").lower()
        button = "right" if how.startswith("right") else "left"
        self.actuator.move(*at, frozenset())
        for n in ((1, 2) if how.startswith("double") else (1,)):
            self.actuator.press(*at, button, n)
            self.actuator.release(*at, button, n)
        self.cursor = None
        log.info("text: «%s» clicked at (%.0f, %.0f) in %.0f ms", asked["label"], *at, took)
        return "released (text)"

    def switch_space(self, direction: str) -> str:
        """The person's own Space shortcut, then a check that the Space really changed."""
        from . import mac  # noqa: PLC0415

        before = mac.active_space()
        hotkey = mac.space_hotkey(direction)
        if hotkey is not None and hasattr(self.actuator, "key_code"):
            self.actuator.key_code(*hotkey)
        else:
            self.actuator.keys(["ctrl", direction])
        for _ in range(15):
            time.sleep(0.1)
            after = mac.active_space()
            if before is None or after != before:
                break
        log.info("Space %s: %s -> %s", direction, before, after)
        if before is not None and after == before:
            return "failed: the Space didn't change (the Mission Control shortcut may be off)"
        return f"moved to the {'next' if direction == 'right' else 'previous'} Space"

    def global_point(self, p, fit, dx: float = 0.0, dy: float = 0.0) -> dict:
        sx, sy = fit.to_source(p.x, p.y)
        ox, oy = getattr(self.source, "origin", (0.0, 0.0))
        return {"gx": ox + sx + dx, "gy": oy + sy + dy}

    def area_box(self, area) -> tuple[float, float, float, float] | None:
        """The planner's "area" (pixels of its image) as a box of the source, or None when unusable."""
        if not isinstance(area, dict):
            return None
        try:
            x, y, w, h = (float(area[key]) for key in ("x", "y", "w", "h"))
        except (KeyError, TypeError, ValueError):
            return None
        k = 1 / getattr(self, "planner_scale", 1.0)
        lx, ly = getattr(self, "look_origin", (0.0, 0.0))
        if w * k < 24 or h * k < 24:
            return None  # too small for Dexter to see its target in context
        return (max(0.0, x * k + lx), max(0.0, y * k + ly), w * k, h * k)

    def switch_display(self, index: int) -> str:
        """Another display: frames and clicks move there (its own origin and size)."""
        from . import mac  # noqa: PLC0415
        from .actuators import HidActuator  # noqa: PLC0415

        if not any(d["index"] == index for d in self.displays or []):
            # One monitor (or no such one): "the next screen" meant a Space; switch that way.
            keys = ["ctrl", "right"] if index > self.display_index else ["ctrl", "left"]
            self.actuator.keys(keys)
            time.sleep(0.8)
            log.info("no display %d: switched Space with %s instead", index, "+".join(keys))
            return f"no display {index}; switched to the {'next' if keys[1] == 'right' else 'previous'} Space instead"
        self.source = mac.DisplaySource(index, exclude_pid=os.getpid())
        self.actuator = HidActuator(self.source.origin)
        self.display_index = index
        self.cursor = None
        if self.engine is not None:
            self.engine.warm(self.source)
        log.info("now on display %d (origin %s)", index, self.source.origin)
        return f"on display {index}"

    def snapshot(self, n: int) -> Path:
        """The planner's view: the frame, at most PLANNER_MAX_SIDE px (fewer tokens, faster)."""
        frame = self.source.grab()
        look, self.look_box = getattr(self, "look_box", None), None
        prev = getattr(self, "look_origin", (0.0, 0.0))
        self.look_origin = (0.0, 0.0)
        if look is not None:
            # The planner asked to look closer: that area of its last image, at full resolution, enlarged.
            # Coordinates in the reply keep meaning pixels of THIS (zoomed) image: planner_scale and look_origin
            # map them back.
            k = 1 / getattr(self, "planner_scale", 1.0)
            x0 = max(0, min(frame.width - 8, round(look[0] * k + prev[0])))
            y0 = max(0, min(frame.height - 8, round(look[1] * k + prev[1])))
            x1 = max(x0 + 8, min(frame.width, round((look[0] + look[2]) * k + prev[0])))
            y1 = max(y0 + 8, min(frame.height, round((look[1] + look[3]) * k + prev[1])))
            frame = frame.crop((x0, y0, x1, y1))
            self.look_origin = (float(x0), float(y0))
            self.planner_scale = PLANNER_MAX_SIDE / max(frame.width, frame.height)
            frame = frame.resize((round(frame.width * self.planner_scale), round(frame.height * self.planner_scale)))
            path = self.dir / f"round{n}-look.jpg"
            frame.convert("RGB").save(path, "JPEG", quality=85)
            log.info("look: area %s of the frame, enlarged ×%.1f", (x0, y0, x1, y1), self.planner_scale)
            return path
        side = PLANNER_TEXT_SIDE if self.snap is not None and len(self.snap.items) >= 8 else PLANNER_MAX_SIDE
        self.planner_scale = min(1.0, side / max(frame.width, frame.height))
        if self.planner_scale < 1.0:
            frame = frame.resize((round(frame.width * self.planner_scale), round(frame.height * self.planner_scale)))
        path = self.dir / f"round{n}.jpg"
        frame.convert("RGB").save(path, "JPEG", quality=80)
        return path

    def step_and_report(self, step: dict, round_: Round) -> str | None:
        if self.plan_once and getattr(self, "replan_now", False):
            # The person added an instruction mid-plan: the rest of the plan is rewritten with it.
            self.replan_now = False
            log.info("plan once: a new instruction merges into the plan")
            round_.steps.append(step)
            round_.results.append("not run: the person gave a new instruction (see «said meanwhile»); replan the rest with it")
            return "failed"
        self.batch_moved = bool(round_.steps)  # an earlier step of this batch may have changed the screen
        round_.steps.append(step)
        t = time.perf_counter()
        opens = step.get("tool") in OPENERS
        self.seen_before = glance(self.source.grab()) if opens else None
        outcome = self.run_step(step)
        self.acted_at = time.monotonic()
        round_.results.append(outcome)
        log.info("step %s -> %s (%.1f s)%s", json.dumps(step, ensure_ascii=False), outcome, time.perf_counter() - t,
                 f" pointer at {tuple(round(c) for c in self.cursor)}" if self.cursor else "")
        self.news({"kind": "step", "step": step, "outcome": outcome})
        if outcome in ("stopped", "paused", "declined"):
            return outcome
        if outcome == "handed over":
            return "handed over"
        if outcome.startswith("failed"):
            return "failed"
        if outcome == "impossible":  # Dexter found no such target: the steps after it wait, the planner looks again
            return "failed"
        if self.plan_once:
            if outcome == "timeout":
                return "failed"
            check = step.get("check")
            if check and not self.check_met(check):
                round_.results[-1] = f"{outcome}; CHECK FAILED: {json.dumps(check, ensure_ascii=False)} not seen on the screen"
                log.info("plan once: check failed after %s", json.dumps(step, ensure_ascii=False))
                return "failed"
        return None

    def check_met(self, check: dict, timeout_s: float = 2.0) -> bool:
        """A step's visible result, read from the screen text (no planner): text appeared or went away."""
        if self.world is None or not isinstance(check, dict):
            return True  # nothing to check against: trust the step
        appears, gone = check.get("appears") or check.get("text"), check.get("gone")
        deadline = time.monotonic() + timeout_s
        while True:
            try:
                snap = self.world.snapshot()
            except Exception:  # noqa: BLE001
                return True
            ok = (not appears or snap.has(str(appears))) and (not gone or not snap.has(str(gone)))
            if ok:
                self.snap = snap
                return True
            if time.monotonic() > deadline or self.stop.is_set():
                return False
            time.sleep(0.15)

    VERIFY_PROMPT = ("\n\nVERIFY ONLY: the plan has run. Is the task done exactly as asked on THIS screen (check the"
                     " text itself: formatting, replaced words)? Reply with no steps: done true/false, say why briefly.")

    def verify_now(self) -> tuple[bool, str]:
        self.let_it_draw()
        self.look()
        path = self.snapshot(len(self.rounds))
        self.verifies = getattr(self, "verifies", 0) + 1
        reply = parse_reply("".join(self.ask(self.prompt() + self.VERIFY_PROMPT, str(path))))
        ok = bool(reply.get("done")) and not reply.get("failed")
        log.info("plan once: verified %s — %s", "done" if ok else "NOT done", reply.get("say", ""))
        return ok, str(reply.get("say", ""))

    def verify_later(self, say: str) -> None:
        """Plan once: the final state is checked by the planner in the background, after «done»."""
        def run():
            try:
                self.let_it_draw()
                path = self.snapshot(len(self.rounds))
                reply = parse_reply("".join(self.verify_ask(self.prompt() + self.VERIFY_PROMPT, str(path))))
                ok = bool(reply.get("done")) and not reply.get("failed")
                log.info("plan once: verified %s — %s", "done" if ok else "NOT done", reply.get("say", ""))
                self.news({"kind": "verify", "ok": ok, "say": reply.get("say", ""), "goal": self.goal})
            except Exception as error:  # noqa: BLE001
                log.warning("plan once: verify failed: %s", error)

        threading.Thread(target=run, daemon=True, name="verify").start()

    def pipelined(self, path: Path, round_: Round, t: float):
        """Runs each step as soon as the planner has written it, while it writes the rest (OpenSkydive's
        streaming execution). The steps still queued can be edited by id when the person says something
        meanwhile (see steer)."""
        stream = StepStream()
        pending: list[dict] = []
        cv = threading.Condition()
        produced = {"done": False}

        def produce():
            try:
                for chunk in self.ask(self.prompt(), str(path)):
                    got = stream.feed(chunk)
                    if got:
                        with cv:
                            pending.extend(got)
                            cv.notify_all()
            except Exception as error:  # noqa: BLE001
                log.warning("planner stream failed: %s", error)
                produced["error"] = str(error) if isinstance(error, PlannerError) else planner_trouble(str(error))
            with cv:
                produced["done"] = True
                cv.notify_all()

        producer = threading.Thread(target=produce, daemon=True)
        producer.start()
        end = None
        first = True
        stopped = ({"say": "", "done": False, "steps": []}, "stopped")
        while True:
            with cv:
                while not pending and not produced["done"]:
                    cv.wait(0.1)
                    if self.stop.is_set():
                        break
                finished = produced["done"]
                step = pending.pop(0) if pending and end is None else None
                if end is not None:
                    pending.clear()
            if self.stop.is_set():
                stop_planners()
                return stopped
            if step is None:
                if finished:
                    break
                continue
            log.info("planner step: %s", json.dumps(step, ensure_ascii=False))
            if first:
                self.news({"kind": "plan", "say": "", "steps": [], "think_s": round(time.perf_counter() - t, 1)})
                round_.first_action_s = round(time.perf_counter() - t, 2)
                first = False
            if len(round_.steps) < MAX_STEPS_PER_ROUND:
                end = self.step_and_report(step, round_)
            if end is None and self.has_unread() and STEER:
                producer.join()  # the planner finishes this reply first (one conversation)
                with cv:
                    queued = list(pending)
                kept = self.steer(queued, round_)
                if kept is None:
                    end = "steered"
                with cv:
                    pending[:] = kept or []
        if self.stop.is_set():  # ended by a stop, not by Claude
            return stopped
        try:
            reply = parse_reply(stream.text)
        except ValueError:
            reply = {"say": "", "done": False, "steps": []}
            if not round_.steps and end is None and not getattr(self, "speaking", False):
                log.warning("planner gave no plan: %r", stream.text[:200])
                reply.update(failed=True, say="Claude ответил без плана, повторите команду")
        if produced.get("error") and end is None:
            reply.update(failed=True, done=False, say=produced["error"])
        if first:
            self.news({"kind": "plan", "say": reply["say"], "steps": [], "think_s": round(time.perf_counter() - t, 1)})
        metrics = dict(getattr(self.ask, "last_metrics", {}) or {})
        metrics["first_action_s"] = getattr(round_, "first_action_s", None)
        metrics["round_s"] = round(time.perf_counter() - t, 2)
        round_.metrics = metrics
        log.info("planner metrics: %s", json.dumps(metrics))
        self.news({"kind": "metrics", **metrics})
        if end == "steered":
            end = "failed"  # the queue was dropped: plan again from a new image (not an error)
        return reply, end

    STEER_PROMPT = ("\n\nYOUR STEPS ARE PLAYING. The person just said: {said}\nSteps done this round: {done}\nSteps"
                    " still queued (not started): {queued}\nReply with ONE JSON object: {{\"edit\":{{\"set\":[…],\"remove\":"
                    "[…]}},\"say\":\"…\"}} to change the queue (an empty edit keeps it), or {{\"stop\":true,\"say\":\"…\"}} to drop"
                    " it and plan again from a new image. Comments and praise change nothing: an empty edit.")

    def steer(self, queued: list[dict], round_: Round) -> list[dict] | None:
        """The person spoke while steps play: one planner call edits the queue by id (OpenSkydive), so a
        correction doesn't stop the batch. None: the planner dropped the queue (plan again)."""
        said = self.take_inbox()
        self.steers += 1
        self.look()
        path = self.snapshot(len(self.rounds) * 10 + self.steers)
        done = [f"{st.get('sid', '?')}: {json.dumps(st, ensure_ascii=False)} -> {res}"
                for st, res in zip(round_.steps, round_.results)]
        prompt = self.prompt() + self.STEER_PROMPT.format(
            said=" | ".join(said), done="; ".join(done)[-1500:] or "none",
            queued=json.dumps(queued, ensure_ascii=False) if queued else "none")
        t = time.perf_counter()
        try:
            text = "".join(self.ask(prompt, str(path)))
            m = re.search(r"\{.*\}", text, re.S)
            reply = json.loads(m.group(0)) if m else {}
        except Exception as error:  # noqa: BLE001
            log.warning("steer failed: %s", error)
            return queued
        log.info("steer (%.1f s) on %r: %s", time.perf_counter() - t, said, json.dumps(reply, ensure_ascii=False)[:400])
        if reply.get("say"):
            self.news({"kind": "plan", "say": reply["say"], "steps": [], "think_s": round(time.perf_counter() - t, 1)})
        if reply.get("stop"):
            return None
        out = apply_edit(queued, reply.get("edit") or {})
        extra = [st for st in reply.get("steps") or [] if isinstance(st, dict) and st.get("tool")]
        return apply_edit(out, {"set": extra}) if extra else out

    def consequential(self, step: dict) -> str | None:
        """What this step would send, delete, buy or post, decided in code (not by the planner):
        a press on such a control, or Return where such a control is on screen."""
        tool = step.get("tool")
        label = ""
        if tool == "ax":
            it = (self.snap.items.get(str(step.get("id"))) if self.snap else None) or {}
            label = it.get("label") or str(step.get("label", ""))
        elif tool == "pointer":
            from .ax import label_in  # noqa: PLC0415

            label = label_in(str(step.get("instruction", ""))) or str(step.get("instruction", ""))
        keys = [str(k).lower() for k in step.get("keys", [])] if tool == "key" else []
        snap = getattr(self, "snap", None)
        on_screen = list(snap.items.values()) if snap is not None else []
        if any(EDITING.search(it["label"]) for it in on_screen) and tool in ("key", "type", "ax"):
            return "Editing a message that is already posted"
        if keys in (["up"], ["cmd", "up"]) and any(SENDS.search(it["label"]) for it in on_screen
                                                    if it["role"].lower() in ("button", "axbutton")):
            return "↑ here may edit your last sent message"
        if tool == "key" and keys in (["return"], ["enter"], ["cmd", "return"], ["cmd", "enter"]):
            # Return presses the window's default button (a «Delete» in a dialog), or sends where a Send
            # control sits (chats). Return in a field of one's own note or event is not asked about.
            if self.snap is None:
                return None
            default = getattr(self.snap, "default_button", "") or ""
            if default and CONSEQUENTIAL.search(default):
                return default
            if any(SENDS.search(it["label"]) for it in self.snap.items.values() if it["role"].lower() in ("button", "axbutton")):
                return "Return here may send"
            return None
        if label and CONSEQUENTIAL.search(label):
            return label
        return None

    def run_step(self, step: dict) -> str:
        """One step; after a send-like one, what the screen says really happened."""
        risky = self.consequential(step) is not None
        world = self.world if self.on_real_screen() else None
        draft = getattr(world, "focused_value", None)
        before = None
        if risky and draft is not None:
            try:
                before = draft()
            except Exception:  # noqa: BLE001
                before = None
        out = self._run_step(step)
        if risky and draft is not None and not str(out).startswith(("declined", "stopped", "failed", "paused", "handed")):
            time.sleep(0.6)
            try:
                out = f"{out}; {sent_check(before, draft())}"
            except Exception:  # noqa: BLE001
                pass
            log.info("after a send-like step: %s", out)
        if step.get("tool") in ("pointer", "key", "select") and not str(out).startswith(("failed", "stopped", "declined")) \
                and self.on_real_screen() and self.canvas_doc_in_front():
            out = f"{out}; {self.docs_report()}"
        return out

    def docs_report(self) -> str:
        """What Google Docs itself says about the caret and selection, read from its hidden editing field
        (filled in screen-reader/braille mode): the check after each step on a canvas document."""
        from . import ax  # noqa: PLC0415

        time.sleep(0.15)
        try:
            selected, around = ax.focused_selection()
        except Exception:  # noqa: BLE001
            return "Docs reports: (unreadable)"
        if selected:
            return f"Docs reports selected: «{selected[:120]}»"
        if around:
            return f"Docs reports no selection; the caret's paragraph: «{around[:120]}»"
        return "Docs reports nothing (turn on braille support once if this repeats)"

    def _run_step(self, step: dict) -> str:
        if self.stop.is_set():
            return "stopped"
        what = self.consequential(step)
        if what and not step.get("confirm") and what not in self.confirmed:
            step["confirm"] = f"Подтвердите: «{what}»?"
        if step.get("confirm") and what:
            self.confirmed.add(what)
        problem = session_problem()
        if problem:  # a locked screen, a screensaver, another user: never type a password
            log.warning("session: %s", problem)
            self.paused_why = problem
            return "paused"
        question = step.get("confirm")
        if question and not self.confirm(str(question)):
            return "declined"
        tool = step.get("tool")
        if tool in ("click", "drag") and self.window_is_opaque():
            # A canvas with no text for the target (Google Docs, Figma…): Dexter finds it by its words and
            # shape; a guessed pixel doesn't. No flag lifts this (last_resort was used as a loophole).
            return ('failed: refused: raw pixel clicks/drags are not allowed on this canvas page. Use a pointer step'
                    ' that names the target: «Click the "Undo" button in the toolbar», «Double-click the word "…" in'
                    ' line 3», «Triple-click the line "…"», «Drag from the start of "…" to the end of "…"», or a menu'
                    ' by name')
        keys_low = sorted(str(k).lower().replace("command", "cmd").replace("option", "alt") for k in step.get("keys", []))
        if tool == "key" and keys_low == ["alt", "cmd", "z"]:
            return "failed: refused: ⌘⌥Z toggles Docs' screen-reader mode; never press it"
        if tool == "ax" and not step.get("label") and self.snap is not None:
            it = self.snap.items.get(str(step.get("id")))
            if it is not None:
                step["label"] = it["label"]
        if (tool == "key" and keys_low == ["cmd", "z"]) or is_undo_step(step):
            if getattr(self, "undos", 0) >= getattr(self, "edits", 0):
                return ("failed: refused: undo would undo something from before this task (this task made no edit"
                        " left to undo); fix it by editing the range instead")
            self.undos = getattr(self, "undos", 0) + 1
        elif tool in ("type", "ax") or (tool == "key" and (keys_low[-1:] and keys_low[-1] in EDIT_KEYS or keys_low in EDIT_CHORDS)):
            if tool != "ax" or step.get("do") == "set":
                self.edits = getattr(self, "edits", 0) + 1
        if tool == "key" and [str(k).lower() for k in step.get("keys", [])] in (["cmd", "a"], ["command", "a"]) \
                and not SELECT_ALL_ASKED.search(self.goal):
            return ("failed: refused: never select all to retype or reformat; edit the exact range (select those"
                    " words, then type or format)")
        if tool in REAL_MAC_TOOLS and not self.on_real_screen():
            # A headless tab or a stand-in: never the person's real apps, windows, Spaces or URLs.
            return f"failed: {tool} isn't available here; use what is on this screen"
        try:
            if tool == "pointer":
                done = self.ax_click(str(step["instruction"]))
                if done:
                    return done
                done = self.text_click(str(step["instruction"])) if not step.get("until_text") and not step.get("area") else None
                if done:
                    return done
                if self.engine is None:  # Dexter loads on the first pointer step only
                    t = time.perf_counter()
                    self.engine = self.engine_loader()
                    self.engine.warm(self.source)
                    log.info("Dexter ready for the first pointer step in %.1f s", time.perf_counter() - t)
                    if self.stop.is_set():
                        return "stopped"
                until_text = step.get("until_text")
                until = (lambda img: ocr.shows(img, until_text)) if until_text else None
                source, actuator, cursor, (dx, dy) = self.source, self.actuator, self.cursor, (0.0, 0.0)
                area = self.area_box(step.get("area"))
                if area is not None:
                    dx, dy = area[0], area[1]
                    source, actuator = AreaSource(self.source, area), AreaActuator(self.actuator, dx, dy)
                    cursor = (cursor[0] - dx, cursor[1] - dy) if cursor else None

                def play():
                    return self.engine.play(
                        str(step["instruction"]), source, actuator, cursor=cursor,
                        end="status" if until else "release",
                        timeout_s=SCROLL_TIMEOUT_S if until else POINTER_TIMEOUT_S,
                        until=until, stop=self.stop, pause=self.pause,
                        on_frame=lambda img, p, fit: self.news({"kind": "pointer", "x": p.x, "y": p.y,
                                                                **self.global_point(p, fit, dx, dy)}),
                    )

                result, pointer = play()
                if result.outcome in ("impossible", "idle") and not until and getattr(self, "batch_moved", False) \
                        and not self.stop.is_set():
                    # A target on a screen an earlier step of this batch opens may not be drawn yet: wait for
                    # the screen to settle once, then look again (Dexter waits for its target).
                    settle(1.5, real=self.on_real_screen(), stop=self.stop, look=self.source.grab)
                    result, pointer = play()
                self.cursor = (pointer.x + dx, pointer.y + dy)
                if until and result.outcome == "timeout":
                    return "failed: text never showed" if not ocr.shows(self.source.grab(), until_text) else "until"
                if result.outcome == "idle":
                    if HOVER.search(str(step["instruction"])):
                        return "pointer moved"  # a hover never presses
                    return ("failed: found nothing to press for this; look at the new image and use a click step with"
                            " its x, y, or name it differently")
                return result.outcome
            if tool in ("drag", "click", "move"):
                k = 1 / getattr(self, "planner_scale", 1.0)
                lx, ly = getattr(self, "look_origin", (0.0, 0.0))
                if tool == "move":
                    x, y = float(step["x"]) * k + lx, float(step["y"]) * k + ly
                    self.actuator.move(x, y, frozenset())
                    self.cursor = (x, y)
                    return "pointer moved"
                if tool == "click":
                    x, y = float(step["x"]) * k + lx, float(step["y"]) * k + ly
                    self.actuator.move(x, y, frozenset())
                    self.actuator.press(x, y, "left", 1)
                    self.actuator.release(x, y, "left", 1)
                    return "clicked"
                (x0, y0), (x1, y1) = step["from"], step["to"]
                x0, y0, x1, y1 = float(x0) * k + lx, float(y0) * k + ly, float(x1) * k + lx, float(y1) * k + ly
                self.actuator.move(x0, y0, frozenset())
                self.actuator.press(x0, y0, "left", 1)
                for i in range(1, 13):
                    f = i / 12
                    self.actuator.move(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, frozenset({"left"}))
                    time.sleep(0.012)
                self.actuator.release(x1, y1, "left", 1)
                return "dragged"
            if tool == "volume":  # the fast path: «громче», «без звука»
                from . import mac  # noqa: PLC0415

                return mac.set_volume(step.get("change"))
            if tool == "scroll_here":  # the fast path: the wheel where the pointer is
                from . import mac  # noqa: PLC0415

                gx, gy = mac.cursor()
                ox, oy = getattr(self.source, "origin", (0.0, 0.0))
                self.actuator.scroll(gx - ox, gy - oy, int(step.get("ticks", -8)))
                return "scrolled"
            if tool == "scroll":
                k = 1 / getattr(self, "planner_scale", 1.0)
                lx, ly = getattr(self, "look_origin", (0.0, 0.0))
                self.actuator.scroll(float(step["x"]) * k + lx, float(step["y"]) * k + ly, int(step.get("ticks", -3)))
                return "scrolled"
            if tool == "type":
                # One piece: a new spoken command waits for the typing to finish (never half a text); only
                # the person's own hand (mouse, Esc) cuts it.
                self.typing = True
                text = str(step["text"])
                field = self.field_reader()
                before = field() if field else None
                try:
                    if self.canvas_doc_in_front() and "\n" not in text and not step.get("keep_format"):
                        # A replacement takes the formatting next to it (bold leaks into new words): clear it first.
                        self.actuator.keys(["cmd", "\\"])
                        time.sleep(0.05)
                    self.actuator.type_text(text)
                finally:
                    self.typing = False
                return typed_check(text, before, field) if field else "typed"
            if tool == "key":
                keys = [str(k).lower() for k in step["keys"]]
                if keys in (["ctrl", "right"], ["control", "right"], ["ctrl", "left"], ["control", "left"]) and self.on_real_screen():
                    return self.switch_space(keys[1])
                # System shortcuts as the person set them (Spotlight, Mission Control…).
                system = {("cmd", "space"): 64, ("command", "space"): 64, ("ctrl", "up"): 32, ("control", "up"): 32}
                hid = system.get(tuple(keys))
                if hid is not None and self.on_real_screen() and hasattr(self.actuator, "key_code"):
                    from . import mac  # noqa: PLC0415

                    own = mac.symbolic_hotkey(hid)
                    if own is not None:
                        self.actuator.key_code(*own)
                        return "pressed (the person's own shortcut)"
                self.actuator.keys([str(k) for k in step["keys"]])
                return "pressed"
            if tool == "ax":
                if self.world is None:
                    return "failed: no screen text here; use pointer"
                snap = self.snap or self.world.snapshot()
                eid = step.get("id")
                if not eid and step.get("label"):
                    snap = self.world.snapshot()
                    eid = snap.find_label(str(step["label"]))
                    if eid is None:
                        return f"failed: no «{step['label']}» on screen"
                result = self.world.act(snap, str(eid), str(step.get("do", "press")), str(step.get("value", "")),
                                        actuator=self.actuator, origin=getattr(self.source, "origin", (0.0, 0.0)))
                it = snap.items.get(str(eid))
                if it is not None:
                    step["label"] = it["label"]  # remembered by label: ids change from screen to screen
                time.sleep(0.15)
                self.snap = self.world.snapshot()  # the screen moved on
                return result
            if tool == "repeat":
                keys = [str(k) for k in step.get("keys") or []] or ["left"]
                moves = max(1, min(400, int(step.get("moves", 40))))
                TEMPO["rate"] = max(2.0, min(25.0, float(step.get("rate", TEMPO["rate"]))))
                done = 0
                for i in range(moves):
                    if self.stop.is_set():
                        return f"stopped after {done} moves"
                    self.actuator.keys([keys[i % len(keys)]])
                    done += 1
                    time.sleep(1.0 / TEMPO["rate"])
                return f"repeated {done} moves at {TEMPO['rate']:.0f}/s"
            if tool == "open":
                target = str(step.get("target", ""))
                same = already_open(target, str(getattr(self.snap, "title", "") or "") if self.snap else "")
                if same:
                    return f"not opened: it is already in front ({same}); use it"
                browser = front_browser()
                if browser and is_url(target) and not target.lower().startswith(("mailto:", "x-apple")):
                    # A browser is in front: the link opens in a new tab of THIS window (macOS would send
                    # it to the default browser, possibly another one on another Space).
                    self.actuator.keys(["cmd", "t"])
                    settle(0.6, real=True, stop=self.stop)
                    self.actuator.type_text(target)
                    self.actuator.keys(["return"])
                    return f"opened in a new tab of the front {browser} window"
                return open_target(target)
            if tool == "annotate":
                k = 1 / getattr(self, "planner_scale", 1.0)
                ox, oy = getattr(self.source, "origin", (0.0, 0.0))
                self.news({"kind": "annotate", "clear": bool(step.get("clear")), "text": str(step.get("text", "")),
                           "gx": ox + float(step.get("x", 0)) * k + getattr(self, "look_origin", (0.0, 0.0))[0],
                           "gy": oy + float(step.get("y", 0)) * k + getattr(self, "look_origin", (0.0, 0.0))[1],
                           "color": str(step.get("color", "violet")), "size": float(step.get("size", 24))})
                return "annotated"
            if tool == "windows":
                return list_windows()
            if tool in ("select", "caret", "menu"):
                if not self.on_real_screen():
                    return f"failed: {tool} isn't available here"
                from . import ax  # noqa: PLC0415

                if tool == "select":
                    if self.canvas_doc_in_front():
                        return self.page_select(str(step.get("text", "")), str(step.get("to", "")))
                    return ax.select_text(str(step.get("text", "")), nth=int(step.get("nth", 1) or 1))
                if tool == "caret":
                    return ax.place_caret(after=str(step.get("after", "")), before=str(step.get("before", "")))
                return ax.press_menu([str(x) for x in step.get("path", [])])
            if tool == "display":
                return self.switch_display(int(step.get("index", 0)))
            if tool == "app":
                result = bring_forward(str(step["name"]))
                if not result.startswith("failed") and self.displays and len(self.displays) > 1:
                    from . import mac  # noqa: PLC0415

                    index = mac.work_display()  # the app's window may be on the other screen
                    if index != self.display_index:
                        self.switch_display(index)
                        result += f"; now seeing display {index}, where its window is"
                return result
            if tool == "wait":
                return settle(min(float(step.get("seconds", 1)), 5.0), real=self.on_real_screen(), stop=self.stop, look=self.source.grab)
            return f"failed: unknown tool {tool!r}"
        except Stopped:
            return "stopped"
        except NotATarget as miss:
            log.warning("not a target: %s", miss)
            return f"failed: {miss}"
        except PermissionDialog as handover:
            log.warning("guardrail: %s", handover)
            self.handed_over = str(handover)
            return "handed over"
        except Exception as error:  # noqa: BLE001 - reported to the planner, which decides
            log.exception("step failed")
            return f"failed: {error}"

    def finish(self, how: str, started: float, say: str = "") -> dict:
        result = {"outcome": how, "say": say, "rounds": len(self.rounds), "seconds": round(time.perf_counter() - started, 1)}
        log.info("task end: %s", json.dumps(result, ensure_ascii=False))
        self.news({"kind": "end", **result})
        return result
