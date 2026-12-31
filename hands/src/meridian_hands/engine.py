"""Plays one Dexter-1 instruction ("Click the "Submit" button") on a source with an actuator.

Lockstep playback: the model was trained on 30 Hz control with answers about two
frames after the frame it read. On an ordinary Mac an answer takes ~1 s, so the
engine keeps its own clock: time stands still while the model thinks, then the
answer plays from two frames after the request, exactly as on a fast GPU. On a
static screen (most UIs between clicks) the model can't tell the difference.

This replaces Steelman's WebSocket server and Mac client with one in-process
loop; the history and prompt code is theirs (dexter_server.session), unchanged.
"""

from __future__ import annotations

import logging
import math
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field

from PIL import Image

from dexter_model.episode import format_task_prompt
from dexter_server.config import PROBE_INSTRUCTION, PROMPT_DEVICE
from dexter_server.model_settings import StepThresholds
from dexter_server.session import ConnectionState, JpegFrame, Observation, build_probe, decide_step_status
from vla_protocol import messages as thin

from .actuators import Actuator
from .frames import CANVAS_H, CANVAS_W, Fit, Source, compose

log = logging.getLogger(__name__)

# The checkpoint's own numbers (model_settings.json), but a step ends at 0.6 and not the file's 0.9:
# Steelman's published benchmark runs used 0.6 (dexter #45), and 0.9 only makes a finished step linger.
PLAY_NUMBERS = thin.PlayNumbers(button_threshold=0.5, cursor_deadzone=0.0, scroll_threshold=0.5, scroll_gain=1.0)
STEP_ENDS = StepThresholds(complete=0.6, impossible=0.6)

SESSION = "hands"
DOUBLE_CLICK_S = 0.5
UNTIL_EVERY_FRAMES = 15


# A press starts within 0.4 s of model time in all 67 good clicks out of 97 (tools/click_cases.py): with
# neither a press nor a scroll by now there won't be one, and the planner should hear it in seconds, not
# in 25. No second try from elsewhere: of ten such cases it hit two and pressed something else in two.
IDLE_S = 0.7

WALL_FACTOR = 2.5  # a pointer step ends after timeout_s × this in wall time, whatever the frame count


