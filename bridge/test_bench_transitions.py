import unittest
from unittest.mock import patch

from bench_transitions import CosyOnly, REPLY, measure
from voice_turns import speech_parts


class TransitionsTest(unittest.IsolatedAsyncioTestCase):
    async def test_distinguishes_prefetch_wait_from_low_level_samples(self):
        speaker = CosyOnly(None)
        speaker.provider = "cosy"
        calls = []
        flags = []

        async def chunks(engine, text, role):
            calls.append((engine, text, role))
            yield bytes(48 * 25)
            yield b"\x00\x80" * 24
            yield bytes(48 * 80)

        async def play(part, send, *, first_in_turn):
            flags.append(first_in_turn)
            await send(part.first)
            async for frame in part.stream:
                await send(frame)

        with patch.object(speaker.gpu, "chunks", chunks), patch("speech.cosy_reference"):
            rows = await measure(speaker, "whale", play=play,
                                 clock=iter([1, 2, 2.04, 4]).__next__)
        self.assertEqual([True, False], flags)
        self.assertEqual([("cosy", text, "whale") for text in speech_parts(REPLY)], calls)
        self.assertEqual([dict(wait_ms=40, tail_ms=80, lead_ms=25, pause_ms=145)], rows)

    async def test_missing_reference_never_counts_windows_as_cosy(self):
        speaker = CosyOnly(None)
        speaker.provider = "cosy"
        with patch("speech.cosy_reference", side_effect=FileNotFoundError), \
                patch("speech.windows_speech") as fallback:
            with self.assertRaises(FileNotFoundError):
                await measure(speaker, "whale")
            fallback.assert_not_called()
