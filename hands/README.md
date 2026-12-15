# Space Dive sidecar (`meridian_hands`)

Meridian's computer use: a planner (the person's agent) plans, Dexter-1 0.8B by
[Steelman Labs](https://github.com/Steelman-Labs/dexter) (Apache-2.0) moves the
pointer, locally on Apple silicon (MLX). Not part of the browser installer: the
runtime and the model are an optional download into
`~/Library/Application Support/Meridian/hands/`.

- `engine.py`: one pointer instruction, lockstep playback (the clock stops while the model thinks).
- `planner.py`: the loop; the planner checks every round and stops scrolls by on-screen text (`ocr.py`).
- `frames.py`, `mac.py`: what the model sees (a window or a display via ScreenCaptureKit, a drawn pointer).
- `actuators.py`: the real pointer (foreground) or events to one app's window (background).
- `server.py`: the local socket Meridian and its MCP tools talk to.
- `model.py`: a leaner loader (3.6 GB footprint after load instead of 4.3, flat while acting).

Tests: `pytest hands/tests` (no model, no screen). `tools/e2e_tab.py` runs the whole loop
in a headless Chromium tab; `tools/dry_cases.py` checks presses on still images.
