"""On-device text recognition (Apple Vision), for "scroll until X is visible" and checks.

Dexter-1 doesn't reliably say when it's done, so the loop stops it when the text the
planner named shows up on screen.
"""

from __future__ import annotations

import io
import unicodedata

from PIL import Image


def _norm(text: str) -> str:
    return unicodedata.normalize("NFKC", text).casefold().replace("ё", "е")


def recognize(image: Image.Image, fast: bool = True) -> list[str]:
    import Quartz  # noqa: PLC0415
    import Vision  # noqa: PLC0415
    from Foundation import NSData  # noqa: PLC0415

    buf = io.BytesIO()
    image.convert("RGB").save(buf, "PNG")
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
    return [obs.topCandidates_(1)[0].string() for obs in (request.results() or []) if obs.topCandidates_(1)]


def shows(image: Image.Image, needle: str) -> bool:
    want = _norm(needle)
    return any(want in _norm(line) for line in recognize(image))
