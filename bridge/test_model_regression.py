"""Exercise the async Gemini adapter with local response objects, never a live client."""
import io
import json
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from google.genai import errors, types

from agent import AgentSession
from brain import Brain, EmptyReply, model_failure
import httpx


class GeminiReplyTests(unittest.IsolatedAsyncioTestCase):
    def test_key_and_connection_errors_have_specific_diagnostics(self):
        error = errors.ClientError(400, {"error": {"details": [{"reason": "API_KEY_INVALID"}]}})
        self.assertEqual(model_failure(error)[0], "access")
        for failure in (httpx.ProxyError, httpx.RemoteProtocolError):
            self.assertEqual(model_failure(failure("SECRET"))[0], "network")

    async def test_chat_adapter_empty_choices(self):
        self.brain.endpoint = "https://example.invalid"
        response = Mock()
        response.json.return_value = {"choices": []}
        with patch("brain.httpx.AsyncClient") as client:
            client.return_value.__aenter__.return_value.post.return_value = response
            with self.assertRaises(EmptyReply):
                await self.brain.answer([], "测试", [], self.execute)
        self.execute.assert_not_awaited()

    def setUp(self):
        self.models = AsyncMock()
        self.brain = Brain(SimpleNamespace(aio=SimpleNamespace(models=self.models)),
                           "奶蛙。处理电脑任务时先确认。", [])
        self.brain.endpoint = ""
        self.ws = SimpleNamespace(send=AsyncMock())
        memory = SimpleNamespace(command=Mock(return_value=None), model_facts=Mock(return_value=[]))
        self.execute = AsyncMock()
        self.speaker = SimpleNamespace(provider="cosy")
        self.session = AgentSession(self.ws, None, self.brain, self.speaker, None, memory, self.execute)
        self.session.started = True

    async def test_empty_candidates_are_handled_for_stream_and_regular_request(self):
        async def empty():
            yield types.GenerateContentResponse(candidates=[])

        self.models.generate_content_stream.return_value = empty()
        self.models.generate_content.return_value = types.GenerateContentResponse()
        for callback in (None, Mock()):
            with self.assertRaises(EmptyReply):
                await self.brain.answer([], "测试", [], self.execute, on_text=callback)
        self.execute.assert_not_awaited()

    async def test_switched_roles_use_distinct_stream_prompts_and_voice_without_leaking_history(self):
        voiced = []

        async def audio(line, *, character="naiwa"):
            voiced.append((character, line))
            yield bytes(480)

        async def chunks():
            yield types.GenerateContentResponse()
            for text in ("云朵", "很好看。"):
                part = types.Part(text=text)
                yield types.GenerateContentResponse(candidates=[types.Candidate(content=types.Content(parts=[part]))])

        self.speaker.neural = audio
        for role, label in (("whale", "DeepSeek 大肥鱼"), ("dragon", "GPT 龙娘"), ("naiwa", "奶蛙")):
            await self.session.select_character(role)
            self.models.generate_content_stream.return_value = chunks()
            await self.session.respond("云朵是什么样子")
            request = self.models.generate_content_stream.await_args.kwargs
            self.assertIn(label, request["config"].system_instruction)
            self.assertIn("处理电脑任务时先确认", request["config"].system_instruction)
            self.assertEqual(len(request["contents"]), 1)
            self.assertEqual(voiced[-1], (role, "云朵很好看。"))
        self.assertEqual(len(voiced), 3)
        self.execute.assert_not_awaited()

    async def test_quota_error_during_iteration_is_redacted_and_not_retried(self):
        async def chunks():
            yield types.GenerateContentResponse()
            raise errors.ClientError(429, {"error": {"message": "SECRET"}})

        self.models.generate_content_stream.return_value = chunks()
        await self.session.select_character("whale")
        with patch("agent.sys.stderr", new_callable=io.StringIO) as log, patch("agent.asyncio.sleep", AsyncMock()):
            await self.session.respond("云朵是什么样子")
        events = [json.loads(c.args[0]) for c in self.ws.send.await_args_list]
        transcript, = [e["text"] for e in events if e.get("role") == "system"]
        self.assertIn("限流", transcript)
        self.assertNotIn("SECRET", transcript + log.getvalue())
        self.assertFalse(self.session.history)
        self.assertEqual(events[-1]["state"], "idle")
        self.models.generate_content_stream.assert_awaited_once()
        self.models.generate_content.assert_not_awaited()
        self.execute.assert_not_awaited()
