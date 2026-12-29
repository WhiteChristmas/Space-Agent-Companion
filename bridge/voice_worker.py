"""Offline GPU worker. Only the parent owns the model selection and the IPC pipes."""
import json
import os
from pathlib import Path
import queue
import sys
import threading

ROOT = Path(__file__).resolve().parent / "models" / "voices"
SIGNATURE = ROOT.parents[2] / "app/src/main/assets/naiwa-gaga.wav"


def cosy_reference(role):
    # Fixed paths only. A missing optional pair must never inherit Naiwa's voice.
    if role not in ("naiwa", "whale", "dragon"):
        raise ValueError("Unknown reference role")
    ref = ROOT / ("reference.wav" if role == "naiwa" else f"reference-{role}.wav")
    if role == "naiwa" and not ref.is_file():
        return SIGNATURE, "嘎嘎滴辣虾！"
    if not ref.is_file():
        raise FileNotFoundError("Missing character reference")
    transcript = ref.with_suffix(".txt").read_text(encoding="utf-8-sig").strip()
    if not transcript:
        raise ValueError("Missing reference transcript")
    return ref, transcript


def cosy_generator(model):
    loaded = set()
    initial_hop = model.model.token_hop_len

    def generate(text, role):
        if role not in loaded:
            ref, transcript = cosy_reference(role)
            model.add_zero_shot_spk("You are a helpful assistant.<|endofprompt|>" + transcript,
                                    str(ref), role)
            loaded.add(role)
        model.model.token_hop_len = initial_hop
        for item in model.inference_zero_shot(text, "", "", zero_shot_spk_id=role, stream=True):
            yield item["tts_speech"].flatten().cpu().float().numpy(), model.sample_rate

    return generate


def compact_cosy_weights(model, torch):
    """Keep only the speech LM's autocast projections resident in FP16."""
    if not model.fp16 or os.getenv("NAIWA_COSY_COMPACT", "1") == "0":
        return
    # Preserve embedding, rotary, normalization, flow and vocoder precision.
    backbone = model.model.llm.llm
    for layer in backbone.modules():
        if isinstance(layer, torch.nn.Linear):
            layer.half()
    torch.cuda.empty_cache()


class CosyDecodeGraph:
    """Replay the pinned Qwen2 backbone's single-token step on one serial worker."""
    capacity = 1024

    def __init__(self, encoder, torch):
        from transformers import StaticCache

        self.torch = torch
        self.model = encoder.model.model
        config = self.model.config
        if config.model_type != "qwen2" or config._attn_implementation != "sdpa":
            raise ValueError("Unsupported speech backbone")
        device = self.model.device
        self.cache = StaticCache(config, 1, self.capacity, device, torch.float16)
        self.input = torch.zeros((1, 1, config.hidden_size), device=device)
        self.position = torch.zeros(1, dtype=torch.long, device=device)
        self.graph = torch.cuda.CUDAGraph()
        stream = torch.cuda.Stream()
        stream.wait_stream(torch.cuda.current_stream())
        with torch.cuda.stream(stream), torch.inference_mode(), torch.autocast(
            "cuda", dtype=torch.float16, cache_enabled=False
        ):
            for _ in range(3):
                self.forward(self.input, self.position)
            with torch.cuda.graph(self.graph, stream=stream):
                self.output = self.forward(self.input, self.position)
            self.verify()
        torch.cuda.current_stream().wait_stream(stream)

    def forward(self, xs, positions):
        # CosyVoice consumes only the hidden state, never the text vocabulary logits.
        return self.model(inputs_embeds=xs, cache_position=positions, past_key_values=self.cache,
                          use_cache=True, return_dict=True).last_hidden_state

    def step(self, xs, masks, cache=None):
        if cache is None:
            self.cache.reset()
            length = xs.size(1)
            return self.forward(xs, self.torch.arange(length, device=xs.device)), length
        self.position.fill_(cache)
        self.input.copy_(xs)
        self.graph.replay()
        return self.output, cache + 1

    def verify(self):
        # Exercise two successive positions against uncached causal inference.
        probe = self.model.embed_tokens.weight[:6].float().unsqueeze(0)
        expected = self.model(inputs_embeds=probe, use_cache=False).last_hidden_state
        _, pos = self.step(probe[:, :4], None)
        for i in (4, 5):
            actual, pos = self.step(probe[:, i:i+1], None, pos)
            similarity = self.torch.nn.functional.cosine_similarity(
                actual.float(), expected[:, i:i+1].float(), dim=-1)
            if not similarity.item() > .999:
                raise ValueError("Speech decoder verification failed")

    def install(self, lm):
        original = lm.inference_wrapper
        encoder = lm.llm
        default_step = encoder.forward_one_step

        def decode(lm_input, sampling, min_len, max_len, uuid):
            # Include the reference, prompt and worst-case generation in the bound.
            if lm_input.size(0) != 1 or lm_input.size(1) + max_len > self.capacity:
                print("CosyVoice standard decoding for request outside graph limits", file=sys.stderr, flush=True)
                yield from original(lm_input, sampling, min_len, max_len, uuid)
                return
            encoder.forward_one_step = self.step
            try:
                yield from original(lm_input, sampling, min_len, max_len, uuid)
            finally:
                encoder.forward_one_step = default_step

        lm.inference_wrapper = decode


