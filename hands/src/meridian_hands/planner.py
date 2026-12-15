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
from .actuators import Actuator
from .engine import Engine
from .frames import Source

log = logging.getLogger(__name__)

MAX_ROUNDS = 12
MAX_STEPS_PER_ROUND = 6
POINTER_TIMEOUT_S = 12.0
SCROLL_TIMEOUT_S = 8.0

SYSTEM = """You operate a Mac for the person through a fast pointer model ("hands").
You see the current screen of the target (image file given). Reply with ONE JSON object only:
{"say": "<one short sentence for the person, in the language the task is written in>",
 "done": <true when the task is complete, verified on THIS image>,
 "steps": [ ... up to 6 steps, empty when done ... ]}
Step kinds:
 {"tool":"pointer","instruction":"Click the \\"Submit\\" button"}  - one target per instruction, start with
    Click / Double-click / Right-click / Drag / Scroll, quote visible text, add where it is if ambiguous
 {"tool":"pointer","instruction":"Scroll down the \\"Country\\" list","until_text":"Uruguay"} - scrolls until that text
    shows; ALWAYS give until_text when scrolling to find something
 {"tool":"scroll","x":420,"y":300,"ticks":-5} - plain wheel scroll at a pixel of THIS image (negative = down),
    when there is nothing to name
 {"tool":"type","text":"hello"}   - types into the focused field (click it first)
 {"tool":"key","keys":["cmd","a"]} - a key or chord
 {"tool":"wait","seconds":1}
Any step that sends, posts, buys, deletes permanently or deletes many things must carry
"confirm": "<question for the person>" and will run only after they agree.
Plan only what you can see; after the steps run you get a new image to check. Never type passwords."""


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
    reply["say"] = str(reply.get("say") or "")
    return reply


def claude_ask(model: str = "sonnet", timeout_s: float = 120.0) -> Callable[[str, str], str]:
    """The planner through Claude Code (`claude -p`), reading the frame from a file."""
    exe = shutil.which("claude") or str(Path.home() / ".local/bin/claude")

    def ask(prompt: str, image_path: str) -> str:
        cmd = [exe, "-p", "--output-format", "json", "--model", model, "--allowedTools", "Read",
               "--disallowedTools", "Agent", "Task", "Bash", "Write", "Edit", "WebFetch", "WebSearch",
               "--add-dir", str(Path(image_path).parent)]
        out = subprocess.run(cmd, input=f"{prompt}\n\nThe screen image: {image_path}", capture_output=True,
                             text=True, timeout=timeout_s, check=False)
        if out.returncode != 0:
            raise RuntimeError(f"claude -p failed: {out.stderr[-400:]}")
        return json.loads(out.stdout).get("result", "")

    return ask


class Task:
    """One goal, run to the end (or stopped). Thread-safe stop/pause from outside."""

    def __init__(self, goal: str, engine: Engine, source: Source, actuator: Actuator,
                 ask: Callable[[str, str], str], confirm: Callable[[str], bool] = lambda q: False,
                 news: Callable[[dict], None] = lambda e: None):
        self.goal = goal
        self.engine = engine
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

    def prompt(self) -> str:
        history = "\n".join(
            f"Round {i + 1}: planned {json.dumps(r.steps, ensure_ascii=False)} -> {r.results}"
            for i, r in enumerate(self.rounds[-4:])
        )
        return f"{SYSTEM}\n\nThe person's task: {self.goal}\n{('So far:\n' + history) if history else ''}"

    def run(self) -> dict:
        started = time.perf_counter()
        for n in range(MAX_ROUNDS):
            if self.stop.is_set():
                return self.finish("stopped", started)
            frame = self.source.grab()
            path = self.dir / f"round{n}.png"
            frame.save(path)
            t = time.perf_counter()
            try:
                reply = parse_reply(self.ask(self.prompt(), str(path)))
            except ValueError:
                reply = parse_reply(self.ask(self.prompt() + "\n\nReply with the JSON object only.", str(path)))
            self.news({"kind": "plan", "say": reply["say"], "steps": reply["steps"], "think_s": round(time.perf_counter() - t, 1)})
            if reply["done"] or not reply["steps"]:
                return self.finish("done", started, reply["say"])
            round_ = Round(reply["say"], reply["steps"])
            self.rounds.append(round_)
            for step in reply["steps"]:
                outcome = self.run_step(step)
                round_.results.append(outcome)
                self.news({"kind": "step", "step": step, "outcome": outcome})
                if outcome in ("stopped", "paused", "declined"):
                    return self.finish(outcome, started)
                if outcome.startswith("failed"):
                    break
        return self.finish("rounds", started)

    def run_step(self, step: dict) -> str:
        if self.stop.is_set():
            return "stopped"
        question = step.get("confirm")
        if question and not self.confirm(str(question)):
            return "declined"
        tool = step.get("tool")
        try:
            if tool == "pointer":
                until_text = step.get("until_text")
                until = (lambda img: ocr.shows(img, until_text)) if until_text else None
                result, pointer = self.engine.play(
                    str(step["instruction"]), self.source, self.actuator, cursor=self.cursor,
                    end="status" if until else "release",
                    timeout_s=SCROLL_TIMEOUT_S if until else POINTER_TIMEOUT_S,
                    until=until, stop=self.stop, pause=self.pause,
                    on_frame=lambda img, p, fit: self.news({"kind": "pointer", "x": p.x, "y": p.y}),
                )
                self.cursor = (pointer.x, pointer.y)
                if until and result.outcome == "timeout":
                    return "failed: text never showed" if not ocr.shows(self.source.grab(), until_text) else "until"
                return result.outcome
            if tool == "scroll":
                self.actuator.scroll(float(step["x"]), float(step["y"]), int(step.get("ticks", -3)))
                return "scrolled"
            if tool == "type":
                self.actuator.type_text(str(step["text"]))
                return "typed"
            if tool == "key":
                self.actuator.keys([str(k) for k in step["keys"]])
                return "pressed"
            if tool == "wait":
                time.sleep(min(float(step.get("seconds", 1)), 5.0))
                return "waited"
            return f"failed: unknown tool {tool!r}"
        except Exception as error:  # noqa: BLE001 - reported to the planner, which decides
            log.exception("step failed")
            return f"failed: {error}"

    def finish(self, how: str, started: float, say: str = "") -> dict:
        result = {"outcome": how, "say": say, "rounds": len(self.rounds), "seconds": round(time.perf_counter() - started, 1)}
        self.news({"kind": "end", **result})
        return result
