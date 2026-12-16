"""The Space Dive sidecar: a local socket Meridian (and its MCP tools) talk to.

JSON lines over a Unix socket, one request per connection:
  {"op":"status"}                         -> {"name","loaded","busy","permissions","ui","bar_toggles"}
  {"op":"bar"}                            -> shows the ⌃⌥Space bar: {"ok":true}; {"ok":false} without the UI
  {"op":"permissions","request":"screen"|"ax"} -> asks macOS (lists Meridian Agents in Settings)
  {"op":"windows"}                        -> [{"id","app","pid","title","frame"}...]
  {"op":"screenshot","window":id}         -> {"png": base64, "width","height"}
  {"op":"do","goal":"...", "window":id?, "mode":"foreground"|"background"}
                                          -> streams {"event":{...}} lines, then {"result":{...}}
  {"op":"steps","steps":[...], "window":id?, "mode":...}  -> the same for a ready plan (an agent planned)
  {"op":"stop"} / {"op":"pause"} / {"op":"resume"}
The model loads on first use and unloads after IDLE_UNLOAD_S without work.
"""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import socket
import threading
import time
from pathlib import Path

from .actuators import HidActuator, PidActuator
from .planner import Task, claude_session, claude_stream

log = logging.getLogger(__name__)

NAME = "Space Dive"  # the product name lives here only; Meridian passes its own via --name
IDLE_UNLOAD_S = 600
SUPPORT = Path.home() / "Library/Application Support/Meridian/hands"


def pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:  # exists, someone else's
        return True
    return True


def watch_parent(pid: int, alive=pid_alive, leave=os._exit, sleep=time.sleep, every_s: float = 2.0) -> None:
    """Returns (through `leave`) once `pid` is gone: Meridian quit or crashed, so the sidecar goes too."""
    while alive(pid):
        sleep(every_s)
    log.info("parent %s is gone; leaving", pid)
    leave(0)


def start_parent_watch(pid: int | None) -> threading.Thread | None:
    if not pid:
        return None
    thread = threading.Thread(target=watch_parent, args=(pid,), daemon=True, name="parent-watch")
    thread.start()
    return thread


VOICE_MODEL = "parakeet-tdt-0.6b-v3-mlx-8bit"


