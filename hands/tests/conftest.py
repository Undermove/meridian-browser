import pytest


@pytest.fixture(autouse=True)
def _unlocked_session(monkeypatch, request):
    """Tests never depend on the real Mac's session (a locked screen pauses real tasks)."""
    if request.node.get_closest_marker("real_session"):
        return
    from meridian_hands import planner

    monkeypatch.setattr(planner, "session_problem", lambda: None)
