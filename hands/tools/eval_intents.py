"""The labelled phrases (tests/intent_cases.py) against the real local LLM: accuracy of the regex
alone vs regex + LLM, and the LLM's latency (warm p50/p95, first load).

    PYTHONPATH=src python tools/eval_intents.py [--model <dir>] [--llm-only] [--repeat N]

Needs mlx-lm and the model dir (default: ~/Library/Application Support/Meridian/hands/models/<MODEL_NAME>).
"""

from __future__ import annotations

import argparse
import resource
import statistics
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))
sys.path.insert(0, str(HERE.parent / "tests"))

from intent_cases import APPS, CASES  # noqa: E402

from meridian_hands import intents_llm  # noqa: E402
from meridian_hands.intents import match, resolve_app  # noqa: E402


def regex_only(text: str, confirm_open: bool):
    """What Space Dive did before the LLM: ui.yes_no while a question is open, else match + resolve_app."""
    if confirm_open:
        try:
            from meridian_hands.ui import yes_no  # noqa: PLC0415

            a = yes_no(text)
        except Exception:  # noqa: BLE001
            a = None
        if a is not None:
            return ("yes",) if a else ("no",)
    i = match(text)
    if i is not None and i.kind == "app" and "name" in i.steps[0]:
        real = resolve_app(i.steps[0]["name"], APPS)
        return ("app", real) if real else None
    return intents_llm.summary(i)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", type=Path, default=None)
    ap.add_argument("--repeat", type=int, default=3, help="timed passes over the set for latency")
    ap.add_argument("-v", "--verbose", action="store_true")
    args = ap.parse_args()

    llm = intents_llm.LocalLLM(args.model)
    intents_llm.LLM = llm
    if not llm.available():
        print(f"model not available in {llm.model_dir}")
        return 1
    rss0 = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    t = time.perf_counter()
    llm.load()
    load_s = time.perf_counter() - t
    rss1 = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    try:
        import mlx.core as mx  # noqa: PLC0415

        active = mx.get_active_memory() / 1e6
        peak = mx.get_peak_memory() / 1e6
    except Exception:  # noqa: BLE001
        active = peak = float("nan")

    shots = {intents_llm.clean(said) for said, _ in intents_llm.SHOTS}
    held = [intents_llm.clean(c[0]) not in shots for c in CASES]  # not among the prompt's examples
    ok_regex = ok_both = ok_llm = 0
    held_regex = held_both = 0
    wrong_none = 0  # planner phrases the fast path took
    times: list[float] = []
    misses = []
    for text, want, confirm in CASES:
        base = regex_only(text, confirm)
        t = time.perf_counter()
        raw = llm.generate(intents_llm.spoken(text), timeout=10)
        times.append((time.perf_counter() - t) * 1000)
        alone = intents_llm.summary(intents_llm.from_raw(raw, intents_llm.spoken(text), APPS))
        if confirm and base is not None:
            both = base
        else:
            i = intents_llm.fast_intent(text, APPS, confirm_open=confirm)
            both = intents_llm.summary(i)
        ok_regex += base == want
        ok_both += both == want
        ok_llm += alone == want
        if intents_llm.clean(text) not in shots:
            held_regex += base == want
            held_both += both == want
        if want is None and both is not None:
            wrong_none += 1
        if both != want or args.verbose:
            misses.append((text, want, base, both, raw))
    for _ in range(max(0, args.repeat - 1)):
        for text, _want, _c in CASES:
            t = time.perf_counter()
            llm.generate(intents_llm.spoken(text), timeout=10)
            times.append((time.perf_counter() - t) * 1000)

    n = len(CASES)
    times.sort()
    p50 = statistics.median(times)
    p95 = times[int(0.95 * (len(times) - 1))]
    print(f"model: {llm.model_dir.name}  prompt prefix {llm.prefix_len} tokens")
    print(f"cases: {n} ({sum(1 for c in CASES if c[1] is None)} planner-bound)")
    print(f"regex alone:   {ok_regex}/{n} = {ok_regex / n:.1%}")
    print(f"LLM alone:     {ok_llm}/{n} = {ok_llm / n:.1%}")
    print(f"regex + LLM:   {ok_both}/{n} = {ok_both / n:.1%}   (planner phrases taken by the fast path: {wrong_none})")
    h = sum(held)
    print(f"held out (not prompt examples): {h} cases: regex {held_regex}/{h} = {held_regex / h:.1%}, "
          f"regex + LLM {held_both}/{h} = {held_both / h:.1%}")
    print(f"latency warm:  p50 {p50:.0f} ms  p95 {p95:.0f} ms  max {times[-1]:.0f} ms  ({len(times)} calls)")
    print(f"first load:    {load_s:.2f} s (incl. prompt prefill and one warm-up call)")
    print(f"memory:        MLX active {active:.0f} MB, MLX peak {peak:.0f} MB, process max RSS +{(rss1 - rss0) / 1e6:.0f} MB "
          f"(total {rss1 / 1e6:.0f} MB)")
    for text, want, base, both, raw in misses:
        print(f"  {'MISS' if both != want else 'ok  '} {text!r}: want {want} regex {base} got {both}  raw {raw!r}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
