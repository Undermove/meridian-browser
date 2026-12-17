"""Skills: a request that worked is kept (normalised words + the front app → its label-based
steps and how success looked) and replayed at once next time; a failed check sends it back to
the planner. «Забудь это» forgets the last one used."""

from __future__ import annotations

import json
import logging
import re
import threading
from pathlib import Path

log = logging.getLogger(__name__)


def key(goal: str, app: str) -> str:
    words = re.sub(r"[^\w\s]", " ", goal.lower().replace("ё", "е")).split()
    stop = {"пожалуйста", "можешь", "мне", "а", "ну", "давай", "please", "can", "you", "the"}
    return f"{app.lower()}|{' '.join(w for w in words if w not in stop)}"


class Skills:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.lock = threading.Lock()
        self.last = None
        try:
            self.data = json.loads(self.path.read_text())
        except (OSError, ValueError):
            self.data = {}

    def _write(self) -> None:
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, ensure_ascii=False, indent=1))
        tmp.replace(self.path)

    def save(self, goal: str, app: str, steps: list, expect) -> None:
        with self.lock:
            k = key(goal, app)
            self.data[k] = {"steps": steps, "expect": expect, "goal": goal}
            self.last = k
            self._write()
        log.info("skill saved: %s (%d steps)", k, len(steps))

    def find(self, goal: str, app: str):
        with self.lock:
            k = key(goal, app)
            hit = self.data.get(k)
            if hit:
                self.last = k
            return hit

    def forget(self, which: str | None = None) -> bool:
        with self.lock:
            k = which or self.last
            if k and k in self.data:
                del self.data[k]
                self._write()
                log.info("skill forgotten: %s", k)
                return True
            return False

    def forget_all(self) -> None:
        with self.lock:
            self.data = {}
            self._write()
