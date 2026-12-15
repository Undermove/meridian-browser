"""What Dexter sees: a source image letterboxed into the model's canvas, with a cursor.

The model was trained on screen captures with the pointer in them. A window or a
tab captured on its own has no pointer, so one is drawn where the agent's
cursor is. Coordinates: "canvas" pixels are the model's 1280x800 frame,
"source" points are the captured thing's own (window, display or tab) points.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Protocol

from PIL import Image, ImageDraw

CANVAS_W, CANVAS_H = 1280, 800
JPEG_QUALITY = 50
BACKDROP = (30, 30, 30)
# A plain arrow pointer, tip at (0, 0), in canvas pixels.
ARROW = [(0, 0), (0, 17), (4, 13), (7, 20), (10, 19), (7, 12), (12, 12)]


class Source(Protocol):
    """Something to look at: returns its current image, sized in its own points."""

    def grab(self) -> Image.Image: ...


@dataclass(frozen=True)
class Fit:
    """How a source of size (w, h) points sits in the canvas."""

    w: float
    h: float
    scale: float
    ox: float
    oy: float

    @classmethod
    def of(cls, w: float, h: float) -> Fit:
        scale = min(CANVAS_W / w, CANVAS_H / h)
        return cls(w, h, scale, (CANVAS_W - w * scale) / 2, (CANVAS_H - h * scale) / 2)

    def to_source(self, cx: float, cy: float) -> tuple[float, float]:
        x = (cx - self.ox) / self.scale
        y = (cy - self.oy) / self.scale
        return min(max(x, 0.0), self.w - 1), min(max(y, 0.0), self.h - 1)

    def to_canvas(self, sx: float, sy: float) -> tuple[float, float]:
        return self.ox + sx * self.scale, self.oy + sy * self.scale


def compose(image: Image.Image, cursor: tuple[float, float] | None) -> tuple[bytes, Fit, Image.Image]:
    """The model's frame for `image`, the pointer drawn at `cursor` (canvas px)."""
    fit = Fit.of(image.width, image.height)
    canvas = Image.new("RGB", (CANVAS_W, CANVAS_H), BACKDROP)
    size = (round(image.width * fit.scale), round(image.height * fit.scale))
    canvas.paste(image.convert("RGB").resize(size, Image.Resampling.BILINEAR), (round(fit.ox), round(fit.oy)))
    if cursor is not None:
        x, y = cursor
        ImageDraw.Draw(canvas).polygon([(x + a, y + b) for a, b in ARROW], fill=(0, 0, 0), outline=(255, 255, 255))
    out = io.BytesIO()
    canvas.save(out, "JPEG", quality=JPEG_QUALITY)
    return out.getvalue(), fit, canvas


class ImageSource:
    """A still image (tests, dry runs)."""

    def __init__(self, image: Image.Image):
        self.image = image

    def grab(self) -> Image.Image:
        return self.image
