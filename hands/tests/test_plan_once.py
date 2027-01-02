"""Plan once (A/B): one planner call, steps run without it, checks by screen text, replans on a miss."""
from meridian_hands import planner
from meridian_hands.actuators import NullActuator
from test_world import FakeSource, FakeWorld, script_ask


def _task(replies, world=None):
    ask, calls = script_ask(replies)
    task = planner.Task("Открой чат C# Short Posts Chat и напиши привет", None, FakeSource(), NullActuator(), ask,
                        world=world or FakeWorld())
    task.plan_once = True
    return task, calls


PLAN = {"steps": [{"tool": "ax", "id": "e2", "do": "click", "check": {"appears": "C# Short Posts Chat"}},
                  {"tool": "ax", "id": "e1", "do": "set", "value": "привет"}],
        "say": "Готово", "done": True}


def test_the_whole_plan_runs_on_one_call():
    task, calls = _task([PLAN])
    result = task.run()
    assert result["outcome"] == "done" and len(calls) == 1
    assert "PLAN ONCE" in calls[0]


def test_a_failed_check_brings_the_planner_back_with_the_log():
    plan = {**PLAN, "steps": [{**PLAN["steps"][0], "check": {"appears": "Nowhere to be seen"}}, PLAN["steps"][1]]}
    task, calls = _task([plan, {"steps": [], "say": "Не вышло", "done": False, "failed": True}])
    result = task.run()
    assert len(calls) == 2 and "CHECK FAILED" in calls[1]
    assert result["outcome"] == "not_done"


def test_a_new_instruction_merges_into_the_plan():
    task, calls = _task([PLAN, {"steps": [], "say": "ok", "done": True}])
    task.replan_now = True  # the person spoke mid-plan
    task.run()
    assert len(calls) == 2


def test_the_loop_mode_is_unchanged():
    task, calls = _task([PLAN, {"steps": [], "say": "ok", "done": True}])
    task.plan_once = False
    task.run()
    assert "PLAN ONCE" not in calls[0]


def test_final_verify_runs_off_the_main_session():
    seen = []

    def verify(prompt, image):
        seen.append(prompt)
        yield '{"steps":[],"say":"ok","done":true}'

    task, calls = _task([PLAN])
    task.verify_ask = verify
    assert task.run()["outcome"] == "done"
    import time
    for _ in range(200):  # the check looks once the screen has settled
        if seen:
            break
        time.sleep(0.02)
    assert len(calls) == 1 and seen and "VERIFY ONLY" in seen[0]


def test_inline_verify_replans_a_false_done():
    task, calls = _task([PLAN, {"steps": [], "say": "жирного нет", "done": False},
                         {**PLAN, "steps": [PLAN["steps"][1]]}, {"steps": [], "say": "ok", "done": True}])
    task.verify_async = False
    result = task.run()
    assert result["outcome"] == "done"
    assert "VERIFY ONLY" in calls[1] and "NOT done yet" in calls[2] and task.verifies == 2
