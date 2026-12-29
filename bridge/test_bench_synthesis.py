import unittest
from types import SimpleNamespace

from bench_synthesis import measure, summarize


class OfflineSynthesisTests(unittest.IsolatedAsyncioTestCase):
    async def test_verification_uses_complete_audio_and_ignores_punctuation(self):
        async def neural(text, *, character):
            for _ in range(2):
                yield b"\x00\x10" * 1200

        def recognize(samples):
            self.assertEqual(len(samples), 1600)
            return "测试！"

        rows = [await measure(SimpleNamespace(neural=neural), "naiwa", text,
                              recognizer=SimpleNamespace(recognize=recognize))
                for text in ("测 试。", "别的")]
        self.assertEqual([True, False], [row["exact_match"] for row in rows])
        summary = summarize(rows)["cosy"]
        self.assertEqual((2, 1), (summary["checked"], summary["matches"]))

    async def test_timing_keeps_full_stream_and_separates_fallback(self):
        speaker = SimpleNamespace()

        async def neural(text, *, character):
            if character == "dragon":
                speaker.on_fallback("cosy")
            yield bytes(48 * 50)
            yield b"\x00\x80" * 1200

        speaker.neural = neural
        rows = []
        for role, first in (("naiwa", 2), ("whale", 3), ("dragon", 1)):
            rows.append(await measure(speaker, role, "测试", clock=iter([0, first, first, 5]).__next__))
        self.assertEqual(100, rows[0]["audio_ms"])
        self.assertEqual(5000, rows[0]["done_ms"])
        summary = summarize(rows)
        self.assertEqual("local_synthesis", summary["source"])
        self.assertEqual(2, summary["cosy"]["count"])
        self.assertEqual(2500, summary["cosy"]["median_ms"])
        self.assertEqual(2950, summary["cosy"]["p95_ms"])
        self.assertEqual({"median": 50, "p95": 50}, summary["cosy"]["lead_ms"])
        self.assertEqual(0, summary["cosy"]["tail_ms"]["p95"])
        self.assertEqual(1000, summary["windows_fallback"]["median_ms"])

    async def test_gap_estimate_carries_buffer_and_restarts_after_each_stall(self):
        async def neural(text, *, character):
            yield b""
            for _ in range(int(text)):
                yield b"\x00\x10" * 2400

        async def sample(*times):
            return await measure(SimpleNamespace(neural=neural), "naiwa", str(len(times)),
                                 clock=iter([0, *times, 9]).__next__)

        stalled = await sample(1, 1.01, 1.25, 1.38)
        self.assertEqual((4, 80, 50), tuple(stalled[k] for k in ("blocks", "gap_ms", "max_gap_ms")))
        smooth = await sample(1, 1.01, 1.19)
        single = await sample(1)
        self.assertNotIn("streaming", summarize([single])["cosy"])
        report = summarize([stalled, smooth, single])["cosy"]["streaming"]
        self.assertEqual(dict(count=2, with_gaps=1, worst_gap_ms=50, p95_total_gap_ms=76), report)

    async def test_gap_estimate_uses_trimmed_first_block(self):
        async def neural(text, *, character):
            yield bytes(48 * 180) + b"\x00\x10" * 2400
            yield b"\x00\x10" * 2400

        row = await measure(SimpleNamespace(neural=neural), "naiwa", "测试",
                            clock=iter([0, 1, 1.2, 2]).__next__)
        self.assertEqual(40, row["gap_ms"])

    async def test_quiet_edges_across_blocks_ignore_internal_pauses(self):
        async def neural(text, *, character):
            yield b""
            yield bytes(48 * 200) + b"\x00\x80" * 24
            yield bytes(48 * 500)
            yield b"\xb5\x00" * 24 + bytes(48 * 15)
            yield bytes(48 * 40)

        row = await measure(SimpleNamespace(neural=neural), "naiwa", "测试")
        self.assertEqual(120, row["trimmed_ms"])
        self.assertEqual(80, row["lead_ms"])
        self.assertEqual(55, row["tail_ms"])
        self.assertEqual(637, row["audio_ms"])

    async def test_empty_or_quiet_blocks_do_not_count_as_success(self):
        async def neural(text, *, character):
            if text:
                yield bytes(4800)
        rows = [await measure(SimpleNamespace(neural=neural), "whale", line) for line in ("", "测试")]
        result = summarize(rows)
        self.assertEqual({"silent": 2}, result["failures"])
        self.assertNotIn("cosy", result)
