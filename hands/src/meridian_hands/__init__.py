"""Space Dive sidecar."""


def _skip_lerobot_groot() -> None:
    """lerobot 0.5.1 (pinned by dexter-server) imports its GR00T policy eagerly from
    lerobot.policies, and that module doesn't load on transformers >= 5.10, which we need for its
    security fixes. Dexter never uses GR00T: register the package without running its __init__, so
    only the light configuration_groot that lerobot.policies asks for gets imported."""
    import importlib.util  # noqa: PLC0415
    import sys  # noqa: PLC0415
    import types  # noqa: PLC0415

    name = "lerobot.policies.groot"
    if name in sys.modules:
        return
    try:
        spec = importlib.util.find_spec("lerobot")  # a top-level lookup: nothing gets imported
    except (ImportError, ValueError):
        return
    if spec is None or not spec.submodule_search_locations:
        return
    mod = types.ModuleType(name)
    mod.__path__ = [f"{spec.submodule_search_locations[0]}/policies/groot"]
    mod.__package__ = name
    sys.modules[name] = mod


_skip_lerobot_groot()
