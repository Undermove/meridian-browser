"""On-device text recognition (Apple Vision), for "scroll until X is visible" and checks.

Dexter-1 doesn't reliably say when it's done, so the loop stops it when the text the
planner named shows up on screen.
"""

from __future__ import annotations

import io
import logging
import re
import threading
import unicodedata

from PIL import Image, ImageDraw

log = logging.getLogger(__name__)


def _norm(text: str) -> str:
    return unicodedata.normalize("NFKC", text).casefold().replace("ё", "е")


def _lines(image: Image.Image, fast: bool):
    """Vision's reading of the image, line by line (VNRecognizedText)."""
    import Quartz  # noqa: PLC0415
    import Vision  # noqa: PLC0415
    from Foundation import NSData  # noqa: PLC0415

    buf = io.BytesIO()
    image.convert("RGB").save(buf, "PNG", compress_level=1)
    data = NSData.dataWithBytes_length_(buf.getvalue(), len(buf.getvalue()))
    src = Quartz.CGImageSourceCreateWithData(data, None)
    cg = Quartz.CGImageSourceCreateImageAtIndex(src, 0, None)
    request = Vision.VNRecognizeTextRequest.alloc().init()
    request.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelFast if fast
                                 else Vision.VNRequestTextRecognitionLevelAccurate)
    request.setUsesLanguageCorrection_(False)
    request.setRecognitionLanguages_(["en-US", "ru-RU"])
    handler = Vision.VNImageRequestHandler.alloc().initWithCGImage_options_(cg, None)
    ok, _err = handler.performRequests_error_([request], None)
    if not ok:
        return []
    return [obs.topCandidates_(1)[0] for obs in (request.results() or []) if obs.topCandidates_(1)]


def recognize(image: Image.Image, fast: bool = True) -> list[str]:
    return [line.string() for line in _lines(image, fast)]


# «Click the "Save" button», «Double-click "Notes"»: the quoted words are the target itself. A field, a box
# or an icon only has its label beside it, and a drag or a hover is not a click: those stay with Dexter.
CLICK_ON_TEXT = re.compile(
    r"""^(?P<how>double[- ]?|right[- ]?)?click (?:on )?(?:the )?["«“](?P<label>[^"»”]{2,60})["»”]"""
    r"""(?! ?(?:text |input |search )?(?:field|box|checkbox|toggle|switch|slider|icon|input|area)\b)(?P<kind> \w+)?""", re.I)


def spots(line: str, label: str, inside: bool) -> list[tuple[int, int]]:
    """Where the label stands in a line, as whole words. Unless `inside`, it has to be most of the line:
    «Save» in «Save your work before you leave» is not the button."""
    low, want = _norm(line), _norm(label).strip()
    if len(low) != len(line) or not want or (not inside and len(want) < 0.5 * len(low.strip())):
        return []
    return [m.span() for m in re.finditer(rf"(?<!\w){re.escape(want)}(?!\w)", low)]


def find_label(image: Image.Image, label: str, inside: bool = False) -> tuple[float, float] | None:
    """The centre of the label on the image when it's there exactly once; None on any doubt, such as
    the same words in a sentence elsewhere."""
    from Foundation import NSMakeRange  # noqa: PLC0415

    lines = [(line, str(line.string())) for line in _lines(image, fast=False)]
    said = [(line, text, span) for line, text in lines for span in spots(text, label, True)]
    if len(said) != 1:
        return None
    line, text, (a, b) = said[0]
    if not spots(text, label, inside):
        return None
    rect, _err = line.boundingBoxForRange_error_(NSMakeRange(a, b - a), None)
    if rect is None:
        return None
    box = rect.boundingBox()
    return ((box.origin.x + box.size.width / 2) * image.width, (1 - box.origin.y - box.size.height / 2) * image.height)


_ready = threading.Event()
_warming = threading.Lock()


def ready() -> bool:
    """Whether the accurate reading answers at once. macOS prepares it on the very first use (26 s seen),
    so that happens in the background and never inside a task."""
    if not _ready.is_set() and _warming.acquire(blocking=False):
        def warm():
            try:
                blank = Image.new("RGB", (320, 200), "white")
                ImageDraw.Draw(blank).text((40, 80), "Ready", fill="black")
                _lines(blank, fast=False)
                _ready.set()
            except Exception:  # noqa: BLE001  Vision is missing or broken: Dexter does all the clicks
                log.exception("text recognition is not available")

        threading.Thread(target=warm, daemon=True, name="ocr-warm").start()
    return _ready.is_set()


def shows(image: Image.Image, needle: str) -> bool:
    want = _norm(needle)
    return any(want in _norm(line) for line in recognize(image))
