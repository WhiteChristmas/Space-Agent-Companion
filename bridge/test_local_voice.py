import asyncio
import json
import os
import queue
from contextlib import aclosing, asynccontextmanager, nullcontext
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

from local_voice import LocalVoice, MAX_BYTES
from commands import NAIWA_INTRO
from voice_worker import CosyDecodeGraph, compact_cosy_weights, interruptible_cosy, read_requests
from speech import Speaker, play_reply
from pathlib import Path
import tempfile
import wave
from setup_voice import trim_existing_reference, trim_reference_pcm, verify_line
import setup_voice
from server import serve
from voice_turns import synthesize_ahead


def frame(size):
    return size.to_bytes(4, "little")


class VoicePipeTests(unittest.IsolatedAsyncioTestCase):
    def test_cancel_is_scoped_to_one_inference(self):
        requests = queue.Queue()
        read_requests([b'{"id":1}', b'{"cancel":1}', b'{"id":2}', b'{"cancel":1}'], requests)
        self.assertTrue(requests.get_nowait()[1].is_set())
        self.assertFalse(requests.get_nowait()[1].is_set())
        self.assertIsNone(requests.get_nowait())

    def test_cancel_stops_tokens_and_skips_render_until_next_request(self):
        flag = asyncio.Event()
        render = Mock(return_value="real")
        backend = SimpleNamespace(llm=SimpleNamespace(inference=lambda: iter([1, 2, 3])),
                                  token2wav=render)
        torch = Mock()
        interruptible_cosy(backend, torch, flag.is_set)
        tokens = backend.llm.inference()
        self.assertEqual(next(tokens), 1)
        flag.set()
        self.assertEqual(list(tokens), [])
        self.assertEqual(list(backend.llm.inference()), [])
        self.assertIs(backend.token2wav(), torch.zeros.return_value)
        flag.clear()
        self.assertEqual(list(backend.llm.inference()), [1, 2, 3])
        self.assertEqual(backend.token2wav(), "real")
        render.assert_called_once()

    async def test_resident_cancel_before_first_pcm_keeps_worker(self):
        self.gpu.resident = True
        sent = asyncio.Event()
        self.proc.stdin.drain.side_effect = sent.set
        turn = asyncio.create_task(anext(self.gpu.chunks("cosy", "上一句")))
        await asyncio.wait_for(sent.wait(), 2)
        turn.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await turn
        request, cancel = [json.loads(c.args[0]) for c in self.proc.stdin.write.call_args_list]
        self.assertEqual(cancel, {"cancel": request["id"]})
        self.pipe.feed_data(frame(0) + frame(5) + frame(2) + b"xy" + frame(0) + frame(6))
        self.assertEqual([x async for x in self.gpu.chunks("cosy", "下一句")], [b"xy"])
        self.proc.kill.assert_not_called()

    async def test_empty_resident_response_still_fails_without_cancel(self):
        self.gpu.resident = True
        self.pipe.feed_data(frame(0) + frame(5))
        with self.assertRaisesRegex(ValueError, "Empty speech"):
            await anext(self.gpu.chunks("cosy", "正常请求"))
        self.proc.kill.assert_called_once()

    def test_compact_limits_conversion_to_linear_projections(self):
        class Linear:
            half = Mock()
        torch = Mock()
        torch.nn.Linear = Linear
        model, embedding = Mock(fp16=True), Mock()
        model.model.llm.llm.modules.return_value = [embedding, Linear()]
        with patch.dict(os.environ, NAIWA_COSY_COMPACT="0"):
            compact_cosy_weights(model, torch)
            Linear.half.assert_not_called()
        with patch.dict(os.environ, NAIWA_COSY_COMPACT="1"):
            compact_cosy_weights(model, torch)
        Linear.half.assert_called_once()
        embedding.half.assert_not_called()
        self.assertGreaterEqual(CosyDecodeGraph.capacity, 1536)

    async def test_warm_intro_is_role_bound_and_not_a_conversation_cache(self):
        intro = b"ab" * 24000
        self.pipe.feed_data(frame(len(intro)) + intro + frame(0) + frame(123))
        self.gpu.configure("cosy")
        await asyncio.gather(*self.gpu.pending)
        self.assertEqual([intro], [x async for x in self.gpu.chunks("cosy", NAIWA_INTRO)])
        self.proc.stdin.write.assert_called_once()
        for role, line in (("whale", NAIWA_INTRO), ("naiwa", "测试"), ("naiwa", "测试")):
            self.pipe.feed_data(frame(2) + b"xy" + frame(0) + frame(1))
            self.assertEqual([b"xy"], [x async for x in self.gpu.chunks("cosy", line, role)])
        self.assertEqual(self.proc.stdin.write.call_count, 4)
        await self.gpu.close()
        self.assertIsNone(self.gpu.intro)

    def setUp(self):
        self.gpu = LocalVoice()
        self.pipe = asyncio.StreamReader()
        self.proc = SimpleNamespace(stdin=Mock(drain=AsyncMock()), stdout=self.pipe,
                                    returncode=None, kill=Mock(side_effect=self.pipe.feed_eof), wait=AsyncMock())
        self.gpu.engine, self.gpu.process = "cosy", self.proc
        self.enterContext(patch("local_voice.installed", return_value=True))
        self.addAsyncCleanup(self.gpu.close)

    async def test_resident_interrupt_drains_before_next_reply(self):
        self.gpu.resident = True
        self.pipe.feed_data(frame(2)+b"ab")
        async with aclosing(self.gpu.chunks("cosy", "旧句")) as stream:
            self.assertEqual(await anext(stream), b"ab")
        self.pipe.feed_data(frame(2)+b"cd"+frame(0)+frame(123)+frame(2)+b"xy"+frame(0)+frame(5))
        self.assertEqual([x async for x in self.gpu.chunks("cosy", "新句")], [b"xy"])
        self.assertIsNone(self.gpu.idle)
        self.proc.kill.assert_not_called()

    async def test_warmup_consumes_audio_silently_and_releases_on_switch(self):
        self.pipe.feed_data(frame(2)+b"ab"+frame(0)+frame(123))
        self.gpu.configure("cosy")
        await asyncio.gather(*self.gpu.pending)
        self.assertEqual(self.gpu.peak_mib, 123)
        self.assertIsNone(self.gpu.idle)
        self.gpu.configure("windows")
        await asyncio.gather(*self.gpu.pending)
        self.proc.kill.assert_called_once()

    async def test_cosy_worker_receives_role_instead_of_qwen_preset(self):
        self.gpu.resident = True
        speaker = Speaker(None)
        speaker.provider, speaker.gpu = "cosy", self.gpu
        with patch("speech.cosy_reference"):
            for role in ("naiwa", "dragon", "whale", "naiwa"):
                self.pipe.feed_data(frame(2) + b"ab" + frame(0) + frame(1))
                self.assertEqual(b"ab", await speaker.synthesize("fixture", character=role))
                payload = json.loads(self.proc.stdin.write.call_args.args[0])
                self.assertEqual(role, payload["preset"])

    async def test_multiple_chunks_and_memory_measurement(self):
        self.pipe.feed_data(frame(2)+b"ab"+frame(4)+b"cdef"+frame(0)+frame(123))
        chunks = [x async for x in self.gpu.chunks("cosy", "你好")]
        self.assertEqual(chunks, [b"ab", b"cdef"])
        self.assertEqual(self.gpu.peak_mib, 123)
        self.assertIsNotNone(self.gpu.idle)
        self.proc.kill.assert_not_called()

    def test_install_check_rejects_unrelated_speech(self):
        recognizer = Mock()
        recognizer.recognize.return_value = "Some unrelated sentence."
        with self.assertRaises(ValueError):
            verify_line(bytes(48000), recognizer)
        recognizer.recognize.return_value = "你好呀我是奶蛙今天想一起做点什么"
        verify_line(bytes(48000), recognizer)
        self.assertEqual(recognizer.recognize.call_args.args[0].shape, (16000,))

    async def test_close_after_first_chunk_discards_worker(self):
        self.pipe.feed_data(frame(2)+b"ab"+frame(2)+b"cd")
        async with aclosing(self.gpu.chunks("cosy", "你好")) as stream:
            self.assertEqual(await anext(stream), b"ab")
        self.proc.kill.assert_called_once()
        self.assertIsNone(self.gpu.process)

    async def test_interrupt_while_waiting_terminates_process(self):
        async def consume():
            return [x async for x in self.gpu.chunks("cosy", "你好")]
        task = asyncio.create_task(consume())
        await asyncio.sleep(0)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.proc.kill.assert_called_once()
        self.assertFalse(self.gpu.lock.locked())

    async def test_shutdown_cancels_headset_turn_before_draining_worker(self):
        # Real process exit signals EOF asynchronously, after kill() returns.
        self.proc.kill.side_effect = lambda: asyncio.get_running_loop().call_soon(self.pipe.feed_eof)
        speaker = Speaker(None)
        speaker.provider, speaker.gpu = "cosy", self.gpu
        started = asyncio.Event()
        self.proc.stdin.drain.side_effect = started.set
        runtime = Mock(speaker=speaker)
        self.gpu.checking = True

        @asynccontextmanager
        async def connections(*args, **kwargs):
            turn = asyncio.create_task(speaker.synthesize("你好"))
            try:
                yield
            finally:
                turn.cancel()
                await asyncio.gather(turn, return_exceptions=True)

        with patch.dict(os.environ, NAIWA_MODE="local"), patch("server.load_dotenv"), \
                patch("server.install_extensions"), patch("server.AgentRuntime", return_value=runtime), \
                patch("server.websockets.serve", connections), patch("server.discovery", return_value=nullcontext()), \
                patch("speech.windows_speech") as fallback:
            service = asyncio.create_task(serve("127.0.0.1", 0, None, tls=False))
            await asyncio.wait_for(started.wait(), 2)
            service.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await asyncio.wait_for(service, 2)
            fallback.assert_not_called()
        self.proc.kill.assert_called_once()
        self.proc.wait.assert_awaited_once()
        self.assertIsNone(self.gpu.process)

    async def test_oversized_chunk(self):
        self.pipe.feed_data(frame(MAX_BYTES+2))
        with self.assertRaises(ValueError):
            await anext(self.gpu.chunks("cosy", "你好"))
        self.proc.kill.assert_called_once()

    async def test_no_replay_after_partial_failure(self):
        speaker = Speaker(AsyncMock())
        speaker.gpu, speaker.provider = self.gpu, "cosy"
        self.pipe.feed_data(frame(2)+b"ab"+frame(3))
        with patch("speech.windows_speech") as fallback:
            async with aclosing(speaker.neural("不要重读")) as stream:
                self.assertEqual(await anext(stream), b"ab")
                with self.assertRaises(ValueError):
                    await anext(stream)
            fallback.assert_not_called()

    async def test_strict_preview_and_local_recovery(self):
        speaker = Speaker(AsyncMock())
        speaker.provider = "qwen"
        with patch("local_voice.installed", return_value=False), \
                patch("speech.windows_speech", AsyncMock(return_value=b"ab")) as fallback:
            with self.assertRaises(RuntimeError):
                await anext(speaker.neural("试听", strict=True))
            fallback.assert_not_called()
            self.assertEqual(await speaker.synthesize("私人记忆", local=True), b"ab")
            fallback.assert_awaited_once_with("私人记忆")
            speaker.client.aio.models.generate_content.assert_not_called()

    async def test_stream_has_one_attack_and_one_tail(self):
        speaker = Speaker(None)
        speaker.gpu, speaker.provider = self.gpu, "cosy"
        pcm = b"\x01\x10"*960
        self.pipe.feed_data((frame(len(pcm))+pcm)*2+frame(0)+frame(65))
        send = AsyncMock()
        async for part in synthesize_ahead(speaker, "你好呀", True):
            await play_reply(part, send)
        out = b"".join(c.args[0] for c in send.await_args_list)
        self.assertEqual(out[:2], b"\0\0")
        self.assertEqual(out[960:3840], (pcm+pcm)[960:])
        self.assertTrue(out.endswith(bytes(2400)))

    def test_trim_reference_pcm_removes_floor_hiss_and_preserves_edges(self):
        # Floor hiss at +/-20, active tone at +/-4000 (plus int16 minimum safety check).
        lead_hiss = b"\x14\x00" * (24 * 300)
        tone = b"\x00\x80" + b"\xa0\x0f" * (24 * 120)
        tail_hiss = b"\xec\xff" * (24 * 400)
        raw = lead_hiss + tone + tail_hiss
        trimmed = trim_reference_pcm(raw, keep_lead_ms=35, keep_tail_ms=50, fade_ms=8)
        expected_len = (24 * 35 + len(tone) // 2 + 24 * 50) * 2
        self.assertEqual(len(trimmed), expected_len)
        self.assertEqual(int.from_bytes(trimmed[:2], "little", signed=True), 0)
        self.assertEqual(int.from_bytes(trimmed[-2:], "little", signed=True), 0)
        # Silent, empty, and odd-length buffers remain untouched.
        self.assertEqual(trim_reference_pcm(b""), b"")
        self.assertEqual(trim_reference_pcm(b"x"), b"x")
        silent = b"\x10\x00" * (24 * 200)
        self.assertEqual(trim_reference_pcm(silent), silent)

    def test_trim_existing_reference_updates_wav_atomically(self):
        raw = b"\x10\x00" * (24 * 350) + b"\x00\x20" * (24 * 200) + b"\x10\x00" * (24 * 500)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            wav_path = root / "reference-dragon.wav"
            txt_path = root / "reference-dragon.txt"
            with wave.open(str(wav_path), "wb") as handle:
                handle.setparams((1, 2, 24000, 0, "NONE", ""))
                handle.writeframes(raw)
            txt_path.write_text("哼，测试文本。", encoding="utf-8")
            recognizer = Mock(recognize=Mock(return_value="哼测试文本"))
            with patch.object(setup_voice, "ROOT", root):
                out_path, before_s, after_s = trim_existing_reference("dragon", recognizer)
            self.assertEqual(out_path, wav_path)
            self.assertAlmostEqual(before_s, 1.05, places=2)
            self.assertAlmostEqual(after_s, 0.42, places=2)
            self.assertEqual(txt_path.read_text(encoding="utf-8"), "哼，测试文本。")
            self.assertFalse(wav_path.with_suffix(".wav.part").exists())
            with wave.open(str(wav_path), "rb") as handle:
                self.assertEqual(handle.getnframes(), round(after_s * 24000))