def enable_cosy_graph(model, torch):
    if not model.fp16 or os.getenv("NAIWA_COSY_GRAPH", "1") == "0":
        return False
    try:
        lm = model.model.llm
        CosyDecodeGraph(lm.llm, torch).install(lm)
        return True
    except Exception as exc:
        print(f"CosyVoice using standard decoding ({type(exc).__name__})", file=sys.stderr, flush=True)
        return False


def read_requests(lines, requests):
    """The parent serializes requests, but a cancel can arrive during inference."""
    active_id = cancelled = None
    try:
        for line in lines:
            request = json.loads(line)
            if "cancel" in request:
                if cancelled is not None and active_id is not None and request["cancel"] == active_id:
                    cancelled.set()
                continue
            active_id = request.get("id")
            cancelled = threading.Event()
            requests.put((request, cancelled))
    finally:
        requests.put(None)


def interruptible_cosy(backend, torch, cancelled):
    """Let the pinned CosyVoice producer finish normally and release its per-turn state."""
    infer = backend.llm.inference
    render = backend.token2wav

    def tokens(*args, **kwargs):
        if not cancelled():
            for token in infer(*args, **kwargs):
                if cancelled():
                    break
                yield token

    def audio(*args, **kwargs):
        if cancelled():
            # The upstream finalizer always renders once, even for zero tokens.
            # Its RTF calculation requires a nonzero length. Never send this sample.
            return torch.zeros(1, 1)
        return render(*args, **kwargs)

    backend.llm.inference = tokens
    backend.token2wav = audio


def load(engine, cancelled=lambda: False):
    import torch
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA unavailable")
    torch.set_num_threads(4)
    if engine == "qwen":
        from qwen_tts import Qwen3TTSModel
        model = Qwen3TTSModel.from_pretrained(
            str(ROOT / "Qwen"), device_map="cuda:0", dtype=torch.bfloat16,
            attn_implementation="sdpa", local_files_only=True)

        def generate(text, preset):
            waves, rate = model.generate_custom_voice(
                text=text, language="Chinese", speaker=preset,
                max_new_tokens=min(1200, 64 + 12 * len(text)))
            yield waves[0], rate

    elif engine == "cosy":
        sys.path[:0] = [str(ROOT / "cosy-deps"), str(ROOT / "CosyVoice"),
                        str(ROOT / "CosyVoice/third_party/Matcha-TTS")]
        from cosyvoice.cli.cosyvoice import CosyVoice3
        model = CosyVoice3(str(ROOT / "FunAudioLLM"), fp16=True)
        compact_cosy_weights(model, torch)
        if enable_cosy_graph(model, torch):
            print("CosyVoice CUDA graph verified", file=sys.stderr, flush=True)
        interruptible_cosy(model.model, torch, cancelled)
        generate = cosy_generator(model)
    else:
        raise ValueError("Unknown engine")
    return generate


def main():
    # Keep native libraries' console output off the binary protocol.
    pipe = os.fdopen(os.dup(sys.stdout.fileno()), "wb")
    os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
    import numpy as np
    import torch
    cancelled = threading.Event()
    generate = load(sys.argv[1], lambda: cancelled.is_set())
    requests = queue.Queue()
    threading.Thread(target=read_requests, args=(sys.stdin.buffer, requests), daemon=True).start()
    while (item := requests.get()) is not None:
        request, cancelled = item
        torch.cuda.reset_peak_memory_stats()
        blocks = () if cancelled.is_set() else generate(request["text"], request["preset"])
        for samples, rate in blocks:
            if cancelled.is_set():
                continue  # Drain the model's cleanup path without emitting stale PCM.
            if rate != 24000 or not np.isfinite(samples).all():
                raise ValueError("Invalid audio")
            if not len(samples):
                continue
            pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
            pipe.write(len(pcm).to_bytes(4, "little"))
            pipe.write(pcm)
            pipe.flush()
        pipe.write(bytes(4))
        pipe.write((torch.cuda.max_memory_allocated() // 1048576).to_bytes(4, "little"))
        pipe.flush()


if __name__ == "__main__":
    main()