class Hands:
    def __init__(self, model_dir: Path, ask=None, planner: str = "sonnet", name: str = NAME):
        self.model_dir = model_dir
        self.name = name
        # "Кто думает" in Settings picks the planner. A warm persistent session by default;
        # MERIDIAN_HANDS_PLANNER=stream: a fresh `claude -p` per round (the old way, to compare).
        self.ask = ask or (claude_stream(planner) if os.environ.get("MERIDIAN_HANDS_PLANNER") == "stream"
                           else claude_session(planner))
        # A fast model for short requests' first round (MERIDIAN_HANDS_FAST=off turns it off).
        self.ask_fast = None if ask is not None or os.environ.get("MERIDIAN_HANDS_FAST") == "off" else claude_session(
            os.environ.get("MERIDIAN_HANDS_FAST", "haiku"))
        from .skills import Skills  # noqa: PLC0415

        self.skills = Skills(Path(model_dir).parent.parent / "skills.json")
        self.ui = None  # set by ui.run_ui: an object with show_bar(), safe to call from any thread
        self.bar_toggles = 0  # the bar shown or hidden by the hotkey or the "bar" op
        # Dictation's model, next to Dexter's in the models folder (prepare.sh downloads both).
        from .voice import Transcriber  # noqa: PLC0415

        self.voice = Transcriber(Path(model_dir).parent / VOICE_MODEL)
        from .intents_llm import MODEL_NAME as _INTENT  # noqa: PLC0415

        os.environ.setdefault("MERIDIAN_HANDS_INTENT_MODEL", str(Path(model_dir).parent / _INTENT))
        self.engine = None
        self.pinned = False  # a voice session keeps Dexter loaded until it ends
        self.task: Task | None = None
        self.lock = threading.Lock()
        self.last_used = time.monotonic()
        threading.Thread(target=self.unload_when_idle, daemon=True).start()

    def ensure_engine(self):
        with self.lock:
            if self.engine is None:
                from .engine import Engine  # noqa: PLC0415
                from .model import load_runner  # noqa: PLC0415

                self.engine = Engine(load_runner(self.model_dir))
            self.last_used = time.monotonic()
            return self.engine

    def unload_when_idle(self):
        while True:
            time.sleep(30)
            with self.lock:
                if (self.engine is not None and self.task is None and not self.pinned
                        and time.monotonic() - self.last_used > IDLE_UNLOAD_S):
                    import gc  # noqa: PLC0415

                    import mlx.core as mx  # noqa: PLC0415

                    self.engine = None
                    gc.collect()
                    mx.clear_cache()
                    log.info("model unloaded after idle")

    def target(self, req: dict):
        from . import mac  # noqa: PLC0415

        window = req.get("window")
        if req.get("mode", "foreground") == "background":
            if window is None:
                raise ValueError("background mode needs a window")
            src = mac.WindowSource(int(window))
            return src, PidActuator(src.pid, src.window_id, src.origin)
        src = mac.WindowSource(int(window)) if window is not None else mac.DisplaySource(exclude_pid=os.getpid())
        return src, HidActuator(src.origin)

    def planner_missing(self) -> str | None:
        ready = getattr(self.ask, "ready", None)
        return ready() if ready else None

    def handle(self, req: dict, send) -> None:
        op = req.get("op")
        from . import mac  # noqa: PLC0415

        if op == "status":
            send({"name": self.name, "loaded": self.engine is not None, "busy": self.task is not None,
                  "permissions": mac.permissions(), "ui": self.ui is not None, "bar_toggles": self.bar_toggles,
                  "bar_visible": bool(self.ui and self.ui.visible()),
                  "typing_ready": bool(self.ui and self.ui.typing_ready()),
                  "confirm_open": bool(self.ui and getattr(self.ui, "confirm_open", lambda: False)()), "running": bool(self.ui and self.ui.running())})
        elif op == "bar":
            if self.ui is None:
                send({"ok": False})
                return
            self.bar_toggles += 1
            self.ui.show_bar()
            send({"ok": True})
        elif op == "listen":
            # Hands-free: the bar opens listening, and what's heard runs as the task.
            if self.ui is None or not hasattr(self.ui, "listen"):
                send({"ok": False})
                return
            self.ui.listen()
            send({"ok": True})
        elif op == "task":
            # A request as if typed into the bar: the same path as a spoken one (planner, skills, checks).
            if self.ui is None or not hasattr(self.ui, "task"):
                send({"ok": False})
                return
            self.ui.task(str(req.get("goal", "")))
            send({"ok": True})
        elif op == "mode":
            # The A/B setting: plan once (one planner call per task) or the planner in the loop (default).
            from . import planner  # noqa: PLC0415

            if "plan_once" in req:
                planner.PLAN_ONCE = bool(req["plan_once"])
                log.info("mode: plan_once=%s", planner.PLAN_ONCE)
            send({"ok": True, "plan_once": planner.PLAN_ONCE})
        elif op == "decline":
            # Declines an open confirmation. There is deliberately no socket op that says yes:
            # send/delete/buy are confirmed only by the person (voice or the button).
            if self.ui is None or not hasattr(self.ui, "decline"):
                send({"ok": False})
                return
            send({"ok": bool(self.ui.decline())})
        elif op == "session":
            # The voice session, as ⌃⌥Space starts it.
            if self.ui is None or not hasattr(self.ui, "session"):
                send({"ok": False})
                return
            self.ui.session()
            send({"ok": True})
        elif op == "permissions":
            send({"asked": req["request"], "granted": mac.request(req["request"]), "permissions": mac.permissions()})
        elif op == "windows":
            send({"windows": mac.windows()})
        elif op == "screenshot":
            image = mac.WindowSource(int(req["window"])).grab()
            buf = io.BytesIO()
            image.save(buf, "PNG")
            send({"png": base64.b64encode(buf.getvalue()).decode(), "width": image.width, "height": image.height})
        elif op in ("do", "steps"):
            if self.task is not None:
                send({"error": "busy"})
                return
            missing = self.planner_missing() if op == "do" else None
            if missing:
                send({"result": {"outcome": "unavailable", "say": missing, "rounds": 0, "seconds": 0}})
                return
            source, actuator = self.target(req)
            engine = self.ensure_engine()
            engine.warm(source)
            if op == "do":
                ask = self.ask
            else:
                plan = list(req["steps"])

                def ask(_prompt, _image, plan=plan):  # one round with the agent's own plan, then done
                    reply = {"say": "", "done": not plan, "steps": plan[:]}
                    plan.clear()
                    return json.dumps(reply)

            task = Task(req.get("goal", "the steps given"), engine, source, actuator, ask,
                        confirm=lambda q: bool(req.get("allow_consequential")),
                        news=lambda e: e["kind"] == "pointer" or send({"event": e}))
            self.task = task
            try:
                send({"result": task.run()})
            finally:
                self.task = None
                self.last_used = time.monotonic()
        elif op in ("stop", "pause", "resume"):
            task = self.task
            if task is not None:
                {"stop": task.stop.set, "pause": task.pause.set, "resume": task.pause.clear}[op]()
            send({"ok": task is not None})
        else:
            send({"error": f"unknown op {op!r}"})


