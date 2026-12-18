"""Claude's refusals, failed fast steps and the mouse: never a silent «Готово» (2026-12-17: an expired
sign-in answered every phrase with nothing, and each one was shown as done)."""

import json
import types

import pytest

from meridian_hands import planner
from meridian_hands.actuators import NullActuator
from meridian_hands.intents_llm import trusted
from meridian_hands.intents import Intent, key
from meridian_hands.ui import fixed_plan
from test_world import FakeSource, FakeWorld

EXPIRED = "Failed to authenticate: OAuth session expired and could not be refreshed"


def claude(tmp_path, body):
    """A stand-in `claude`: reads one message per line, answers with `body` (python)."""
    exe = tmp_path / "claude"
    exe.write_text("#!/usr/bin/python3\nimport json, sys\nfor line in sys.stdin:\n" +
                   "".join(f"    {ln}\n" for ln in body.splitlines()))
    exe.chmod(0o755)
    return str(exe)


def run(monkeypatch, exe, goal="открой канал"):
    monkeypatch.setattr(planner, "find_claude", lambda *a, **k: exe)
    ask = planner.claude_session("sonnet")
    task = planner.Task(goal, None, FakeSource(), NullActuator(), planner.routed(goal, None, ask), world=FakeWorld())
    try:
        return task.run(), ask
    finally:
        planner.stop_planners()


def test_an_expired_sign_in_is_said_not_done(monkeypatch, tmp_path):
    exe = claude(tmp_path, f'print(json.dumps({{"type": "result", "is_error": True, "result": {EXPIRED!r}}}), flush=True)')
    result, _ = run(monkeypatch, exe)
    assert result["outcome"] == "not_done"
    assert "войти заново" in result["say"]


def test_claude_that_quits_without_a_word_is_an_error(monkeypatch, tmp_path):
    result, _ = run(monkeypatch, claude(tmp_path, "sys.exit(1)"))
    assert result["outcome"] == "not_done" and "не ответил" in result["say"]


def test_after_a_fresh_sign_in_the_next_phrase_works(monkeypatch, tmp_path):
    bad = claude(tmp_path, f'print(json.dumps({{"type": "result", "is_error": True, "result": {EXPIRED!r}}}), flush=True)')
    monkeypatch.setattr(planner, "find_claude", lambda *a, **k: bad)
    ask = planner.claude_session("sonnet")
    ask.keep(True)
    ask.new_task()
    image = tmp_path / "x.jpg"
    image.write_bytes(b"x")
    with pytest.raises(planner.PlannerError):
        list(ask("hi", str(image)))
    claude(tmp_path, 'print(json.dumps({"type": "stream_event", "event": {"type": "content_block_delta", "delta": '
                     '{"type": "text_delta", "text": "ok"}}}), flush=True)\nprint(json.dumps({"type": "result"}), flush=True)')
    try:
        assert list(ask("hi", str(image))) == ["ok"]
    finally:
        planner.stop_planners()


@pytest.mark.parametrize("raw,word", [
    (EXPIRED, "войти"), ("Not logged in · Please run /login", "войти"), ("You've hit your session limit", "Лимит"),
    ("API Error: 529 Overloaded", "перегружен"), ("Unable to connect to API (ENOTFOUND)", "интернет"), ("", "не ответил")])
def test_claudes_errors_in_plain_words(raw, word):
    assert word in planner.planner_trouble(raw)


def fast(steps, outcome):
    task = planner.Task("открой телеграм", None, FakeSource(), NullActuator(),
                        fixed_plan(steps, types.SimpleNamespace()), world=FakeWorld())
    task.run_step = lambda step: outcome
    return task.run()


def test_a_failed_fast_step_is_not_done():
    step = {"tool": "app", "name": "Telegram"}
    result = fast([step], "failed: Telegram didn't come to the front")
    assert result["outcome"] == "not_done" and "Telegram" in result["say"]
    assert fast([step], "in front")["outcome"] == "done"


def test_the_mouse_is_never_the_arrow_keys():
    arrows = Intent("keys", [key("left"), key("up")], "← ↑")
    for said in ("Переведи мышку влево-вверх.", "сдвинь курсор влево вверх", "move the mouse left and up"):
        assert trusted(arrows, said, True) is None, said
    assert trusted(arrows, "влево и вверх", True) is arrows


def test_the_move_step_moves_without_a_click():
    act = NullActuator()
    task = planner.Task("наведи мышку", None, FakeSource(), act, lambda p, i: "{}", world=FakeWorld())
    assert task.run_step({"tool": "move", "x": 40, "y": 30}) == "pointer moved"
    assert [a[0] for a in act.log] == ["move"]


class App:
    def __init__(self, ws, pid=7): self.ws, self.pid = ws, pid
    def localizedName(self): return "Telegram"
    def processIdentifier(self): return self.pid
    def bundleURL(self): return "telegram.app"
    def unhide(self): pass
    def activateWithOptions_(self, _): self.ws.asked.append("activate")


@pytest.mark.parametrize("works", ["accessibility", "open", None])
def test_an_app_macos_keeps_behind_is_brought_forward_another_way(monkeypatch, works):
    import AppKit

    ws = types.SimpleNamespace(asked=[], front=types.SimpleNamespace(processIdentifier=lambda: 1, localizedName=lambda: "Meridian"))
    app = App(ws)

    def way(name):
        ws.asked.append(name)
        if name == works:
            ws.front = app
    ws.runningApplications = lambda: [app]
    ws.frontmostApplication = lambda: ws.front
    ws.openURL_ = lambda _: way("open")
    monkeypatch.setattr(AppKit, "NSWorkspace", types.SimpleNamespace(sharedWorkspace=lambda: ws))
    monkeypatch.setattr(planner, "ax_front", lambda pid: way("accessibility"))
    monkeypatch.setattr(planner, "wait_front", lambda w, pid, s: w.front.processIdentifier() == pid)
    out = planner.bring_forward("Telegram")
    assert (out == "in front") if works else out.startswith("failed")
