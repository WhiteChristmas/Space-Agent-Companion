"""Tests for DPAPI-encrypted desktop API key settings and live hot-reload."""

from __future__ import annotations

import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from credentials import DpapiCredentialsStore, mask_key
from desktop_host import Desktop
from runtime import AgentRuntime


class CredentialsStoreTests(unittest.TestCase):
    def test_mask_and_dpapi_round_trip_and_corrupt_recovery(self):
        self.assertEqual("", mask_key(""))
        self.assertEqual("已配置", mask_key("short"))
        self.assertEqual("****5678", mask_key("AIzaSyFakeKey12345678"))

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "api_keys.dpapi"
            store = DpapiCredentialsStore(path)
            self.assertEqual({}, store.load())

            store.update(
                gemini_api_key="AIzaSyFakeKey12345678",
                llm_url="https://example.invalid/v1/chat/completions",
                llm_key="sk-fake-secret-9999",
                llm_model="custom-model",
                tts_provider="windows",
            )
            # Stored file must not contain plaintext secrets.
            raw_bytes = path.read_bytes()
            self.assertNotIn(b"AIzaSyFakeKey12345678", raw_bytes)
            self.assertNotIn(b"sk-fake-secret-9999", raw_bytes)

            reloaded = DpapiCredentialsStore(path).resolve(env={})
            self.assertEqual("AIzaSyFakeKey12345678", reloaded["gemini_api_key"])
            self.assertEqual("custom-model", reloaded["llm_model"])
            summary_json = json.dumps(reloaded["summary"])
            self.assertNotIn("AIzaSyFakeKey12345678", summary_json)
            self.assertNotIn("sk-fake-secret-9999", summary_json)
            self.assertEqual("****5678", reloaded["summary"]["geminiKeyHint"])
            self.assertEqual("desktop", reloaded["summary"]["geminiKeySource"])
            self.assertEqual("****9999", reloaded["summary"]["llmKeyHint"])

            # Clear keys explicitly.
            store.update(gemini_api_key="", llm_key="")
            cleared = store.resolve(env={})
            self.assertEqual("", cleared["gemini_api_key"])
            self.assertEqual("none", cleared["summary"]["geminiKeySource"])

            # Corrupt file safely returns empty dict.
            path.write_bytes(b"corrupted-not-dpapi")
            self.assertEqual({}, store.load())

    def test_invalid_url_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = DpapiCredentialsStore(Path(tmp) / "keys.dpapi")
            with self.assertRaises(ValueError):
                store.update(llm_url="ftp://example.invalid/api")


class DesktopCredentialsHotReloadTests(unittest.TestCase):
    def test_save_credentials_hot_reloads_without_env_mutation_or_secret_leak(self):
        secret_gemini = "AIzaSySecretTestKey11223344"
        secret_llm = "sk-SecretCompatKey55667788"
        with tempfile.TemporaryDirectory() as tmp, \
                patch("desktop_host.publish") as publish, \
                patch("runtime.load_recognizer", return_value=None), \
                patch.dict(os.environ, {"GEMINI_API_KEY": "", "NAIWA_LLM_URL": "", "NAIWA_LLM_KEY": "", "NAIWA_TTS": "windows"}, clear=False):
            root = Path(tmp)
            store = DpapiCredentialsStore(root / "api_keys.dpapi")
            desktop = Desktop("127.0.0.1", credentials=store)
            runtime = AgentRuntime(root, root / "db.sqlite3", None, "system")
            session = runtime.session(MagicMock())
            self.assertIsNone(runtime.brain)
            desktop.listening(runtime, tls=True, fingerprint="ABCD:1234")

            fake_client = MagicMock(name="FakeGenaiClient")
            with patch("google.genai.Client", return_value=fake_client):
                desktop.command({
                    "type": "save_credentials",
                    "geminiApiKey": secret_gemini,
                    "llmUrl": "https://example.invalid/v1/chat/completions",
                    "llmKey": secret_llm,
                    "llmModel": "demo-model",
                })

            # Live runtime and existing session updated immediately.
            self.assertIs(runtime.speaker.client, fake_client)
            self.assertIsNotNone(runtime.brain)
            self.assertIs(session.brain, runtime.brain)
            self.assertEqual("demo-model", runtime.brain.model)
            self.assertEqual(secret_llm, runtime.brain.api_key)
            # os.environ untouched so subprocesses never inherit desktop secrets.
            self.assertEqual("", os.environ["GEMINI_API_KEY"])
            self.assertEqual("", os.environ["NAIWA_LLM_KEY"])
            # TLS fingerprint preserved across internal listening re-publish.
            listening_events = [c.kwargs for c in publish.call_args_list if c.kwargs.get("type") == "listening"]
            self.assertTrue(listening_events[-1]["tls"])
            self.assertEqual("ABCD:1234", listening_events[-1]["fingerprint"])
            self.assertTrue(listening_events[-1]["gemini"])
            # Zero raw secret leakage in any published IPC event.
            all_published = json.dumps([c.kwargs for c in publish.call_args_list])
            self.assertNotIn(secret_gemini, all_published)
            self.assertNotIn(secret_llm, all_published)

            # Submitting blank key keeps the existing saved key; tune persists Gemini TTS.
            with patch("google.genai.Client", return_value=fake_client):
                desktop.command({"type": "save_credentials", "geminiApiKey": "", "llmModel": "demo-model-2"})
            self.assertEqual(secret_gemini, store.load()["gemini_api_key"])
            self.assertEqual("demo-model-2", runtime.brain.model)
            desktop.command({"type": "tune", "voice": "gemini", "preset": "Aoede"})
            self.assertEqual("gemini", runtime.speaker.provider)
            self.assertEqual("gemini", store.load()["tts_provider"])
            self.assertEqual("Aoede", store.load()["gemini_voice"])

            # Clearing Gemini key removes client and falls back gemini TTS -> windows.
            desktop.command({"type": "save_credentials", "clearGeminiKey": True})
            self.assertIsNone(runtime.speaker.client)
            self.assertEqual("windows", runtime.speaker.provider)
