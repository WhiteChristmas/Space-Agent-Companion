"""One runtime per PC. Models are shared, conversations and VAD are per socket."""
import os
import weakref

from agent import AgentSession
from jobs import CodexJobs
from brain import Brain
from memory import Memory
from proactive import ProactivePolicy
from task_journal import TaskJournal
from setup_models import FILES, ROOT, valid
from speech import Recognizer, Speaker
from workspace_tools import execute_tool, tool_declarations


MAX_MESSAGE_BYTES = 4 * 1024 * 1024


def load_recognizer():
    try:
        # Validate before entering native model loaders, which can abort on bad files.
        if all(valid(ROOT / name, digest) for name, (_, digest) in FILES.items()):
            return Recognizer()
        print("ASR unavailable. Run uv run python setup_models.py in bridge.", flush=True)
    except Exception as exc:
        print(f"ASR unavailable ({type(exc).__name__})", flush=True)
    return None


class AgentRuntime:
    def __init__(self, workspace, db, client, system, *, local_only=False,
                 llm_url=None, llm_key=None, llm_model=None,
                 tts_provider=None, gemini_voice=None, qwen_voice=None, speed=None):
        self.workspace = workspace
        self.system = system
        self.local_only = local_only
        self._sessions = weakref.WeakSet()
        self.jobs = CodexJobs()
        self.memory = Memory(db, workspace)
        self.journal = TaskJournal(db, workspace)
        self.proactive = ProactivePolicy(db, workspace)
        self.brain = None
        effective_url = (os.getenv("NAIWA_LLM_URL", "") if llm_url is None else llm_url).strip()
        if not local_only and (client or effective_url):
            self.brain = Brain(client, system, tool_declarations(),
                               endpoint=llm_url, api_key=llm_key, model=llm_model)
        self.speaker = Speaker(None if local_only else client)
        if tts_provider in ("off", "windows", "qwen", "cosy") or (tts_provider == "gemini" and not local_only and client):
            self.speaker.provider = tts_provider
        elif tts_provider == "gemini" and (local_only or not client):
            self.speaker.provider = "windows"
        if gemini_voice:
            self.speaker.gemini_voice = gemini_voice
        if qwen_voice:
            from local_voice import PRESETS
            if qwen_voice in PRESETS:
                self.speaker.preset = qwen_voice
        if isinstance(speed, (int, float)) and 0.8 <= float(speed) <= 1.5:
            self.speaker.speed = float(speed)
        self.recognizer = load_recognizer()

    def apply_credentials(self, *, client, llm_url, llm_key, llm_model):
        if self.local_only:
            return
        self.speaker.client = client
        if self.speaker.provider == "gemini" and client is None:
            self.speaker.provider = "windows"
        url = (llm_url or "").strip()
        if client or url:
            if self.brain is not None:
                self.brain.client = client
                self.brain.endpoint = url
                self.brain.api_key = llm_key
                self.brain.model = (llm_model or "").strip() or "gemini-3.1-flash-lite"
            else:
                self.brain = Brain(client, self.system, tool_declarations(),
                                   endpoint=url, api_key=llm_key, model=llm_model)
        else:
            self.brain = None
        for session in list(self._sessions):
            session.brain = self.brain

    def description(self):
        asr = "SenseVoice" if self.recognizer else "text only"
        model = self.brain.model if self.brain else "local commands"
        return f"Space Agent Companion: ASR={asr}, LLM={model}, TTS={self.speaker.provider}"

    def session(self, ws):
        session = AgentSession(ws, self.workspace, self.brain, self.speaker,
                               self.recognizer, self.memory, execute_tool, self.jobs,
                               journal=self.journal, proactive=self.proactive)
        self._sessions.add(session)
        return session
