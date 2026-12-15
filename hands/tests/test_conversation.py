"""One conversation per voice session; AX labels from instructions."""

from meridian_hands import planner
from meridian_hands.ax import label_in


class FakeSession:
    made = 0

    instances: list = []

    def __init__(self, model):
        FakeSession.made += 1
        FakeSession.instances.append(self)
        self.closed = False
        self.prompts = []

    def start(self):
        pass

    def alive(self):
        return not self.closed

    def close(self):
        self.closed = True

    def turn(self, prompt, image):
        self.prompts.append(prompt)
        yield '{"steps":[],"say":"ok","done":true}'


def test_a_voice_session_keeps_one_conversation(monkeypatch):
    monkeypatch.setattr(planner, "ClaudeSession", FakeSession)
    FakeSession.made = 0
    ask = planner.claude_session("sonnet")
    ask.keep(True)
    for _ in range(3):
        ask.new_task()
        list(ask(planner.SYSTEM + "\nThe person's task: x", "/dev/null"))
    assert FakeSession.made <= 2  # one current (+ possibly one warm), not one per phrase
    ask.keep(False)
    ask.new_task()
    list(ask(planner.SYSTEM + "\nThe person's task: y", "/dev/null"))
    assert FakeSession.made >= 2


def test_the_rules_are_sent_once_per_conversation(monkeypatch):
    monkeypatch.setattr(planner, "ClaudeSession", FakeSession)
    FakeSession.instances = []
    ask = planner.claude_session("sonnet")
    ask.keep(True)
    ask.new_task()
    list(ask(planner.SYSTEM + "\nA", "/dev/null"))
    list(ask(planner.SYSTEM + "\nB", "/dev/null"))
    talked = [s for s in FakeSession.instances if s.prompts]
    assert len(talked) == 1
    first, second = talked[0].prompts
    assert first.startswith(planner.SYSTEM) and not second.startswith(planner.SYSTEM) and second.endswith("B")


def test_labels_in_pointer_instructions():
    assert label_in('Click the "C# Short Posts Chat" chat in the list') == "C# Short Posts Chat"
    assert label_in("Нажми «Отправить»") == "Отправить"
    assert label_in("Click the blue folder") is None


def test_accessibility_is_only_used_on_the_real_screen():
    from meridian_hands.actuators import NullActuator
    from meridian_hands.planner import Task

    task = Task.__new__(Task)
    task.actuator = NullActuator()
    assert task.ax_click('Click "Send"') is None  # a stand-in actuator: never the real Mac's AX


def test_a_long_session_rotates_and_carries_text_only(monkeypatch):
    monkeypatch.setattr(planner, "ClaudeSession", FakeSession)
    FakeSession.instances = []
    ask = planner.claude_session("sonnet")
    ask.keep(True)
    for i in range(planner.ROTATE_AFTER + 2):
        list(ask(planner.SYSTEM + f"\nThe person's task: phrase {i}", "/dev/null"))
    talked = [s for s in FakeSession.instances if s.prompts]
    assert len(talked) == 2  # one rotation
    assert len(talked[0].prompts) == planner.ROTATE_AFTER
    carried = talked[1].prompts[0]
    assert "Earlier in this voice session (text only)" in carried and "phrase 0" in carried
