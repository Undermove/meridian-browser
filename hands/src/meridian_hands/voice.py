"""Dictation, on this Mac: the microphone (sounddevice) and Parakeet TDT 0.6B v3 (NVIDIA,
CC-BY-4.0; MLX weights, 8-bit) through parakeet-mlx. Russian and English, no Speech
Recognition permission (only the Microphone, asked by macOS on first use, for the process
Meridian runs the sidecar under: "Meridian Space Dive").

The bar: click the mic (or ⌘D), speak, click again; the words fill the field and the task runs.
"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path

log = logging.getLogger(__name__)

RATE = 16000
MAX_SECONDS = 30.0
MIN_SECONDS = 0.4


class Recorder:
    """Microphone frames into memory; `level` (0..1) for the waveform, updated as it listens."""

    def __init__(self) -> None:
        self.chunks: list = []
        self.level = 0.0
        self.stream = None
        self.started = 0.0
        self.lock = threading.Lock()

    def device_name(self) -> str:
        try:
            import sounddevice as sd  # noqa: PLC0415

            return str(sd.query_devices(kind="input")["name"])
        except Exception:  # noqa: BLE001
            return "?"

    @property
    def recording(self) -> bool:
        return self.stream is not None

    def start(self) -> None:
        import numpy as np  # noqa: PLC0415
        import sounddevice as sd  # noqa: PLC0415

        self.chunks = []
        self.level = 0.0

        def callback(indata, _frames, _time, _status):
            mono = np.array(indata[:, 0], dtype=np.float32)
            with self.lock:
                self.chunks.append(mono)
            rms = float(np.sqrt(np.mean(mono * mono))) if mono.size else 0.0
            self.level = min(1.0, rms * 12)

        self.stream = sd.InputStream(samplerate=RATE, channels=1, dtype="float32", blocksize=800, callback=callback)
        self.stream.start()
        self.started = time.monotonic()
        log.info("voice: listening")

    def stop(self):
        """The audio so far (float32 mono, 16 kHz), or None when there's too little."""
        import numpy as np  # noqa: PLC0415

        if self.stream is None:
            return None
        try:
            self.stream.stop()
            self.stream.close()
        finally:
            self.stream = None
        with self.lock:
            audio = np.concatenate(self.chunks) if self.chunks else np.zeros(0, dtype=np.float32)
        self.level = 0.0
        seconds = audio.size / RATE
        log.info("voice: stopped, %.1f s of audio", seconds)
        if seconds < MIN_SECONDS:
            return None
        return audio[: int(MAX_SECONDS * RATE)]


class Transcriber:
    """Parakeet on ONE thread of its own: MLX streams belong to the thread that made them ("There
    is no Stream(cpu, …) in current thread" otherwise), so loading and every transcription happen
    there, fed through a queue. Loaded on first use and kept (≈1 GB in memory)."""

    def __init__(self, model_dir: Path) -> None:
        import queue  # noqa: PLC0415

        self.model_dir = Path(model_dir)
        self.model = None
        self.jobs: queue.Queue = queue.Queue()
        self.worker: threading.Thread | None = None
        self.lock = threading.Lock()

    def available(self) -> bool:
        return (self.model_dir / "model.safetensors").exists() and (self.model_dir / "config.json").exists()

    def _ensure_worker(self) -> None:
        with self.lock:
            if self.worker is None or not self.worker.is_alive():
                self.worker = threading.Thread(target=self._run, daemon=True, name="voice-mlx")
                self.worker.start()

    def _run(self) -> None:
        while True:
            fn, box, done = self.jobs.get()
            try:
                box["value"] = fn()
            except BaseException as error:  # noqa: BLE001 - handed to the caller
                box["error"] = error
            finally:
                done.set()

    def _call(self, fn, timeout: float = 60.0):
        self._ensure_worker()
        if threading.current_thread() is self.worker:
            return fn()
        box: dict = {}
        done = threading.Event()
        self.jobs.put((fn, box, done))
        if not done.wait(timeout):
            raise TimeoutError("voice model didn't answer")
        if "error" in box:
            raise box["error"]
        return box.get("value")

    def _load_here(self):
        if self.model is None:
            import json  # noqa: PLC0415

            import mlx.nn as nn  # noqa: PLC0415
            from parakeet_mlx.utils import from_config  # noqa: PLC0415

            t = time.perf_counter()
            config = json.loads((self.model_dir / "config.json").read_text())
            model = from_config(config)
            q = config.get("quantization")
            if q:  # the 8-bit weights: the layers become quantized before they load
                nn.quantize(model, bits=q["bits"], group_size=q["group_size"])
            model.load_weights(str(self.model_dir / "model.safetensors"))
            self.model = model
            log.info("voice: model loaded in %.1f s", time.perf_counter() - t)
        return self.model

    def load(self):
        return self._call(self._load_here)

    def text(self, audio) -> str:
        def work():
            import mlx.core as mx  # noqa: PLC0415
            from parakeet_mlx.audio import get_logmel  # noqa: PLC0415

            model = self._load_here()
            t = time.perf_counter()
            mel = get_logmel(mx.array(audio), model.preprocessor_config)
            result = model.generate(mel)
            out = (result[0] if isinstance(result, list) else result).text.strip()
            log.info("voice: %.1f s of audio -> %r in %.2f s", audio.size / RATE, out, time.perf_counter() - t)
            return out

        return self._call(work)
