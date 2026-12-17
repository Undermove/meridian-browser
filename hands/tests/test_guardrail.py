"""System permission prompts: Space Dive never accepts them; it refuses only when asked."""

import pytest

from meridian_hands import safety
from meridian_hands.safety import PermissionDialog, decide_keys, decide_press, goal_asks_to_deny


@pytest.mark.parametrize("label", ["Allow", "OK", "Open System Settings", "Always Allow", "Разрешить", "Открыть Системные настройки"])
def test_never_accepts_a_permission_prompt(label):
    with pytest.raises(PermissionDialog):
        decide_press("UserNotificationCenter", label, deny_asked=True)
    with pytest.raises(PermissionDialog):
        decide_press("SecurityAgent", label, deny_asked=False)


@pytest.mark.parametrize("label", ["Don't Allow", "Don’t Allow", "Cancel", "Deny", "Запретить", "Отмена"])
def test_refuses_only_when_the_person_asked(label):
    decide_press("UserNotificationCenter", label, deny_asked=True)
    with pytest.raises(PermissionDialog):
        decide_press("UserNotificationCenter", label, deny_asked=False)


def test_other_windows_are_not_affected():
    decide_press(None, "Allow", deny_asked=False)
    decide_press("Finder", "OK", deny_asked=False)


def test_no_keys_or_typing_while_a_prompt_is_up():
    with pytest.raises(PermissionDialog):
        decide_keys(True, ["return"], deny_asked=True)
    with pytest.raises(PermissionDialog):
        decide_keys(True, None, deny_asked=True)  # typing (a password)
    decide_keys(True, ["escape"], deny_asked=True)
    with pytest.raises(PermissionDialog):
        decide_keys(True, ["escape"], deny_asked=False)
    decide_keys(False, ["return"], deny_asked=False)


def test_the_goal_decides_whether_refusing_was_asked():
    assert goal_asks_to_deny("Нажми «Don't Allow» в системном окне")
    assert goal_asks_to_deny("Нажми Запретить")
    assert not goal_asks_to_deny("Открой папку на рабочем столе")
    assert not goal_asks_to_deny("Закрой окно QuickTime")


def test_the_hand_over_text():
    assert str(PermissionDialog()) == safety.HAND_OVER == "Это системное разрешение — решите сами"
