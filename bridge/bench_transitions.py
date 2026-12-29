"""Measure local multi-part speech with the real playback clock and a silent sink."""
import argparse
import asyncio
from contextlib import aclosing
import json
from time import perf_counter

import numpy as np

from local_voice import LocalVoice
from speech import Speaker, play_reply
from voice_turns import _cosy_parts, synthesize_ahead


SENTENCES = ("今天我们一起去海边散步吧。", "出发之前，记得带上水和一把小雨伞。",
             "我们可以沿着海岸慢慢走，等太阳落山了再回家。")
REPLY = "".join(SENTENCES)


def layouts():
    first, second, third = SENTENCES
    return {"short": [first, second + third], "merged": [first + second, third], "split": list(SENTENCES)}


class TimedVoice(LocalVoice):
    """Observe the resident reader before playback drains its buffered frames."""
    def __init__(self, clock=perf_counter):
        super().__init__()
        self.clock = clock
        self.starts = []
        self.ends = []

    async def _frames(self, *args, **kwargs):
        first = True
        async with aclosing(super()._frames(*args, **kwargs)) as stream:
            async for block in stream:
                if first:
                    self.starts.append(self.clock())
                    first = False
                yield block
        self.ends.append(self.clock())

    def boundary(self, index, finished):
        done = self.ends[index]
        following = self.starts[index + 1]
        return dict(buffer_ms=round((finished - done) * 1000, 2),
                    next_ms=round((following - done) * 1000, 2),
                    margin_ms=round((finished - following) * 1000, 2))


async def measure(speaker, role, *, clock=perf_counter, play=play_reply, parts=None, timing=None):
    previous = None
    results = []
    reader = speaker.gpu
    if isinstance(reader, TimedVoice):
        reader.starts.clear()
        reader.ends.clear()
    source = (synthesize_ahead(speaker, REPLY, True, character=role) if parts is None
              else _cosy_parts(speaker, parts, {"character": role}))
    if timing is not None:
        start = clock()
    async with aclosing(source) as stream:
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
            if previous is None and timing is not None:
                timing["first_ms"] = round((ready - start) * 1000, 2)
                timing["onset_ms"] = round((ready - start) * 1000 + first / 24, 2)
            if previous is not None:
                finished, tail = previous
                wait = (ready - finished) * 1000
                lead = first / 24
                results.append(dict(wait_ms=round(wait, 2), tail_ms=round(tail, 2),
                                    lead_ms=round(lead, 2), pause_ms=round(tail + wait + lead, 2)))
                if isinstance(reader, TimedVoice):
                    results[-1].update(reader.boundary(len(results) - 1, finished))
            previous = end, (total - last) / 24
    if not results:
        raise ValueError("Expected at least two speech segments")
    return results


class CosyOnly(Speaker):
    def neural(self, text, *, character="naiwa"):
        return super().neural(text, character=character, strict=True)


async def compare(speaker, role):
    # Load the role's reference outside the timed runs.
    async for _ in speaker.neural("我们出发吧。", character=role):
        pass
    worker = speaker.gpu.process
    choices = layouts()
    for index, name in enumerate(("short", "merged", "split", "split", "merged", "short"), 1):
        timing = {}
        async with asyncio.timeout(120):
            rows = await measure(speaker, role, parts=choices[name], timing=timing)
        if speaker.gpu.process is not worker:
            raise RuntimeError("Voice worker restarted during comparison")
        print(json.dumps(dict(role=role, run=index, layout=name, transitions=rows, **timing)), flush=True)


async def main(compare_layouts=False):
    speaker = CosyOnly(None)
    speaker.gpu = TimedVoice()
    speaker.provider = "cosy"
    try:
        speaker.gpu.configure("cosy")
        if not speaker.gpu.resident:
            raise RuntimeError("This benchmark requires NAIWA_KEEP_WARM=1")
        await asyncio.gather(*tuple(speaker.gpu.pending))
        roles = ["naiwa", "whale"]
        from voice_worker import cosy_reference
        try:
            cosy_reference("dragon")
            roles.append("dragon")
        except (FileNotFoundError, ValueError):
            pass
        for role in roles:
            if compare_layouts:
                await compare(speaker, role)
                continue
            async with asyncio.timeout(120):
                rows = await measure(speaker, role)
            print(json.dumps(dict(role=role, transitions=rows)), flush=True)
    finally:
        await speaker.gpu.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compare", action="store_true", help="Compare two split points on one warm worker")
    asyncio.run(main(parser.parse_args().compare))
