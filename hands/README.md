# Space Dive sidecar (`meridian_hands`)

Meridian's computer use: a planner (the person's agent) plans, Dexter-1 0.8B by
[Steelman Labs](https://github.com/Steelman-Labs/dexter) (Apache-2.0) moves the
pointer, locally on Apple silicon (MLX). Not part of the browser installer: the
runtime and the model are an optional download into
`~/Library/Application Support/Meridian/hands/`.
Dictation runs NVIDIA's [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3)
(CC-BY-4.0), in the MLX 8-bit conversion by
[Animas Labs](https://huggingface.co/animaslabs/parakeet-tdt-0.6b-v3-mlx-8bit), also on-device.
Spoken commands the regex fast path (`intents.py`) doesn't catch go through Alibaba Cloud's
[Qwen2.5-0.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct) (Apache-2.0), in the MLX 4-bit
conversion by [mlx-community](https://huggingface.co/mlx-community/Qwen2.5-0.5B-Instruct-4bit)
(`intents_llm.py`, on-device; `tools/eval_intents.py` measures it on `tests/intent_cases.py`).

- `engine.py`: one pointer instruction, lockstep playback (the clock stops while the model thinks).
- `planner.py`: the loop; the planner checks every round and stops scrolls by on-screen text (`ocr.py`).
- `frames.py`, `mac.py`: what the model sees (a window or a display via ScreenCaptureKit, a drawn pointer).
- `actuators.py`: the real pointer (foreground) or events to one app's window (background).
- `server.py`: the local socket Meridian and its MCP tools talk to.
- `model.py`: a leaner loader (3.6 GB footprint after load instead of 4.3, flat while acting).

Install: Meridian runs `/bin/bash prepare.sh <home> <Meridian.app/Contents/Resources/hands>`:
pinned uv and CPython, `uv sync --frozen` of `uv.lock` into `<home>/venv`, and the model files in
`model_files.tsv` (`<model dir>\t<path>\t<size>\t<sha256>`, each model at a pinned Hugging Face revision, sha256-checked), with progress in `<home>/prepare.json`.
The script's header holds the whole contract. Then:
`<home>/venv/bin/python -I -m meridian_hands.ui --model … --socket … [--name …] [--parent-pid <Meridian>]`.

Tests: `pytest hands/tests` (no model, no screen). `tools/e2e_tab.py` runs the whole loop
in a headless Chromium tab; `tools/dry_cases.py` checks presses on still images.
