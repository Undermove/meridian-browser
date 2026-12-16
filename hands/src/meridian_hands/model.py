"""Loads Dexter-1 for Apple silicon (MLX), leaner than the stock server.

The stock loader reads the whole 4.4 GB fp32 checkpoint twice: once into MLX for
the backbone and once into torch for the small heads. Here the heads come from
only their own tensors (safe_open), and MLX's buffer cache is dropped after the
backbone is converted to bf16, so the fp32 copy doesn't stay resident.
"""

from __future__ import annotations

import contextlib
import gc
import json
import os
import logging
from pathlib import Path

import mlx.core as mx
import torch
from safetensors import safe_open

from dexter_server import mlx_runner
from dexter_server.config import CAPTURE_SIZES, HEAD_MODULES, HEAD_PREFIX
from dexter_server import runner as dexter_runner
from dexter_server.runner import require_model_dir

log = logging.getLogger(__name__)

CACHE_LIMIT_BYTES = 256 << 20
# Smaller inputs (16 still cases: 14/16 vs 12/16, 307 vs 888 ms per inference, 0.48 vs 1.68 s per click):
# a 640x360-equivalent frame (stock 960x540) and the 224 px fovea at its native size (stock upscaled to 672).
FRAME_PIXELS = int(os.environ.get("MERIDIAN_HANDS_DEXTER_FRAME_PIXELS", "230400"))
FOVEA_RENDER_PX = int(os.environ.get("MERIDIAN_HANDS_DEXTER_FOVEA_PX", "224"))  # a multiple of 32


def sized_config(config: dict) -> dict:
    return {**config, "max_image_pixels": FRAME_PIXELS, "fovea_render_px": FOVEA_RENDER_PX}


def checkpoint_with_sizes(stock):
    """The stock scratch checkpoint, with our input sizes in its config (image pipeline, layout and
    runner all read them from there)."""

    @contextlib.contextmanager
    def patched(model_dir):
        with stock(model_dir) as scratch:
            path = Path(scratch) / dexter_runner.PRETRAINED_DIR / dexter_runner.CONFIG_FILE
            path.write_text(json.dumps(sized_config(json.loads(path.read_text()))))
            yield scratch

    return patched


def load_heads_lean(config, hidden: int, weights_file: Path):
    """Same as dexter_server.mlx_runner.load_heads, but reads only the head tensors."""
    state = {}
    with safe_open(str(weights_file), framework="pt") as f:
        for key in f.keys():
            name = key.removeprefix(HEAD_PREFIX)
            if name.startswith(HEAD_MODULES):
                state[name] = f.get_tensor(key)
    heads = mlx_runner.HeadsOnly(config, hidden)
    heads.load_state_dict(state, strict=True)
    heads.float().eval()
    heads.pointer_head.use_fp32()
    return heads


def load_backbone_lean(model, weights_file: Path, dtype) -> None:
    """dexter_mlx.backbone.load_backbone_weights, one tensor at a time: each fp32 tensor is read,
    converted and evaluated before the next, so the 4.4 GB fp32 file is never resident."""
    import numpy as np  # noqa: PLC0415
    from dexter_mlx.backbone import convert_tensor, map_checkpoint_key  # noqa: PLC0415
    from mlx.utils import tree_flatten, tree_unflatten  # noqa: PLC0415

    loaded = {}
    with safe_open(str(weights_file), framework="numpy") as f:
        for key in f.keys():
            name = map_checkpoint_key(key)
            if name is None:
                continue
            value = convert_tensor(name, mx.array(np.ascontiguousarray(f.get_tensor(key))), dtype)
            mx.eval(value)
            loaded[name] = value
    expected = {name: value.shape for name, value in tree_flatten(model.parameters())}
    expected["embed_tokens.weight"] = loaded["embed_tokens.weight"].shape
    missing, unknown = expected.keys() - loaded.keys(), loaded.keys() - expected.keys()
    if missing or unknown:
        raise ValueError(f"MLX backbone weights: missing {sorted(missing)}, unknown {sorted(unknown)}")
    wrong = {n: (loaded[n].shape, tuple(s)) for n, s in expected.items() if loaded[n].shape != tuple(s)}
    if wrong:
        raise ValueError(f"MLX backbone weights of the wrong shape: {wrong}")
    model.update(tree_unflatten(list(loaded.items())))
    mx.eval(model.parameters())


def keep_torch_on_cpu() -> None:
    """lerobot picks MPS when a config names no device; the heads and preprocessing are small
    and run on the CPU in the MLX path, and MPS buffers only add to the footprint."""
    import lerobot.configs.policies as policies  # noqa: PLC0415

    policies.auto_select_torch_device = lambda: torch.device("cpu")


def load_runner(model_dir: Path, *, torch_threads: int = 2):
    """An MlxRunner for the checkpoint in model_dir (pretrained_model/ + processor/)."""
    require_model_dir(model_dir)
    keep_torch_on_cpu()
    torch.set_num_threads(torch_threads)
    mx.set_cache_limit(CACHE_LIMIT_BYTES)
    stock = mlx_runner.load_heads, mlx_runner.load_backbone_weights, mlx_runner.loadable_checkpoint
    mlx_runner.load_heads, mlx_runner.load_backbone_weights = load_heads_lean, load_backbone_lean
    mlx_runner.loadable_checkpoint = checkpoint_with_sizes(stock[2])
    try:
        runner = mlx_runner.MlxRunner.load(model_dir, mx.bfloat16, CAPTURE_SIZES)
    finally:
        mlx_runner.load_heads, mlx_runner.load_backbone_weights, mlx_runner.loadable_checkpoint = stock
    bits = int(os.environ.get("MERIDIAN_HANDS_DEXTER_BITS", "8"))
    if bits in (4, 8):
        import mlx.nn as nn  # noqa: PLC0415

        # The linear/embedding layers whose inputs divide into groups of 64; small ones and the heads stay as they are.
        nn.quantize(runner.backbone, group_size=64, bits=bits,
                    class_predicate=lambda path, m: not path.startswith("visual") and isinstance(m, nn.Linear)
                    and m.weight.shape[-1] % 64 == 0 and m.weight.shape[-1] >= 256)  # the language model only
        mx.eval(runner.backbone.parameters())
        log.info("Dexter-1 backbone quantized to %d-bit", bits)
    gc.collect()
    mx.clear_cache()
    log.info("Dexter-1 loaded: MLX active %.0f MB; frame %d px, fovea %d px (max_image_pixels=%s)",
             mx.get_active_memory() / 2**20, FRAME_PIXELS, FOVEA_RENDER_PX, getattr(runner, "max_image_pixels", "?"))
    return runner
