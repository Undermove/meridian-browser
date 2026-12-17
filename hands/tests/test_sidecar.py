"""The sidecar's plumbing, no model and no screen: parent watch, status/bar ops, finding claude, the socket."""
import json
import os
import socket
import stat
import subprocess
import tempfile
import threading
from pathlib import Path

import pytest

from meridian_hands import mac, server
from meridian_hands.planner import NEED_CLAUDE, Task, find_claude
from meridian_hands.server import Hands, listen, serve, watch_parent


@pytest.fixture
def hands(monkeypatch):
    monkeypatch.setattr(mac, "permissions", lambda: {"screen": False, "ax": False})
    return Hands(Path("/nonexistent/model"), ask=lambda prompt, image: "{}", name="Нырок")


def call(hands, req):
    out = []
    hands.handle(req, out.append)
    return out


class FakeUI:
    def __init__(self):
        self.shown = 0

    def show_bar(self):
        self.shown += 1

    def visible(self):
        return self.shown > 0

    def running(self):
        return False

    def typing_ready(self):
        return False


def test_parent_watch_leaves_once_the_parent_is_gone():
    checks = iter([True, True, False])
    left, slept = [], []
    watch_parent(4242, alive=lambda pid: next(checks), leave=left.append, sleep=slept.append, every_s=2.0)
    assert left == [0]
    assert slept == [2.0, 2.0]


def test_pid_alive_sees_this_process_and_not_a_dead_one():
    assert server.pid_alive(os.getpid())
    child = subprocess.Popen(["/usr/bin/true"])
    child.wait()
    assert not server.pid_alive(child.pid)


def test_no_parent_pid_starts_no_watch():
    assert server.start_parent_watch(None) is None


def test_status_without_ui(hands):
    [reply] = call(hands, {"op": "status"})
    assert reply["name"] == "Нырок"
    assert reply["ui"] is False
    assert reply["bar_toggles"] == 0
    assert reply["loaded"] is False and reply["busy"] is False


def test_bar_op_without_ui_says_no(hands):
    assert call(hands, {"op": "bar"}) == [{"ok": False}]
    assert call(hands, {"op": "status"})[0]["bar_toggles"] == 0


def test_bar_op_shows_the_bar_and_counts(hands):
    hands.ui = FakeUI()
    assert call(hands, {"op": "bar"}) == [{"ok": True}]
    assert call(hands, {"op": "bar"}) == [{"ok": True}]
    assert hands.ui.shown == 2
    reply = call(hands, {"op": "status"})[0]
    assert reply["ui"] is True
    assert reply["bar_toggles"] == 2


def test_do_without_a_planner_says_what_to_install(hands):
    def ask(prompt, image):
        raise AssertionError("not asked")

    ask.ready = lambda: NEED_CLAUDE
    hands.ask = ask
    [reply] = call(hands, {"op": "do", "goal": "open mail"})
    assert reply["result"]["outcome"] == "unavailable"
    assert reply["result"]["say"] == NEED_CLAUDE
    assert hands.engine is None  # the model never loaded


def test_task_without_a_planner_ends_with_a_friendly_say():
    def ask(prompt, image):
        raise AssertionError("not asked")

    ask.ready = lambda: NEED_CLAUDE
    news = []
    task = Task("open mail", engine=None, source=None, actuator=None, ask=ask, news=news.append)
    result = task.run()
    assert result["outcome"] == "unavailable"
    assert result["say"] == "Нужен Claude Code: установите его в Meridian → Настройки → AI"
    assert news[-1]["kind"] == "end"


def executable(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("#!/bin/sh\n")
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return path


HOME_PLACES = (".local/bin/claude", ".claude/local/claude")


def test_find_claude_with_a_finder_path_looks_in_home(tmp_path):
    finder_path = "/usr/bin:/bin:/usr/sbin:/sbin"
    assert find_claude(home=tmp_path, path=finder_path, places=HOME_PLACES) is None
    old = executable(tmp_path / ".claude/local/claude")
    assert find_claude(home=tmp_path, path=finder_path, places=HOME_PLACES) == str(old)
    new = executable(tmp_path / ".local/bin/claude")
    assert find_claude(home=tmp_path, path=finder_path, places=HOME_PLACES) == str(new)  # the installer's place first


def test_find_claude_prefers_path_and_skips_non_executables(tmp_path):
    (tmp_path / ".local/bin").mkdir(parents=True)
    (tmp_path / ".local/bin/claude").write_text("not executable")
    assert find_claude(home=tmp_path, path="/usr/bin:/bin", places=HOME_PLACES) is None
    on_path = executable(tmp_path / "bin/claude")
    assert find_claude(home=tmp_path, path=str(on_path.parent), places=HOME_PLACES) == str(on_path)


def test_find_claude_absolute_places(tmp_path):
    brew = executable(tmp_path / "opt/homebrew/bin/claude")
    assert find_claude(home=tmp_path / "nohome", path="/usr/bin", places=(str(brew),)) == str(brew)


def test_socket_path_of_103_bytes_works(hands):
    base = tempfile.mkdtemp(prefix="hs ")  # a space, like "Application Support"
    try:
        room = 103 - len(os.fsencode(base)) - 1
        if room < 8:
            pytest.skip("temp dir too long for a 103-byte socket path")
        path = Path(base) / ("s" * room)
        assert len(os.fsencode(path)) == 103
        sock = listen(path)
        threading.Thread(target=serve, args=(hands, path, sock), daemon=True).start()
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as c:
            c.connect(os.fsencode(path))
            c.sendall(b'{"op":"status"}\n')
            reply = json.loads(c.makefile("rb").readline())
        assert reply["name"] == "Нырок"
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
        with pytest.raises(ValueError):
            listen(Path(base) / ("s" * (room + 1)))
    finally:
        for f in Path(base).iterdir():
            f.unlink()
        os.rmdir(base)


def test_display_at_picks_the_display_holding_the_point(monkeypatch):
    from meridian_hands import mac

    layout = [  # an external main display and a Retina one to its left (negative origin)
        {"index": 0, "x": 0, "y": 0, "width": 1920, "height": 1080, "main": True},
        {"index": 1, "x": -1512, "y": 100, "width": 1512, "height": 982, "main": False},
    ]
    monkeypatch.setattr(mac, "displays", lambda: layout)
    assert mac.display_at(100, 100) == 0
    assert mac.display_at(-10, 500) == 1
    assert mac.display_at(5000, 5000) == 0  # nowhere: the main one
