"""Local CosyVoice interruption probe. No audio devices, network or saved recordings."""
import asyncio
import json
from contextlib import aclosing

from local_voice import LocalVoice


OLD = "今天我们一起去海边散步，然后到小镇上喝杯热饮，看一看傍晚的夕阳。"
NEXT = "请把蓝色的书放在桌子上。"


async def interrupt(gpu, before_first, delay):
    loop = asyncio.get_running_loop()
    async with aclosing(gpu.chunks("cosy", OLD)) as stream:
        if before_first:
            first = asyncio.create_task(anext(stream))
            try:
                await asyncio.sleep(delay)
                if first.done():
                    await first
                    raise RuntimeError("First block arrived before the requested interruption")
            finally:
                start = loop.time()
                first.cancel()
                await asyncio.gather(first, return_exceptions=True)
        else:
            await anext(stream)
            start = loop.time()
    return start


async def measure(gpu, mode, *, delay=0.4):
    """Measure a fresh reply after one or two interruptions on the same worker."""
    loop = asyncio.get_running_loop()
    worker = gpu.process
    if worker is None or worker.returncode is not None:
        raise RuntimeError("Warm worker unavailable")
    if mode == "double":
        await interrupt(gpu, False, delay)
    start = await interrupt(gpu, mode != "after_first", delay)
    # No other clients share this instance. All outstanding jobs are old turns.
    await asyncio.gather(*tuple(gpu.pending), return_exceptions=True)
    drained = loop.time()
    if gpu.process is not worker or worker.returncode is not None:
        raise RuntimeError("Interruption lost the warm worker")
    pcm = bytearray()
    async with aclosing(gpu.chunks("cosy", NEXT)) as stream:
        pcm.extend(await anext(stream))
        first = loop.time()
        async for chunk in stream:
            pcm.extend(chunk)
    if gpu.process is not worker or worker.returncode is not None:
        raise RuntimeError("Worker changed during recovery")
    return dict(mode=mode, release_ms=round((drained-start)*1000),
                next_first_ms=round((first-start)*1000), audio_ms=round(len(pcm)/48)), pcm


async def main():
    import numpy as np
    from speech import Recognizer

    recognizer = Recognizer()
    gpu = LocalVoice()
    try:
        gpu.configure("cosy")
        await asyncio.gather(*tuple(gpu.pending))
        for mode in ("after_first", "before_first", "double"):
            async with asyncio.timeout(90):
                stats, pcm = await measure(gpu, mode)
            signal = np.frombuffer(pcm, dtype="<i2").astype(float) / 32768
            samples = np.interp(np.arange(0, len(signal), 1.5), np.arange(len(signal)), signal)
            heard = recognizer.recognize(samples.astype(np.float32))
            stats["exact_match"] = "".join(c for c in heard if c.isalnum()) == NEXT.rstrip("。")
            print(json.dumps(stats), flush=True)
    finally:
        await gpu.close()


if __name__ == "__main__":
    asyncio.run(main())
