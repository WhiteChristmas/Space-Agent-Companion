"""Tests for V2 independent character voice profiles and cross-character isolation."""

from __future__ import annotations

import base64
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, Mock, patch

from voice_worker import SIGNATURE as SIGNATURE_PATH, cosy_generator, cosy_reference

from agent import AgentSession, CHARACTERS, REACTIONS, final_reply
from commands import SIGNATURE
from memory import Memory
from speech import Speaker, voice_profile


FORBIDDEN_NAMES = {
    "naiwa": ("大肥鱼", "龙娘", "本龙", "咕噜", "噗噜"),
    "whale": ("奶蛙", "嘎嘎滴辣虾", "龙娘", "本龙"),
    "dragon": ("奶蛙", "嘎嘎滴辣虾", "大肥鱼", "噗噜"),
}


class CharacterVoiceTests(unittest.IsolatedAsyncioTestCase):
    def test_cosy_references_are_private_and_cached_by_role(self):
        with tempfile.TemporaryDirectory() as tmp, patch("voice_worker.ROOT", Path(tmp)):
            root = Path(tmp)
            self.assertEqual(SIGNATURE_PATH, cosy_reference("naiwa")[0])
            with self.assertRaises(ValueError):
                cosy_reference("../other")
            for role in ("whale", "dragon"):
                (root / f"reference-{role}.wav").write_bytes(b"fixture")
                (root / f"reference-{role}.txt").write_text(role, encoding="utf-8-sig")
            model = Mock()
            model.inference_zero_shot.return_value = []
            generate = cosy_generator(model)
            sequence = ["whale", "dragon", "naiwa", "whale"]
            for role in sequence:
                list(generate("fixture", role))
            self.assertEqual(sequence, [call.kwargs["zero_shot_spk_id"]
                                        for call in model.inference_zero_shot.call_args_list])
            self.assertEqual(sequence[:3], [call.args[2] for call in model.add_zero_shot_spk.call_args_list])
            self.assertEqual("reference-whale.wav", Path(model.add_zero_shot_spk.call_args_list[0].args[1]).name)

    async def test_missing_reference_uses_local_character_without_touching_gpu(self):
        speaker = Speaker(AsyncMock())
        speaker.provider = "cosy"
        with tempfile.TemporaryDirectory() as tmp, patch("voice_worker.ROOT", Path(tmp)), \
                patch.object(speaker.gpu, "chunks") as gpu, \
                patch("speech.windows_speech", AsyncMock(return_value=b"ab")), \
                patch("speech.character_voice", return_value=b"cd") as shape:
            for role in ("whale", "dragon"):
                self.assertEqual(b"cd", await speaker.synthesize("图片回答", local=True, character=role))
                self.assertEqual(role, shape.call_args.kwargs["character"])
            gpu.assert_not_called()
            speaker.client.aio.models.generate_content.assert_not_called()

    async def test_one_session_keeps_role_across_image_asr_and_failed_tool_turns(self):
        async def failed_task(history, text, facts, execute):
            await execute("list_workspace_files", {})
            return "完成"

        with tempfile.TemporaryDirectory() as tmp, patch("agent.play_reply", new_callable=AsyncMock):
            root = Path(tmp)
            brain, speaker, asr = AsyncMock(), AsyncMock(), Mock()
            brain.system = "fixture"
            brain.describe.return_value = "窗边有一盆花。" * 12
            brain.answer.side_effect = failed_task
            speaker.provider = "windows"
            speaker.synthesize.return_value = b"ab"
            asr.recognize.return_value = "聊聊天"
            execute = AsyncMock(return_value={"error": "fixture failure"})
            session = AgentSession(AsyncMock(), root, brain, speaker, asr,
                                   Memory(root / "memory.db", root), execute)
            session.started = True
            jpeg = base64.b64encode(bytes.fromhex("ffd8ffdbffd9")).decode()
            for role in ("whale", "dragon", "naiwa") * 3:
                await session.select_character(role)
                for kind in ("image", "asr", "failed_tool"):
                    speaker.synthesize.reset_mock()
                    if kind == "image":
                        await session.inspect_image({"jpeg": jpeg, "question": "窗边有什么？"})
                        self.assertGreater(speaker.synthesize.await_count, 1)
                        self.assertTrue(all(c.kwargs["local"] for c in speaker.synthesize.await_args_list))
                    elif kind == "asr":
                        await session.respond(samples=b"fixture")
                    else:
                        await session.respond("请检查目录情况")
                        self.assertEqual(final_reply("", ["error"], role), speaker.synthesize.await_args.args[0])
                    self.assertTrue(speaker.synthesize.await_count)
                    for call in speaker.synthesize.await_args_list:
                        self.assertEqual(role, call.kwargs.get("character", "naiwa"))
                        for forbidden in FORBIDDEN_NAMES[role]:
                            self.assertNotIn(forbidden, call.args[0])
            self.assertEqual(9, execute.await_count)

    def test_three_characters_have_distinct_authorized_voice_profiles(self):
        with patch.dict(os.environ, {}, clear=False):
            profiles = {role: voice_profile(role) for role in ("naiwa", "whale", "dragon")}
        self.assertEqual(3, len({p["gemini"] for p in profiles.values()}))
        self.assertEqual(3, len({p["qwen"] for p in profiles.values()}))
        self.assertEqual(3, len({p["pitch"] for p in profiles.values()}))
        self.assertEqual(3, len({p["formant"] for p in profiles.values()}))

    async def test_non_naiwa_never_uses_naiwa_signature_wav(self):
        speaker = Speaker(None)
        speaker.provider = "windows"
        with patch("speech.windows_speech", new_callable=AsyncMock, return_value=b"\x00\x00" * 400) as win_tts:
            await speaker.synthesize("你好" + SIGNATURE, local=True, character="whale")
            win_tts.assert_awaited_once()
            win_tts.reset_mock()
            await speaker.synthesize("你好" + SIGNATURE, local=True, character="dragon")
            win_tts.assert_awaited_once()

    async def test_praise_frustration_chat_and_tool_failure_3x_each_no_bleed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            memory = Memory(root / "v2.sqlite3", root)
            scenarios = [
                ("praise", "你真棒"),
                ("frustration", "今天好累"),
                ("chat", "聊聊天"),
            ]
            for role in ("naiwa", "whale", "dragon"):
                for _rep in range(3):
                    for _label, cue in scenarios:
                        sent = []
                        ws = AsyncMock()
                        ws.send.side_effect = lambda p, s=sent: s.append(p)
                        speaker = AsyncMock()
                        speaker.provider = "windows"
                        speaker.synthesize.return_value = b"\x00\x00" * 480
                        agent = AgentSession(ws, root, AsyncMock(), speaker, None, memory, AsyncMock())
                        agent.started = True
                        agent.character = role
                        await agent.respond(cue)

                        events = [json.loads(x) for x in sent if isinstance(x, str)]
                        agent_lines = [e["text"] for e in events if e.get("type") == "transcript" and e.get("role") == "agent"]
                        self.assertEqual(1, len(agent_lines))
                        line = agent_lines[0]
                        for forbidden in FORBIDDEN_NAMES[role]:
                            self.assertNotIn(forbidden, line, f"{role} leaked {forbidden} in {line}")
                        # Verify automatic gesture/speaking mood event without user action selection.
                        pet_events = [e for e in events if e.get("type") == "pet" and e.get("state") == "speaking"]
                        self.assertTrue(pet_events, f"Expected automatic speaking mood for {role}/{_label}")
                        if role != "naiwa":
                            self.assertEqual(role, speaker.synthesize.await_args.kwargs.get("character"))

                    # Tool failure scenario (3x per character).
                    fail_line = final_reply("完成", ["error"], character=role)
                    for forbidden in FORBIDDEN_NAMES[role]:
                        self.assertNotIn(forbidden, fail_line)
                    if role == "whale":
                        self.assertIn("大肥鱼", fail_line)
                    if role == "dragon":
                        self.assertIn("本龙", fail_line)

    async def test_whale_lore_cues_prefix_tone_and_gestures(self):
        from commands import reply_gesture
        from speech import voice_tone

        self.assertEqual("shake", reply_gesture("哼！我是鲸，不是大肥鱼！"))
        self.assertEqual("sway", reply_gesture("咕噜……事已至此，先干一碗饭。"))
        self.assertEqual("shy", reply_gesture("咳咳，这叫深度预热。"))
        self.assertAlmostEqual(1.06, voice_tone("哼！我是鲸"))
        self.assertAlmostEqual(0.96, voice_tone("咕噜……事已至此"))

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            memory = Memory(root / "whale.sqlite3", root)
            sent = []
            ws = AsyncMock()
            ws.send.side_effect = lambda p: sent.append(p)
            speaker = AsyncMock()
            speaker.provider = "windows"
            speaker.synthesize.return_value = b"\x00\x00" * 480
            agent = AgentSession(ws, root, AsyncMock(), speaker, None, memory, AsyncMock())
            agent.started = True
            await agent.select_character("whale")

            for text, expected in (
                ("大肥鱼", "海洋哺乳动物"),
                ("蓝色大肥鱼", "白米饭"),
                ("事已至此", "先干一碗"),
                ("摸鱼", "深度预热"),
                ("大肥鱼，跳舞", "尾巴甩起来"),
            ):
                sent.clear()
                await agent.respond(text)
                events = [json.loads(x) for x in sent if isinstance(x, str)]
                replies = [e["text"] for e in events if e.get("type") == "transcript" and e.get("role") == "agent"]
                self.assertEqual(1, len(replies), text)
                self.assertIn(expected, replies[0], text)
                for forbidden in FORBIDDEN_NAMES["whale"]:
                    self.assertNotIn(forbidden, replies[0])

            from extensions import install_extensions
            from workspace_tools import execute_tool
            install_extensions()
            agent.execute = execute_tool
            sent.clear()
            await agent.respond("大肥鱼，现在几点了？")
            events = [json.loads(x) for x in sent if isinstance(x, str)]
            self.assertTrue(any(e.get("name") == "local_time" and e.get("status") == "done" for e in events))

    async def test_setup_voice_seed_reference_writes_wav_and_txt(self):
        import setup_voice
        import wave

        fake_pcm = (1000).to_bytes(2, "little", signed=True) * 24000  # 1.0s

        class FakeWorker:
            async def chunks(self, engine, text, preset=None):
                self.last = (engine, text, preset)
                yield fake_pcm

            async def close(self):
                pass

        with tempfile.TemporaryDirectory() as tmp, \
                patch("setup_voice.ROOT", Path(tmp)), \
                patch("voice_worker.ROOT", Path(tmp)), \
                patch("setup_voice.LocalVoice", return_value=FakeWorker()):
            wav_path, txt_path = await setup_voice.seed_reference("whale")
            self.assertTrue(wav_path.is_file())
            self.assertTrue(txt_path.is_file())
            with wave.open(str(wav_path), "rb") as w:
                self.assertEqual((1, 2, 24000), (w.getnchannels(), w.getsampwidth(), w.getframerate()))
            ref_path, transcript = cosy_reference("whale")
            self.assertEqual(wav_path, ref_path)
            self.assertIn("我是鲸", transcript)
