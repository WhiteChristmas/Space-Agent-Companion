"""DPAPI-encrypted local store for API keys, model endpoint, and voice settings."""

from __future__ import annotations

import contextlib
import json
import os
from pathlib import Path
from typing import Any
from urllib.parse import urlparse
from uuid import uuid4

from pairing import dpapi_protect, dpapi_unprotect

CLEARABLE_KEYS = ("gemini_api_key", "llm_key", "llm_url")
ALLOWED_FIELDS = (
    "gemini_api_key",
    "llm_url",
    "llm_key",
    "llm_model",
    "tts_provider",
    "gemini_voice",
    "qwen_voice",
    "speed",
)


def default_credentials_path() -> Path:
    base = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    return base / "VRCompanion" / "api_keys.dpapi"


def mask_key(secret: str) -> str:
    """Return a non-reversible masked indicator for UI display."""
    cleaned = (secret or "").strip()
    if not cleaned:
        return ""
    if len(cleaned) >= 8:
        return "****" + cleaned[-4:]
    return "已配置"


def _source(saved_val: str, env_val: str) -> str:
    if saved_val:
        return "desktop"
    if env_val:
        return "env"
    return "none"


def validate_endpoint_url(url: str) -> str:
    cleaned = url.strip()
    if not cleaned:
        return ""
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("兼容接口地址必须以 http:// 或 https:// 开头。")
    return cleaned


class DpapiCredentialsStore:
    """Stores optional model/TTS credentials encrypted under the current Windows user."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = Path(path) if path is not None else default_credentials_path()

    def load(self) -> dict[str, Any]:
        if not self.path.is_file():
            return {}
        try:
            raw = dpapi_unprotect(self.path.read_bytes())
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict):
                return {}
            return {k: v for k, v in data.items() if k in ALLOWED_FIELDS and isinstance(v, (str, int, float))}
        except Exception:
            return {}

    def save(self, data: dict[str, Any]) -> None:
        cleaned = {k: v for k, v in data.items() if k in ALLOWED_FIELDS and v not in (None, "")}
        payload = json.dumps(cleaned, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
        encrypted = dpapi_protect(payload)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_name(f"{self.path.name}.{uuid4().hex}.tmp")
        try:
            tmp.write_bytes(encrypted)
            tmp.replace(self.path)
        finally:
            with contextlib.suppress(OSError):
                if tmp.exists():
                    tmp.unlink()

    def update(self, **changes: Any) -> dict[str, Any]:
        data = self.load()
        for key, value in changes.items():
            if key not in ALLOWED_FIELDS or value is None:
                continue
            if isinstance(value, str):
                text = value.strip()
                if text == "" and key in CLEARABLE_KEYS:
                    data.pop(key, None)
                elif text == "":
                    data.pop(key, None)
                else:
                    if key == "llm_url":
                        text = validate_endpoint_url(text)
                    data[key] = text
            elif isinstance(value, (int, float)):
                data[key] = value
        self.save(data)
        return data

    def resolve(self, env: dict[str, str] | None = None) -> dict[str, Any]:
        """Resolve effective credentials (desktop store overrides env fallback)."""
        source_env = os.environ if env is None else env
        saved = self.load()

        def pick(saved_key: str, env_key: str, default: str = "") -> tuple[str, str, str]:
            s = str(saved.get(saved_key) or "").strip()
            e = str(source_env.get(env_key) or "").strip()
            return (s or e or default), s, e

        gemini_key, g_s, g_e = pick("gemini_api_key", "GEMINI_API_KEY")
        llm_url, u_s, u_e = pick("llm_url", "NAIWA_LLM_URL")
        llm_key, k_s, k_e = pick("llm_key", "NAIWA_LLM_KEY")
        llm_model, _, _ = pick("llm_model", "NAIWA_LLM_MODEL", "gemini-3.1-flash-lite")
        tts_provider, _, _ = pick("tts_provider", "NAIWA_TTS")
        gemini_voice, _, _ = pick("gemini_voice", "NAIWA_VOICE")
        qwen_voice, _, _ = pick("qwen_voice", "NAIWA_QWEN_VOICE")
        raw_speed = saved.get("speed")
        speed = float(raw_speed) if isinstance(raw_speed, (int, float)) else None

        return {
            "gemini_api_key": gemini_key,
            "llm_url": llm_url,
            "llm_key": llm_key,
            "llm_model": llm_model,
            "tts_provider": tts_provider.lower() if tts_provider else None,
            "gemini_voice": gemini_voice or None,
            "qwen_voice": qwen_voice.lower() if qwen_voice else None,
            "speed": speed,
            "summary": {
                "geminiKeySet": bool(gemini_key),
                "geminiKeySource": _source(g_s, g_e),
                "geminiKeyHint": mask_key(gemini_key),
                "llmKeySet": bool(llm_key),
                "llmKeySource": _source(k_s, k_e),
                "llmKeyHint": mask_key(llm_key),
                "llmUrl": llm_url,
                "llmUrlSource": _source(u_s, u_e),
                "llmModel": llm_model,
                "stored": bool(saved),
            },
        }

    def public_summary(self, env: dict[str, str] | None = None) -> dict[str, Any]:
        return self.resolve(env=env)["summary"]
