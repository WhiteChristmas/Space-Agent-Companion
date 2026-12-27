"""Install optional GPU speech models outside the bridge environment on Windows."""
import argparse
import asyncio
from difflib import SequenceMatcher
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import time
from urllib.request import urlopen
import wave

from local_voice import ENGINES, PREVIEW, PYTHON, ROOT, LocalVoice
from speech import voice_profile

REFERENCE_LINES = {
    "whale": "我是鲸，是海洋哺乳动物，才不是什么大肥鱼！咕噜，今天也要认真干活，顺便吃一大碗热乎白米饭。",
    "dragon": "哼，这点难题对本龙来说小菜一碟，先把关键步骤拆清楚再动手吧。",
}

HERE = Path(__file__).resolve().parent
COSY_COMMIT = "06becc8476ae40d1cb9afe8143e7311e650a301c"


def digest(path):
    if path.is_file():
        with path.open("rb") as file:
            return hashlib.file_digest(file, "sha256").hexdigest()


def weights(engine, source):
    cfg = json.loads((HERE / "voice_models.json").read_text())[engine]
    repo = cfg["repo"]
    root = ROOT / repo.split("/")[0]
    base = (f"https://modelscope.cn/models/{repo}/resolve/master" if source == "modelscope"
            else f"https://huggingface.co/{repo}/resolve/{cfg['revision']}")
    for name, expected in cfg["files"].items():
        target = root / name
        if digest(target) == expected:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_suffix(target.suffix + ".part")
        print("Downloading", name, flush=True)
        with urlopen(f"{base}/{name}", timeout=120) as response, temp.open("wb") as file:
            shutil.copyfileobj(response, file, 1024 * 1024)
        if digest(temp) != expected:
            raise ValueError("Checksum mismatch for " + name)
        temp.replace(target)


def install(engines, source):
    ROOT.mkdir(parents=True, exist_ok=True)
    if not PYTHON.is_file():
        subprocess.run(["uv", "venv", "--python", "3.11", PYTHON.parents[1]], check=True)
    pip = ["uv", "pip", "install", "--python", PYTHON]
    subprocess.run([*pip, "torch==2.8.0+cu128", "torchaudio==2.8.0+cu128",
                    "--index", "https://download.pytorch.org/whl/cu128"], check=True)
    subprocess.run([*pip, "-r", HERE / "voice_requirements.txt"], check=True)
    if "cosy" in engines:
        # CosyVoice's cached attention mask expects the upstream Transformers release.
        subprocess.run([*pip, "--no-deps", "--target", ROOT / "cosy-deps",
                        "transformers==4.51.3", "tokenizers==0.21.4"], check=True)
        repo = ROOT / "CosyVoice"
        if not repo.exists():
            subprocess.run(["git", "clone", "--no-checkout", "https://github.com/FunAudioLLM/CosyVoice.git", repo], check=True)
            subprocess.run(["git", "checkout", "--detach", COSY_COMMIT], cwd=repo, check=True)
        if subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip() != COSY_COMMIT:
            raise RuntimeError("Unexpected CosyVoice source revision")
        subprocess.run(["git", "submodule", "update", "--init", "--recursive"], cwd=repo, check=True)
    for engine in engines:
        weights(engine, source)


def verify_line(pcm, recognizer):
    import numpy as np
    signal = np.frombuffer(pcm, dtype="<i2") / 32768
    samples = np.interp(np.arange(0, len(signal), 1.5), np.arange(len(signal)), signal)
    heard = recognizer.recognize(samples.astype(np.float32))
    clean = lambda text: "".join(c for c in text if c.isalnum())
    score = SequenceMatcher(None, clean(PREVIEW), clean(heard)).ratio()
    if score < .75:
        raise ValueError(f"Speech check failed ({score:.0%} match)")
    print(f"SenseVoice match: {score:.0%}", flush=True)


