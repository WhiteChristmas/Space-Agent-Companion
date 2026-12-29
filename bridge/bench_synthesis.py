"""Offline, synthesis-only test. No audio devices, user input, tools or cloud calls."""
import asyncio
from collections import Counter
from contextlib import aclosing, redirect_stdout
import json
import sys
from time import perf_counter

import numpy as np

from speech import Speaker, trim_quiet_lead
from voice_bench import BENCHMARK_SENTENCES, percentile


async def measure(speaker, role, sentence, *, clock=perf_counter):
    fallback = []
    speaker.on_fallback = fallback.append
    start = clock()
    first = None
    voiced = False
    duration = 0
    async with aclosing(speaker.neural(sentence, character=role)) as stream:
        async for block in stream:
            if first is None:
                first = (clock() - start) * 1000
                block = trim_quiet_lead(block)
            duration += len(block) / 48
            samples = np.frombuffer(block, dtype="<i2")
            voiced |= bool(np.any((samples > 180) | (samples < -180)))
    engine = "windows_fallback" if fallback else "cosy"
    if not voiced:
        return {"engine": engine, "failure": "silent"}
    return {"engine": engine, "first_ms": round(first, 2),
            "done_ms": round((clock() - start) * 1000, 2), "audio_ms": round(duration, 2)}


def summarize(rows):
    report = {"source": "local_synthesis", "attempts": len(rows),
              "failures": dict(Counter(r["failure"] for r in rows if "failure" in r))}
    for engine in ("cosy", "windows_fallback"):
        valid = [r for r in rows if "failure" not in r and r["engine"] == engine]
        if valid:
            values = [r["first_ms"] for r in valid]
            report[engine] = dict(count=len(valid), median_ms=percentile(values, .5),
                                  p95_ms=percentile(values, .95))
    return report


async def main():
    speaker = Speaker(None)
    speaker.provider = "cosy"
    try:
        start = perf_counter()
        speaker.gpu.configure("cosy")
        await asyncio.gather(*tuple(speaker.gpu.pending))
        if not speaker.gpu.process or speaker.gpu.process.returncode is not None:
            raise RuntimeError("CosyVoice warmup unavailable")
        print(json.dumps({"source": "local_synthesis", "warmup_ms": round((perf_counter()-start)*1000)}), flush=True)
        for role in ("naiwa", "whale", "dragon"):
            rows = []
            for number, sentence in enumerate(BENCHMARK_SENTENCES, 1):
                try:
                    async with asyncio.timeout(90):
                        # Keep fallback diagnostics outside the numeric JSONL stream.
                        with redirect_stdout(sys.stderr):
                            row = await measure(speaker, role, sentence)
                except TimeoutError:
                    row = {"failure": "timeout"}
                except Exception as exc:
                    row = {"failure": type(exc).__name__}
                rows.append(row)
                print(json.dumps(dict(source="local_synthesis", role=role, sentence=number, **row)), flush=True)
            print(json.dumps(dict(role=role, **summarize(rows))), flush=True)
    finally:
        await speaker.gpu.close()


if __name__ == "__main__":
    asyncio.run(main())
