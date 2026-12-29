"""Bounded, one-model-at-a-time local speech. No network endpoints."""
import asyncio
import json
import os
from pathlib import Path
import subprocess
from commands import NAIWA_INTRO

ROOT = Path(__file__).resolve().parent / "models" / "voices"
PYTHON = ROOT / "env" / "Scripts" / "python.exe"
WORKER = Path(__file__).with_name("voice_worker.py")
ENGINES = ("qwen", "cosy")
PRESETS = ("vivian", "serena", "uncle_fu", "ryan", "aiden", "ono_anna", "sohee", "eric", "dylan")
MAX_BYTES = 48000 * 120
PREVIEW = "你好呀，我是奶蛙。今天想一起做点什么？"


def installed(engine):
    if engine not in ENGINES or not PYTHON.is_file() or not (ROOT / (engine + ".ready")).is_file():
        return False
    weights = "Qwen/model.safetensors" if engine == "qwen" else "FunAudioLLM/llm.pt"
    return (ROOT / weights).is_file()


class LocalVoice:
    def __init__(self, *, checking=False):
        self.checking = checking
        self.diagnostics = False
        self.lock = asyncio.Lock()
        self.process = self.engine = self.idle = None
        self.peak_mib = None
        self.resident = False
        self.intro = None
        self.pending = set()
        self.request_seq = 0

    def _track(self, coro):
        task = asyncio.create_task(coro)
        self.pending.add(task)
        task.add_done_callback(self.pending.discard)
        return task

    def configure(self, provider):
        keep = provider == "cosy" and os.getenv("NAIWA_KEEP_WARM", "1") != "0"
        if keep == self.resident:
            return
        self.resident = keep
        self._track(self._prepare())

    async def _prepare(self):
        if not self.resident:
            async with self.lock:
                if not self.resident and self.engine == "cosy":
                    await self._stop()
            return
        try:
            # Reuse only this fixed greeting. Never cache conversation text.
            pcm = b"".join([block async for block in self._frames("cosy", NAIWA_INTRO, "naiwa")])
            if self.resident and 48000 // 2 <= len(pcm) <= 48000 * 5:
                self.intro = pcm
        except Exception as exc:
            print(f"CosyVoice warmup failed ({type(exc).__name__})", flush=True)

    async def close(self):
        self.resident = False
        tasks = list(self.pending)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await self._stop()

    async def _stop(self):
        self.intro = None
        if self.idle:
            self.idle.cancel()
            self.idle = None
        proc, self.process = self.process, None
        self.engine = None
        if proc:
            if proc.returncode is None:
                try:
                    proc.kill()
                except ProcessLookupError:
                    pass
            # A paused stdout transport can otherwise keep wait() pending on cancellation.
            while await proc.stdout.read(65536):
                pass
            await proc.wait()

    async def _open(self, engine):
        if not self.checking and not installed(engine):
            raise RuntimeError("Local voice not installed")
        if self.idle:
            self.idle.cancel()
            self.idle = None
        if self.engine == engine and self.process.returncode is None:
            return self.process
        await self._stop()
        env = {k: v for k, v in os.environ.items() if k.upper() in {
            "SYSTEMROOT", "WINDIR", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP",
            "PATH", "PATHEXT", "CUDA_PATH", "COMSPEC", "PROGRAMFILES", "PROGRAMDATA"}}
        env.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", TRANSFORMERS_OFFLINE="1",
                   TOKENIZERS_PARALLELISM="false")
        if engine == "cosy":
            for key in ("NAIWA_COSY_COMPACT", "NAIWA_COSY_GRAPH"):
                if os.getenv(key) == "0":
                    env[key] = "0"
        self.process = await asyncio.create_subprocess_exec(
            str(PYTHON), "-I", "-X", "utf8", str(WORKER), engine, cwd=ROOT, env=env,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=None if self.checking or self.diagnostics else asyncio.subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        self.engine = engine
        return self.process

    def chunks(self, engine, text, preset=None):
        if preset is None:
            preset = "naiwa" if engine == "cosy" else "vivian"
        if engine == "cosy" and self.resident:
            return self._buffered(text, preset)
        return self._frames(engine, text, preset)

    async def _buffered(self, text, preset):
        if preset == "naiwa" and text == NAIWA_INTRO and self.intro and self.resident:
            yield self.intro
            return
        # Each request has its own bounded-by-MAX_BYTES stream. A detached
        # reader must finish the frame trailer before the next writer starts.
        queue = asyncio.Queue()
        self.request_seq += 1
        request_id = self.request_seq
        started = asyncio.Event()
        abandoned = asyncio.Event()

        async def read():
            try:
                async for data in self._frames("cosy", text, preset, started, request_id, abandoned):
                    if not abandoned.is_set():
                        queue.put_nowait(data)
            except Exception as exc:
                queue.put_nowait(exc)
            finally:
                queue.put_nowait(None)

        task = self._track(read())
        try:
            while (part := await queue.get()) is not None:
                if isinstance(part, Exception):
                    raise part
                yield part
        finally:
            if not started.is_set():
                task.cancel()  # No request sent. Don't synthesize an abandoned turn.
            elif not task.done():
                abandoned.set()
                if self.process and self.process.returncode is None:
                    try:
                        self.process.stdin.write(json.dumps({"cancel": request_id}).encode() + b"\n")
                    except (OSError, RuntimeError):
                        # The reader owns teardown if the worker has already exited.
                        pass
                deadline = asyncio.get_running_loop().call_later(10, task.cancel)
                task.add_done_callback(lambda _: deadline.cancel())

    async def _frames(self, engine, text, preset, started=None, request_id=None, abandoned=None):
        valid = ("naiwa", "whale", "dragon") if engine == "cosy" else PRESETS
        if engine not in ENGINES or preset not in valid or not 0 < len(text) <= 500:
            raise ValueError("Invalid synthesis request")
        async with self.lock:
            self.peak_mib = None
            complete = False
            try:
                proc = await self._open(engine)
                if started is not None:
                    started.set()
                request = dict(text=text, preset=preset)
                if request_id is not None:
                    request["id"] = request_id
                proc.stdin.write(json.dumps(request).encode() + b"\n")
                await proc.stdin.drain()
                total = 0
                while True:
                    async with asyncio.timeout(90 if not total else 30):
                        size = int.from_bytes(await proc.stdout.readexactly(4), "little")
                        if not size:
                            if not total and not (abandoned and abandoned.is_set()):
                                raise ValueError("Empty speech")
                            self.peak_mib = int.from_bytes(await proc.stdout.readexactly(4), "little")
                            complete = True
                            break
                        total += size
                        if size % 2 or total > MAX_BYTES:
                            raise ValueError("Invalid PCM frame")
                        data = await proc.stdout.readexactly(size)
                    yield data
            finally:
                if not complete:
                    # A cancelled request must never leak stale audio into another turn.
                    await self._stop()
                elif engine != "cosy" or not self.resident:
                    self.idle = asyncio.get_running_loop().call_later(180, self._expire)

    def _expire(self):
        if not self.lock.locked():
            asyncio.create_task(self._release_idle())

    async def _release_idle(self):
        if not self.lock.locked() and self.idle and self.idle.when() <= asyncio.get_running_loop().time():
            await self._stop()