async def benchmark(engine, repeats, recognizer):
    marker = ROOT / (engine + ".ready")
    marker.unlink(missing_ok=True)
    worker = LocalVoice(checking=True)
    print("Checking", engine, flush=True)
    try:
        for index in range(repeats):
            chunks = []
            start = time.monotonic()
            async for chunk in worker.chunks(engine, PREVIEW):
                if not chunks:
                    first = time.monotonic() - start
                chunks.append(chunk)
            elapsed = time.monotonic() - start
            pcm = b"".join(chunks)
            if not any(pcm) or len(pcm) < 24000:
                raise ValueError("No usable audio")
            verify_line(pcm, recognizer)
            print(f"{engine} #{index+1} first={first:.2f}s total={elapsed:.2f}s "
                  f"audio={len(pcm)/48000:.2f}s peak={worker.peak_mib}MiB chunks={len(chunks)}", flush=True)
            with wave.open(str(ROOT / (engine + "-preview.wav")), "wb") as file:
                file.setparams((1, 2, 24000, 0, "NONE", ""))
                file.writeframes(pcm)
        marker.touch()
    finally:
        await worker.close()


async def seed_reference(role, recognizer=None):
    if role not in REFERENCE_LINES:
        raise ValueError(f"Unsupported reference role: {role}")
    text = REFERENCE_LINES[role]
    preset = voice_profile(role)["qwen"]
    worker = LocalVoice()
    try:
        chunks = [chunk async for chunk in worker.chunks("qwen", text, preset)]
    finally:
        await worker.close()
    pcm = b"".join(chunks)
    if not any(pcm) or len(pcm) < 24000:
        raise ValueError(f"No usable reference audio generated for {role}")
    if recognizer is not None:
        import numpy as np
        signal = np.frombuffer(pcm, dtype="<i2") / 32768
        samples = np.interp(np.arange(0, len(signal), 1.5), np.arange(len(signal)), signal)
        heard = recognizer.recognize(samples.astype(np.float32))
        clean = lambda s: "".join(c for c in s if c.isalnum())
        score = SequenceMatcher(None, clean(text), clean(heard)).ratio()
        print(f"{role} reference SenseVoice match: {score:.0%}", flush=True)
        if score < .65:
            raise ValueError(f"Reference speech check failed ({score:.0%} match)")
    wav_path = ROOT / f"reference-{role}.wav"
    txt_path = ROOT / f"reference-{role}.txt"
    wav_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(wav_path), "wb") as file:
        file.setparams((1, 2, 24000, 0, "NONE", ""))
        file.writeframes(pcm)
    txt_path.write_text(text, encoding="utf-8")
    print(f"Wrote {wav_path.name} ({len(pcm)/48000:.2f}s) using qwen preset '{preset}'", flush=True)
    return wav_path, txt_path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("engines", nargs="*", help=f"Voice engines ({', '.join(ENGINES)})")
    parser.add_argument("--source", choices=("huggingface", "modelscope"), default="huggingface")
    parser.add_argument("--check-only", action="store_true")
    parser.add_argument("--seed-reference", choices=tuple(REFERENCE_LINES), nargs="+",
                        help="Generate local CosyVoice reference WAV/TXT via installed Qwen3-TTS")
    args = parser.parse_args()
    invalid = [name for name in args.engines if name not in ENGINES]
    if invalid:
        parser.error(f"invalid engine choice(s): {', '.join(invalid)} (choose from {', '.join(ENGINES)})")
    if not args.engines and not args.seed_reference:
        parser.error("Specify one or more engines or --seed-reference")
    from runtime import load_recognizer
    recognizer = load_recognizer()
    if not recognizer and args.engines:
        raise SystemExit("Run bridge/setup_models.py first for local speech verification.")
    if args.engines and not args.check_only:
        install(args.engines, args.source)
    failed = []
    for name in args.engines:
        try:
            asyncio.run(benchmark(name, 2, recognizer))
        except Exception as exc:
            print(f"Check failed for {name}: {exc}", flush=True)
            failed.append(name)
    for role in args.seed_reference or ():
        try:
            asyncio.run(seed_reference(role, recognizer))
        except Exception as exc:
            print(f"Reference seed failed for {role}: {exc}", flush=True)
            failed.append(f"ref:{role}")
    if failed:
        raise SystemExit("Unavailable: " + ", ".join(failed))
