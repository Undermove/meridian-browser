"""Parakeet's MLX calls stay on one thread whatever thread asks (no "There is no Stream" error)."""

import threading

from meridian_hands.voice import Transcriber


def test_every_call_runs_on_the_voice_thread(tmp_path):
    t = Transcriber(tmp_path)
    seen = []
    t._load_here = lambda: seen.append(threading.current_thread().name) or "model"
    results = []

    def ask():
        results.append(t._call(lambda: (seen.append(threading.current_thread().name), 42)[1]))

    threads = [threading.Thread(target=ask) for _ in range(4)] + [threading.Thread(target=t.load)]
    for th in threads:
        th.start()
    for th in threads:
        th.join()
    assert results == [42, 42, 42, 42]
    assert set(seen) == {"voice-mlx"}


def test_errors_reach_the_caller(tmp_path):
    t = Transcriber(tmp_path)

    def boom():
        raise RuntimeError("no stream")

    try:
        t._call(boom)
    except RuntimeError as error:
        assert "no stream" in str(error)
    else:
        raise AssertionError("expected the error")
