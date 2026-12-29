import asyncio
import unittest
from contextlib import aclosing
from unittest.mock import AsyncMock, Mock

from commands import SIGNATURE
from speech import Endpoint, StreamingReply, play_reply, trim_quiet_lead, voice_tone
from voice_turns import WakeGate, speech_parts, spoken_text, synthesize_ahead


class VoiceTurnsTest(unittest.IsolatedAsyncioTestCase):
    def test_long_vocoder_hum_trim_preserves_soft_onsets_and_buffer(self):
        # Simulate -55 dBFS vocoder hum (RMS ~ 28 < 60, with isolated spike = 90).
        hum_unit = (b"\x5a\x00" + b"\x1c\x00" * 23)  # 1 ms: max=90, rms~28
        voice = b"\x01\x00" + b"\x00\x80" * 24000
        # 1. 400 ms hum + 1000 ms voice trims to 60 ms before first |sample| > 180.
        raw1 = hum_unit * 400 + voice
        self.assertEqual(trim_quiet_lead(raw1), raw1[2 * (400 * 24 + 1 - 60 * 24):])
        # 2. A soft consonant/breath (rms=100 >= 60 for 40 ms) before loud speech keeps 60 ms pre-roll.
        soft = b"\x64\x00" * (24 * 40)
        expected = hum_unit * 60 + soft + voice
        self.assertEqual(trim_quiet_lead(hum_unit * 240 + soft + voice), expected)
        # 3. 400 ms hum + 800 ms voice keeps at least 1000 ms (48000 bytes).
        self.assertEqual(len(trim_quiet_lead(hum_unit * 400 + voice[:48 * 800])), 48000)
        # 4. 800 ms hum + 1000 ms voice caps removal at 600 ms.
        self.assertEqual(len(trim_quiet_lead(hum_unit * 800 + voice)), 48 * 200 + len(voice))

    def test_quiet_lead_keeps_soft_onsets_and_caps_removal(self):
        peak = b"\x00\x80"  # PCM16 minimum must not overflow an absolute value.
        soft = b"\xdf\xff" * (24 * 30)  # -33, just over the quiet threshold
        self.assertEqual(trim_quiet_lead(bytes(48 * 100) + soft + peak),
                         bytes(48 * 60) + soft + peak)
        self.assertEqual(trim_quiet_lead(bytes(48 * 400) + peak), bytes(48 * 280) + peak)
        for pcm in (b"", b"x", bytes(48 * 300), bytes(48 * 50) + peak,
                    peak + bytes(48 * 250), bytes(48 * 200) + b"\xb4\x00"):
            self.assertEqual(trim_quiet_lead(pcm), pcm)

    async def test_only_first_stream_block_of_turn_has_shorter_lead(self):
        head = bytes(48 * 120) + b"\x00\x10" * 480
        async def rest():
            yield head

        for first in (True, False):
            send = AsyncMock()
            await play_reply(StreamingReply(head, rest()), send, first_in_turn=first)
            pcm = b"".join(call.args[0] for call in send.await_args_list)
            expected = (trim_quiet_lead(head) if first else head) + head
            self.assertEqual(pcm[:len(expected)], expected)

    async def test_signature_does_not_buffer_intro(self):
        speaker = Mock(provider="cosy", synthesize=AsyncMock(return_value=b"clip"))
        sent = asyncio.Event()

        async def neural(text):
            self.assertEqual(text, "你好")
            yield b"ab" * 1200
            self.assertTrue(sent.is_set(), "first frame must precede the second chunk")
            yield b"cd" * 1200

        speaker.neural = neural
        async with aclosing(synthesize_ahead(speaker, "你好，" + SIGNATURE, True)) as parts:
            audio = await anext(parts)
            speaker.synthesize.assert_not_awaited()
            await play_reply(audio, AsyncMock(side_effect=lambda _: sent.set()))
            self.assertEqual(await anext(parts), b"clip")
            speaker.synthesize.assert_awaited_once_with(SIGNATURE, local=True)
        self.assertEqual([b"clip"], [x async for x in synthesize_ahead(speaker, SIGNATURE, True)])

    async def test_cosy_interrupt_closes_both_streams(self):
        line = "第一句有足够多的内容可以先读。" + "下一句话还有很长的内容。" * 20
        started, closed = [], []
        waiting = asyncio.Event()

        async def neural(text, character):
            self.assertEqual(character, "whale")
            started.append(text)
            try:
                if len(started) > 1:
                    waiting.set()
                    await asyncio.Future()
                yield b"ab"
            finally:
                closed.append(text)

        speaker = Mock(provider="cosy", neural=neural)
        async with aclosing(synthesize_ahead(speaker, line, True, character="whale")) as parts:
            await anext(parts)
            await asyncio.wait_for(waiting.wait(), 1)
            self.assertEqual(started, speech_parts(line)[:2])
        self.assertCountEqual(closed, started)

    async def test_cosy_prefetch_preserves_order_and_role(self):
        line = "先说一句完整的话，再来一段。" * 15
        async def neural(text, character):
            self.assertEqual(character, "dragon")
            yield text.encode()
            yield b"tail"

        speaker = Mock(provider="cosy", neural=neural)
        heard = []
        async for audio in synthesize_ahead(speaker, line, True, character="dragon"):
            heard.append(audio.first.decode())
            self.assertEqual([b"tail"], [chunk async for chunk in audio.stream])
        self.assertEqual(heard, speech_parts(line))

    def test_markdown_reading_copy(self):
        line = "## **测试通过**\n- 版本 `4.2.5`，见[变更说明](https://example.org/v(1)?key=private)。"
        self.assertEqual("测试通过\n版本 4.2.5，见变更说明。", spoken_text(line))
        self.assertEqual("链接见文字。下一步", spoken_text("https://example.org/?token=private。下一步"))
        self.assertEqual("（代码见文字）", spoken_text("```sh\nprivate"))
        self.assertEqual("（代码见文字）\n完成。", spoken_text("~~~py\nprint(1)\n~~~\n完成。"))
        self.assertEqual("嘎嘎滴辣虾！", spoken_text("嘎嘎滴辣虾！"))

    def test_long_replies_stop_at_a_sentence_boundary(self):
        text = "检查结果为 3.14。" * 80
        reading = "".join(speech_parts(text))
        self.assertLessEqual(len(reading), 500)
        self.assertTrue(reading.endswith("3.14。更多内容请看文字。"))
        self.assertNotIn("private", spoken_text("结论。\n```" + "private" * 200))

    def test_wake_prefix_one_shot_timeout_and_reset(self):
        now = [5.]
        gate = WakeGate("奶蛙奶蛙", lambda: now[0])
        self.assertIsNone(gate.accept("刚才听到奶蛙奶蛙"))
        self.assertEqual("挥手", gate.accept("奶娃，奶哇！挥手"))
        self.assertIsNone(gate.accept("再挥手"))
        self.assertEqual("", gate.accept("奶蛙奶蛙。"))
        self.assertEqual("抱抱", gate.accept("抱抱"))
        self.assertIsNone(gate.accept("其他对话"))
        gate.accept("奶蛙奶蛙")
        now[0] += 10
        self.assertIsNone(gate.accept("太晚啦"))
        gate.accept("奶蛙奶蛙")
        gate.reset()
        self.assertIsNone(gate.accept("清除后"))
        self.assertEqual("你好", WakeGate("").accept("你好"))

    def test_prosody_and_segmentation(self):
        self.assertLess(voice_tone("辛苦了"), 1)
        self.assertGreater(voice_tone("恭喜你"), 1)
        self.assertEqual(voice_tone("任务完成"), 1)
        line = "现在的版本是2.1，已经准备好了。" * 25
        parts = speech_parts(line)
        self.assertEqual("".join(parts), line)
        self.assertEqual(4, len(parts))
        self.assertTrue(all(p.endswith("。") for p in parts))
        # Short first segment stays fast while a ~39-char tail splits cleanly.
        multi = "今天我们一起去海边散步吧。出发之前，记得带上水和一把小雨伞。我们可以沿着海岸慢慢走，等太阳落山了再回家。"
        self.assertEqual(
            [
                "今天我们一起去海边散步吧。",
                "出发之前，记得带上水和一把小雨伞。",
                "我们可以沿着海岸慢慢走，等太阳落山了再回家。",
            ],
            speech_parts(multi),
        )

    async def test_prefetch_stays_one_ahead_and_cancels(self):
        speaker = AsyncMock()
        started, stopped = asyncio.Event(), asyncio.Event()

        async def synth(text, local):
            self.assertTrue(local)
            if text.startswith("第一"):
                return b"first"
            started.set()
            try:
                await asyncio.Future()
            finally:
                stopped.set()

        speaker.synthesize.side_effect = synth
        line = "第一句有足够多的内容可以先读。" + "下一句话还有很长的内容。" * 20
        async with aclosing(synthesize_ahead(speaker, line, True)) as stream:
            self.assertEqual(b"first", await anext(stream))
            await asyncio.wait_for(started.wait(), 1)
            self.assertEqual(2, speaker.synthesize.await_count)
        self.assertTrue(stopped.is_set())

    def test_endpoint_rejects_brief_noise_and_low_energy_leak_during_speaking(self):
        class FakeVad:
            def __init__(self):
                self.detected = False
                self.queue = []
                self.resets = 0

            def accept_waveform(self, wave):
                return None

            def empty(self):
                return not self.queue

            @property
            def front(self):
                class Item:
                    def __init__(self, samples):
                        self.samples = samples
                return Item(self.queue[0])

            def pop(self):
                self.queue.pop(0)

            def is_speech_detected(self):
                return self.detected

            def reset(self):
                self.detected = False
                self.queue.clear()
                self.resets += 1

        def frame(ms, amplitude):
            return int(amplitude).to_bytes(2, "little", signed=True) * (16 * ms)

        vad = FakeVad()
        ep = Endpoint(vad=vad, barge_in_ms=240, idle_onset_ms=120, barge_in_rms=0.015)

        # Brief 160 ms loud spike while speaking must not trigger barge-in.
        vad.detected = True
        self.assertEqual(ep.accept(frame(80, 2000), speaking=True), (False, []))
        self.assertEqual(ep.accept(frame(80, 2000), speaking=True), (False, []))
        vad.detected = False
        self.assertEqual(ep.accept(frame(40, 0), speaking=True), (False, []))
        self.assertEqual(ep.dropped_false_starts, 1)

        # Long 400 ms low-energy echo leak (RMS ~ 0.006 < 0.015) while speaking must not trigger.
        vad.detected = True
        for _ in range(5):
            self.assertEqual(ep.accept(frame(80, 200), speaking=True), (False, []))
        self.assertFalse(ep.is_speech_active)

        # Sustained 240 ms loud speech while speaking triggers once.
        self.assertEqual(ep.accept(frame(80, 1000), speaking=True), (False, []))
        self.assertEqual(ep.accept(frame(80, 1000), speaking=True), (False, []))
        started, _ = ep.accept(frame(80, 1000), speaking=True)
        self.assertTrue(started)
        self.assertTrue(ep.is_speech_active)
        self.assertEqual(ep.accept(frame(80, 1000), speaking=True), (False, []))

        ep.reset()
        self.assertEqual(vad.resets, 1)
        self.assertFalse(ep.is_speech_active)

        # Quiet speech (RMS ~ 0.006) while idle still confirms after 120 ms.
        vad.detected = True
        self.assertEqual(ep.accept(frame(80, 200), speaking=False), (False, []))
        started, _ = ep.accept(frame(40, 200), speaking=False)
        self.assertTrue(started)
        self.assertTrue(ep.is_speech_active)
