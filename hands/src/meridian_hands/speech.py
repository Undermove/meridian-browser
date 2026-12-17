"""Short spoken replies on this Mac (NSSpeechSynthesizer: Russian «Milena», English «Samantha»).
While it speaks, the voice session doesn't listen (its own voice isn't a command).
Off by default (text pills only); MERIDIAN_HANDS_SPEAK=1 or the setting turns it on."""

from __future__ import annotations

import logging
import os
import re

log = logging.getLogger(__name__)


class Speaker:
    def __init__(self) -> None:
        self.synth = None
        self.muted = os.environ.get("MERIDIAN_HANDS_SPEAK", "0") != "1"

    def _voice(self, text: str) -> str | None:
        from AppKit import NSSpeechSynthesizer  # noqa: PLC0415

        cyr = bool(re.search(r"[а-яё]", text.lower()))
        want = "ru" if cyr else "en"
        for v in NSSpeechSynthesizer.availableVoices():
            attrs = NSSpeechSynthesizer.attributesForVoice_(v) or {}
            if str(attrs.get("VoiceLocaleIdentifier", "")).startswith(want):
                return v
        return None

    def say(self, text: str) -> None:
        """Main thread. Only short replies; long ones stay as text."""
        if self.muted or not text or len(text) > 160:
            return
        from AppKit import NSSpeechSynthesizer  # noqa: PLC0415

        if self.synth is None:
            self.synth = NSSpeechSynthesizer.alloc().initWithVoice_(None)
        voice = self._voice(text)
        if voice:
            self.synth.setVoice_(voice)
        self.synth.setRate_(210)
        self.synth.startSpeakingString_(text)
        log.info("spoke: %r", text)

    def speaking(self) -> bool:
        return bool(self.synth is not None and self.synth.isSpeaking())

    def stop(self) -> None:
        if self.synth is not None:
            self.synth.stopSpeaking()
