"""Measure local multi-part speech with the real playback clock and a silent sink."""
import asyncio
from contextlib import aclosing
import json
from time import perf_counter

import numpy as np

from speech import Speaker, play_reply
from voice_turns import synthesize_ahead


REPLY = ("今天我们一起去海边散步吧。出发之前，记得带上水和一把小雨伞。"
         "我们可以沿着海岸慢慢走，等太阳落山了再回家。")


async def measure(speaker, role, *, clock=perf_counter, play=play_reply):
    previous = None
    results = []
    async with aclosing(synthesize_ahead(speaker, REPLY, True, character=role)) as stream:
        async for part in stream:
            ready = clock()
            total = 0
            first = last = None

            async def sink(frame):
                nonlocal total, first, last
                samples = np.frombuffer(frame, dtype="<i2")
                active = (samples < -180) | (samples > 180)
                if active.any():
                    if first is None:
                        first = total + int(active.argmax())
                    last = total + len(samples) - int(active[::-1].argmax())
                total += len(samples)

            await play(part, sink, first_in_turn=previous is None)
            end = clock()
            if first is None:
                raise ValueError("Silent speech segment")
            if previous is not None:
                finished, tail = previous
                wait = (ready - finished) * 1000
                lead = first / 24
                results.append(dict(wait_ms=round(wait, 2), tail_ms=round(tail, 2),
                                    lead_ms=round(lead, 2), pause_ms=round(tail + wait + lead, 2)))
            previous = end, (total - last) / 24
    if not results:
        raise ValueError("Expected at least two speech segments")
    return results


class CosyOnly(Speaker):
    def neural(self, text, *, character="naiwa"):
        return super().neural(text, character=character, strict=True)


async def main():
    speaker = CosyOnly(None)
    speaker.provider = "cosy"
    try:
        speaker.gpu.configure("cosy")
        if not speaker.gpu.resident:
            raise RuntimeError("This benchmark requires NAIWA_KEEP_WARM=1")
        await asyncio.gather(*tuple(speaker.gpu.pending))
        for role in ("naiwa", "whale"):
            async with asyncio.timeout(120):
                rows = await measure(speaker, role)
            print(json.dumps(dict(role=role, transitions=rows)), flush=True)
    finally:
        await speaker.gpu.close()


if __name__ == "__main__":
    asyncio.run(main())