def listen(path: Path) -> socket.socket:
    """The socket at `path` (up to 103 bytes: macOS sun_path holds 104 with the NUL)."""
    if len(os.fsencode(path)) > 103:
        raise ValueError(f"socket path longer than 103 bytes: {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() or path.is_symlink():
        path.unlink()
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    sock.bind(os.fsencode(path))
    os.chmod(path, 0o600)
    sock.listen(8)
    return sock


def serve(hands: Hands, path: Path, sock: socket.socket | None = None) -> None:
    sock = sock or listen(path)
    log.info("%s listening on %s", hands.name, path)
    while True:
        conn, _ = sock.accept()
        threading.Thread(target=client, args=(hands, conn), daemon=True).start()


def client(hands: Hands, conn: socket.socket) -> None:
    try:
        _client(hands, conn)
    except (BrokenPipeError, ConnectionResetError):  # a status client that hung up early
        pass


def _client(hands: Hands, conn: socket.socket) -> None:
    with conn, conn.makefile("rwb") as f:
        def send(obj):
            try:
                f.write((json.dumps(obj, ensure_ascii=False) + "\n").encode())
                f.flush()
            except (BrokenPipeError, ConnectionResetError):  # the client went away early: nothing to tell
                pass

        line = f.readline()
        try:
            hands.handle(json.loads(line), send)
        except Exception as error:  # noqa: BLE001 - the caller gets it
            log.exception("request failed")
            send({"error": str(error)})


def arguments(description: str):
    import argparse  # noqa: PLC0415

    ap = argparse.ArgumentParser(description=description)
    ap.add_argument("--model", type=Path, default=SUPPORT / "models/Dexter-1-0.8B")
    ap.add_argument("--socket", type=Path, default=SUPPORT / "hands.sock", help="Unix socket, at most 103 bytes")
    ap.add_argument("--planner", default="sonnet", help="claude model for planning: sonnet (default, best) | haiku | opus")
    ap.add_argument("--name", default=NAME, help="the product name people see (Meridian passes its own)")
    ap.add_argument("--parent-pid", type=int, default=None, help="leave when this process (Meridian) is gone")
    return ap


def main() -> None:
    a = arguments(f"{NAME} sidecar").parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s", force=True)
    start_parent_watch(a.parent_pid)
    serve(Hands(a.model, planner=a.planner, name=a.name), a.socket)


if __name__ == "__main__":
    main()
