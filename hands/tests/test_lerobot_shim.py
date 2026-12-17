import importlib.util
import sys

import pytest


def test_importing_the_package_registers_groot_without_running_its_init():
    if importlib.util.find_spec("lerobot") is None:
        pytest.skip("lerobot isn't installed here")
    import meridian_hands  # noqa: F401

    groot = sys.modules["lerobot.policies.groot"]
    assert groot.__path__[0].endswith("lerobot/policies/groot")
    assert not hasattr(groot, "GrootPolicy")  # modeling_groot (needs transformers < 5.10) isn't loaded
