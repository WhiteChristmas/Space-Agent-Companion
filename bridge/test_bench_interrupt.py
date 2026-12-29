import asyncio
import unittest
from types import SimpleNamespace

from bench_interrupt import NEXT, OLD, measure


class ProbeTests(unittest.IsolatedAsyncioTestCase):
    async def test_double_interrupt_closes_old_streams_and_reads_entire_new_reply(self):
        closed = []
        gpu = SimpleNamespace(process=SimpleNamespace(returncode=None), pending=set())

        async def chunks(engine, line):
            self.assertEqual("cosy", engine)
            try:
                if line == NEXT:
                    yield b"ab" * 24
                    yield b"cd" * 24
                elif closed:
                    await asyncio.Future()
                else:
                    yield b"old"
                    self.fail("interrupted stream resumed")
            finally:
                closed.append(line)

        gpu.chunks = chunks
        stats, pcm = await asyncio.wait_for(measure(gpu, "double", delay=0), 2)
        self.assertEqual(closed, [OLD, OLD, NEXT])
        self.assertEqual(pcm, b"ab" * 24 + b"cd" * 24)
        self.assertEqual(stats["audio_ms"], 2)
        self.assertGreaterEqual(stats["next_first_ms"], stats["release_ms"])

    async def test_does_not_report_restart_or_missed_interruption_as_success(self):
        gpu = SimpleNamespace(process=SimpleNamespace(returncode=None), pending=set())

        async def chunks(engine, line):
            try:
                yield b"old"
            finally:
                gpu.process = SimpleNamespace(returncode=None)

        gpu.chunks = chunks
        with self.assertRaisesRegex(RuntimeError, "lost the warm worker"):
            await measure(gpu, "after_first")
        with self.assertRaisesRegex(RuntimeError, "First block arrived"):
            await measure(gpu, "before_first", delay=0)
