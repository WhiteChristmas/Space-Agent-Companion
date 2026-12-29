import unittest
from unittest.mock import patch

from bench_transitions import CosyOnly, REPLY, TimedVoice, layouts, measure
from voice_turns import speech_parts


class TransitionsTest(unittest.IsolatedAsyncioTestCase):
    async def test_reader_timestamps_survive_prefetch_and_exclude_warmup(self):
        speaker = CosyOnly(None)
        reader = TimedVoice(iter([1, 1.2, 1.8, 2.1, 2.9, 3.2]).__next__)
        reader.resident = True
        speaker.gpu = reader
        reader.starts.append(-2)
        reader.ends.append(-1)

        async def frames(*args, **kwargs):
            yield b"\x00\x10" * 24
            yield b"\x00\x20" * 24

        async def play(part, send, *, first_in_turn):
            await send(part.first)
            async for frame in part.stream:
                await send(frame)

        with patch("local_voice.LocalVoice._frames", frames):
            rows = await measure(speaker, "naiwa", parts=["一", "二", "三"], play=play,
                                 clock=iter([1, 2, 2, 2.5, 2.9, 4]).__next__)
        self.assertEqual([800, 400], [row["buffer_ms"] for row in rows])
        self.assertEqual([600, 800], [row["next_ms"] for row in rows])
        self.assertEqual([200, -400], [row["margin_ms"] for row in rows])
        self.assertEqual([0, 400], [row["wait_ms"] for row in rows])

    def test_comparison_preserves_all_words_and_punctuation(self):
        choices = layouts()
        self.assertLess(len(choices["short"][0]), len(choices["merged"][0]))
        self.assertEqual(2, len(choices["short"]))
        self.assertEqual(2, len(choices["merged"]))
        self.assertEqual(3, len(choices["split"]))
        for parts in choices.values():
            self.assertEqual(REPLY, "".join(parts))

    async def test_preselected_split_times_first_audio_and_onset(self):
        speaker = CosyOnly(None)
        timing = {}
        texts = []

        async def chunks(engine, text, role):
            texts.append(text)
            yield bytes(48 * 20) + b"\x00\x10" * 24

        async def play(part, send, *, first_in_turn):
            await send(part.first)

        parts = layouts()["merged"]
        with patch.object(speaker.gpu, "chunks", chunks):
            await measure(speaker, "naiwa", parts=parts, timing=timing, play=play,
                          clock=iter([0, .75, 1, 1, 2]).__next__)
        self.assertEqual(texts, parts)
        self.assertEqual(timing, dict(first_ms=750, onset_ms=770))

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
            rows = await measure(speaker, "whale", parts=layouts()["short"], play=play,
                                 clock=iter([1, 2, 2.04, 4]).__next__)
        self.assertEqual([True, False], flags)
        self.assertEqual([("cosy", text, "whale") for text in layouts()["short"]], calls)
        self.assertEqual([dict(wait_ms=40, tail_ms=80, lead_ms=25, pause_ms=145)], rows)

    async def test_missing_reference_never_counts_windows_as_cosy(self):
        speaker = CosyOnly(None)
        speaker.provider = "cosy"
        with patch("speech.cosy_reference", side_effect=FileNotFoundError), \
                patch("speech.windows_speech") as fallback:
            with self.assertRaises(FileNotFoundError):
                await measure(speaker, "whale")
            fallback.assert_not_called()
