"""The macOS traps: session, pictures of screens, banners, typed keys, staying awake."""

import pytest

from meridian_hands import pitfalls
from meridian_hands.pitfalls import NotATarget, judge_target, key_for, session_problem


def test_locked_screen_or_other_user_pauses():
    assert session_problem({"CGSSessionScreenIsLocked": True}) == "экран заблокирован — разблокируйте"
    assert session_problem({"kCGSSessionOnConsoleKey": False}) == "за Маком другой пользователь"
    assert session_problem({"kCGSSessionOnConsoleKey": True}) is None
    assert session_problem({}) is not None


@pytest.mark.parametrize("owner,role", [("QuickTime Player", "AXImage"), ("QuickTime Player", "AXGroup"),
                                        ("zoom.us", "AXImage"), ("Screen Sharing", ""), ("Preview", "AXImage")])
def test_pictures_of_screens_are_not_targets(owner, role):
    with pytest.raises(NotATarget):
        judge_target(owner, role)


def test_real_controls_in_those_apps_are_fine():
    judge_target("QuickTime Player", "AXButton")
    judge_target("Finder", "AXImage")  # a desktop icon is real
    judge_target(None, "")


def test_a_notification_over_the_target():
    with pytest.raises(NotATarget, match="notification"):
        judge_target("NotificationCenter", "AXButton")


def test_typed_characters_go_on_their_real_keys():
    assert key_for("F") == (3, True)
    assert key_for("f") == (3, False)
    assert key_for(" ") == (49, False)
    assert key_for("7") == (26, False)
    assert key_for("Ж") == (0, False)  # not on a US key: unicode only


def test_awake_only_while_a_task_runs():
    with pitfalls.Awake() as awake:
        assert awake.proc is not None and awake.proc.poll() is None
        proc = awake.proc
    proc.wait(3)
    assert proc.poll() is not None


def test_secure_input_is_readable():
    assert pitfalls.secure_input() in (True, False)
