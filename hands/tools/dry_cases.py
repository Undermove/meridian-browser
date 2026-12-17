"""Dry run: Dexter on still images (no input anywhere); checks the first press against a box.

usage: python -I dry_cases.py <model_dir> <cases.json>   (cases: [{image, instruction, target:[x,y,w,h] px}])
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from PIL import Image  # noqa: E402

from meridian_hands.actuators import NullActuator  # noqa: E402
from meridian_hands.engine import Engine  # noqa: E402
from meridian_hands.frames import ImageSource  # noqa: E402
from meridian_hands.model import load_runner  # noqa: E402


def main():
    model_dir, cases_path = Path(sys.argv[1]), sys.argv[2]
    t = time.perf_counter()
    engine = Engine(load_runner(model_dir))
    print("load_s", round(time.perf_counter() - t, 1), flush=True)
    cases = json.load(open(cases_path))
    hits = 0
    for c in cases:
        src = ImageSource(Image.open(c["image"]).convert("RGB"))
        if not engine.warmed:
            print("warm_ms", round(engine.warm(src)), flush=True)
        res, _ = engine.play(c["instruction"], src, NullActuator(), timeout_s=10)
        x, y, w, h = c["target"]
        p = res.press
        hit = p is not None and x <= p[0] <= x + w and y <= p[1] <= y + h
        hits += hit
        print(json.dumps({"hit": hit, "instruction": c["instruction"][:50], **res.summary(), "box": c["target"]}), flush=True)
    print(f"TOTAL {hits}/{len(cases)}")


if __name__ == "__main__":
    main()