@dataclass
class Result:
    outcome: str  # released | complete | impossible | idle (no press, no scroll) | until | timeout | stopped | paused
    calls: int = 0
    wall_s: float = 0.0
    virtual_s: float = 0.0
    press: tuple[float, float, str] | None = None  # first press, source points
    inference_ms: list[float] = field(default_factory=list)

    def summary(self) -> dict:
        ms = sorted(self.inference_ms)
        return {
            "outcome": self.outcome,
            "calls": self.calls,
            "wall_s": round(self.wall_s, 2),
            "virtual_s": round(self.virtual_s, 2),
            "press": [round(self.press[0]), round(self.press[1]), self.press[2]] if self.press else None,
            "inference_ms_median": round(ms[len(ms) // 2]) if ms else None,
        }


def presses_twice(rows) -> bool:
    for col in (2, 3):
        down = [r[col] >= PLAY_NUMBERS.button_threshold for r in rows]
        if sum(1 for b, n in zip([False, *down[:-1]], down, strict=True) if n and not b) >= 2:
            return True
    return False


def presses_again(rows) -> bool:
    """Whether a button goes down again later in these rows (the second click of a double)."""
    return any(r[2] >= PLAY_NUMBERS.button_threshold or r[3] >= PLAY_NUMBERS.button_threshold for r in rows)


def wants_right_click(instruction: str) -> bool:
    return bool(re.search(r"right[- ]?click|secondary click|context menu|правой кнопк|правый клик|контекстн", instruction, re.I))


class Pointer:
    """The agent's mouse: model rows (canvas 0..1) -> actuator events (source points).
    Mirrors vla_client.screen.MousePolicy, the client the model was trained with."""

    def __init__(self, actuator: Actuator, cursor: tuple[float, float]):
        self.actuator = actuator
        self.x, self.y = cursor  # canvas px
        self.allow_right = False  # a «click» is the left button unless the instruction asks for a right-click
        self.left = self.right = False
        self.acc = 0.0
        self.unreported = 0.0
        self.last_press = -10.0
        self.clicks = 1
        self.first_press: tuple[float, float, str] | None = None
        self.scrolled = False

    def state(self) -> list[float]:
        scroll, self.unreported = self.unreported, 0.0
        return [min(max(self.x / CANVAS_W, 0.0), 1.0), min(max(self.y / CANVAS_H, 0.0), 1.0),
                float(self.left), float(self.right), scroll]

    def held(self) -> frozenset[str]:
        return frozenset(n for n, h in (("left", self.left), ("right", self.right)) if h)

    def apply(self, row, fit: Fit, now: float) -> bool:
        """Plays one row; True when a button was let go (the end of a gesture)."""
        x, y, lv, rv, sv = row
        want_l = lv > PLAY_NUMBERS.button_threshold
        want_r = rv > PLAY_NUMBERS.button_threshold
        if want_r and not self.allow_right:  # the model's right button on a plain click: the left one
            want_l, want_r = True, False
        scroll = sv if abs(sv) >= PLAY_NUMBERS.scroll_threshold else 0.0
        released = (self.left and not want_l) or (self.right and not want_r)
        if not released:
            cx = min(max(x, 0.0), 1.0) * CANVAS_W
            cy = min(max(y, 0.0), 1.0) * CANVAS_H
            if (cx, cy) != (self.x, self.y):
                self.x, self.y = cx, cy
                self.actuator.move(*fit.to_source(cx, cy), self.held())
        sx, sy = fit.to_source(self.x, self.y)
        for want, held, name in ((want_l, self.left, "left"), (want_r, self.right, "right")):
            if want and not held:
                if name == "left":
                    self.clicks = self.clicks + 1 if now - self.last_press < DOUBLE_CLICK_S else 1
                    self.last_press = now
                else:
                    self.clicks = 1
                if self.first_press is None:
                    self.first_press = (sx, sy, name)
                self.actuator.press(sx, sy, name, self.clicks)
            elif held and not want:
                self.actuator.release(sx, sy, name, self.clicks)
        self.left, self.right = want_l, want_r
        self.acc += scroll * PLAY_NUMBERS.scroll_gain
        ticks = math.trunc(self.acc)
        self.acc -= ticks
        self.unreported = max(self.unreported, scroll, key=abs)
        if ticks:
            self.scrolled = True
            self.actuator.scroll(sx, sy, ticks)
        return released

    def release_all(self, fit: Fit) -> None:
        sx, sy = fit.to_source(self.x, self.y)
        for name, held in (("left", self.left), ("right", self.right)):
            if held:
                self.actuator.release(sx, sy, name, 1)
        self.left = self.right = False


class Engine:
    def __init__(self, runner):
        self.runner = runner
        self.config = runner.checkpoint
        self.warmed = False
        self.lock = threading.Lock()

    def think(self, fire):
        started = time.perf_counter()
        result = self.runner.run(fire)
        return result, (time.perf_counter() - started) * 1000

    def warm(self, source: Source) -> float:
        """The first call compiles Metal kernels; do it before the person waits on a click."""
        if self.warmed:
            return 0.0
        jpeg, _, _ = compose(source.grab(), (CANVAS_W / 2, CANVAS_H / 2))
        prompt = format_task_prompt(PROBE_INSTRUCTION, PROMPT_DEVICE, CANVAS_W, CANVAS_H)
        _, ms = self.think(build_probe(self.config, prompt, JpegFrame.read(jpeg)))
        self.warmed = True
        return ms

    def play(
        self,
        instruction: str,
        source: Source,
        actuator: Actuator,
        *,
        cursor: tuple[float, float] | None = None,
        end: str = "release",
        timeout_s: float = 15.0,
        until: Callable[[Image.Image], bool] | None = None,
        stop: threading.Event | None = None,
        pause: threading.Event | None = None,
        on_frame: Callable[[Image.Image, Pointer, Fit], None] | None = None,
    ) -> tuple[Result, Pointer]:
        from .actuators import Stopped  # noqa: PLC0415

        with self.lock:
            try:
                return self._play(instruction, source, actuator, cursor, end, timeout_s, until, stop, pause, on_frame)
            except Stopped:
                # The brake: the pointer stays, held buttons were released by the stop.
                return Result("stopped"), Pointer(actuator, cursor or (CANVAS_W / 2, CANVAS_H / 2))

    def _play(self, instruction, source, actuator, cursor, end, timeout_s, until, stop, pause, on_frame):
        cfg = self.config
        hz, stride, offset = cfg.control_hz, cfg.chunk_size, cfg.action_offset
        prompt = format_task_prompt(instruction.strip(), PROMPT_DEVICE, CANVAS_W, CANVAS_H)
        state = ConnectionState(cfg, prompt)
        state.begin(SESSION)
        pointer = Pointer(actuator, cursor or (CANVAS_W / 2, CANVAS_H / 2))
        pointer.allow_right = wants_right_click(instruction)
        result = Result("timeout")
        steps: list[tuple[int, list]] = []
        last_req: int | None = None
        req_after = 0
        ending_frame: int | None = None
        ending = None
        started = time.perf_counter()
        fit = None
        frame = 0
        while frame < timeout_s * hz:
            if time.perf_counter() - started > timeout_s * WALL_FACTOR:
                break  # slow inference (a busy Mac): the timeout holds in wall time too (113 s seen on 16.12)
            now = frame / hz
            if stop is not None and stop.is_set():
                result.outcome = "stopped"
                break
            if pause is not None and pause.is_set():
                result.outcome = "paused"
                break
            if until is None and now >= IDLE_S and pointer.first_press is None and not pointer.scrolled:
                result.outcome = "idle"
                break
            # Play this frame's row.
            step = next((s for s in steps if s[0] <= frame < s[0] + len(s[1])), None)
            image = source.grab()
            if fit is None or (fit.w, fit.h) != (image.width, image.height):
                fit = Fit.of(image.width, image.height)
            if (step is not None and pointer.apply(step[1][frame - step[0]], fit, now) and end == "release"
                    and not presses_again(step[1][frame - step[0] + 1:])):
                # The gesture ends with its last release: a double click is two presses in one chunk.
                result.outcome = "released"
                image = source.grab()
                if on_frame:
                    on_frame(image, pointer, fit)
                break
            if step is not None:
                image = source.grab()
            jpeg, fit, canvas = compose(image, (pointer.x, pointer.y))
            if on_frame:
                on_frame(image, pointer, fit)
            if until is not None and frame and frame % UNTIL_EVERY_FRAMES == 0 and until(image):
                result.outcome = "until"
                break
            request = last_req is None or (frame >= req_after and frame - last_req >= stride)
            state.observe(Observation(SESSION, JpegFrame.read(jpeg), pointer.state(), frame, now, request))
            if request:
                last_req = frame
                call = state.take_call()
                answer, ms = self.think(call.fire)
                result.calls += 1
                result.inference_ms.append(ms)
                rows = [list(map(float, r)) for r in answer.actions.tolist()]
                start = max([frame + offset, *(s[0] + len(s[1]) for s in steps)])
                steps = [s for s in steps if s[0] + len(s[1]) > frame] + [(start, rows)]
                req_after = start + len(rows) if presses_twice(rows) else start + max(1, len(rows) - offset)
                status = decide_step_status(answer.task_status, STEP_ENDS)
                if end == "status" and ending_frame is None and status in (thin.StepStatus.COMPLETE,
                                                                            thin.StepStatus.IMPOSSIBLE):
                    ending_frame, ending = start + len(rows), status.value
            if ending_frame is not None and frame + 1 >= ending_frame:
                result.outcome = ending
                break
            frame += 1
        if fit is not None:
            pointer.release_all(fit)
        result.press = pointer.first_press
        result.wall_s = time.perf_counter() - started
        result.virtual_s = frame / hz
        return result, pointer
