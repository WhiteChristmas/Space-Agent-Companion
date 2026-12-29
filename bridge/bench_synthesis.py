"""Offline, synthesis-only test. No audio devices, user input, tools or cloud calls."""
import argparse
import asyncio
from collections import Counter
from contextlib import aclosing, redirect_stdout
import json
import sys
from time import perf_counter

import numpy as np

from speech import Speaker, trim_quiet_lead
from voice_bench import BENCHMARK_SENTENCES, percentile


async def measure(speaker, role, sentence, *, clock=perf_counter, recognizer=None):
    fallback = []
    speaker.on_fallback = fallback.append
    start = clock()
    first = None
    buffered_until = None
    blocks = 0
    gaps = []
    onset = last = None
    total = 0
    removed = 0
    pcm = bytearray()
    async with aclosing(speaker.neural(sentence, character=role)) as stream:
        async for block in stream:
            if not block:
                continue
            arrival = (clock() - start) * 1000
            if first is None:
                first = arrival
                original = len(block)
                block = trim_quiet_lead(block)
                removed = (original - len(block)) / 48
            # Simulate uninterrupted 24 kHz playback starting at the first
            # block. Surplus audio carries over, deficits reset the clock.
            if buffered_until is None:
                buffered_until = arrival
            elif arrival > buffered_until:
                gaps.append(arrival - buffered_until)
                buffered_until = arrival
            buffered_until += len(block) / 48
            blocks += 1
            if recognizer is not None:
                pcm.extend(block)
            samples = np.frombuffer(block, dtype="<i2")
            active = (samples > 180) | (samples < -180)
            if active.any():
                if onset is None:
                    onset = total + int(active.argmax())
                last = total + len(samples) - int(active[::-1].argmax())
            total += len(samples)
    engine = "windows_fallback" if fallback else "cosy"
    if onset is None:
        return {"engine": engine, "failure": "silent"}
    row = {"engine": engine, "first_ms": round(first, 2),
           "blocks": blocks, "gap_ms": round(sum(gaps), 2),
           "max_gap_ms": round(max(gaps, default=0), 2),
           "done_ms": round((clock() - start) * 1000, 2), "audio_ms": round(total / 24, 2),
           "trimmed_ms": round(removed, 2), "lead_ms": round(onset / 24, 2),
           "tail_ms": round((total - last) / 24, 2)}
    if recognizer is not None:
        signal = np.frombuffer(pcm, dtype="<i2").astype(float) / 32768
        samples = np.interp(np.arange(0, len(signal), 1.5), np.arange(len(signal)), signal)
        heard = recognizer.recognize(samples.astype(np.float32))
        def clean(text):
            return "".join(c for c in text if c.isalnum())
        row["exact_match"] = clean(heard) == clean(sentence)
    return row


def summarize(rows):
    report = {"source": "local_synthesis", "attempts": len(rows),
              "failures": dict(Counter(r["failure"] for r in rows if "failure" in r))}
    for engine in ("cosy", "windows_fallback"):
        valid = [r for r in rows if "failure" not in r and r["engine"] == engine]
        if valid:
            values = [r["first_ms"] for r in valid]
            report[engine] = dict(count=len(valid), median_ms=percentile(values, .5),
                                  p95_ms=percentile(values, .95))
            streamed = [r for r in valid if r.get("blocks", 0) > 1]
            if streamed:
                report[engine]["streaming"] = dict(
                    count=len(streamed), with_gaps=sum(r["gap_ms"] > 0 for r in streamed),
                    worst_gap_ms=max(r["max_gap_ms"] for r in streamed),
                    p95_total_gap_ms=percentile([r["gap_ms"] for r in streamed], .95))
            for field in ("lead_ms", "tail_ms", "trimmed_ms"):
                times = [r[field] for r in valid if field in r]
                if times:
                    report[engine][field] = dict(median=percentile(times, .5), p95=percentile(times, .95))
            checks = [r["exact_match"] for r in valid if "exact_match" in r]
            if checks:
                report[engine].update(checked=len(checks), matches=sum(checks))
    return report


async def main(verify=False):
    recognizer = None
    if verify:
        from speech import Recognizer
        with redirect_stdout(sys.stderr):
            recognizer = Recognizer()
    speaker = Speaker(None)
    speaker.provider = "cosy"
    speaker.gpu.diagnostics = verify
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
                            row = await measure(speaker, role, sentence, recognizer=recognizer)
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true", help="Check speech with local SenseVoice and show worker diagnostics")
    asyncio.run(main(parser.parse_args().verify))
