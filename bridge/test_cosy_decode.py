"""CPU tests for the guarded CosyVoice decode path, with no CUDA or weights."""
import os
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import numpy as np

from voice_worker import CosyDecodeGraph, enable_cosy_graph


class CosyDecodeTests(unittest.TestCase):
    def setUp(self):
        self.original = Mock(return_value="standard")
        self.encoder = SimpleNamespace(forward_one_step=self.original)

        def generate(prompt, sampling, min_len, max_len, uuid):
            yield self.encoder.forward_one_step(prompt, None)
            if uuid == "fail":
                raise RuntimeError("stream failed")

        self.lm = SimpleNamespace(llm=self.encoder, inference_wrapper=generate)
        self.model = SimpleNamespace(fp16=True, model=SimpleNamespace(llm=self.lm))
        self.graph = object.__new__(CosyDecodeGraph)
        self.graph.step = Mock(return_value="fast")

    def decode(self, prompt=24, maximum=1000, batch=1, name="session"):
        xs = SimpleNamespace(size=lambda dim: (batch, prompt)[dim])
        return self.lm.inference_wrapper(xs, 25, 1, maximum, name)

    def test_padded_or_oversized_requests_keep_the_original_path(self):
        self.graph.install(self.lm)
        limit = CosyDecodeGraph.capacity
        self.assertEqual(list(self.decode(prompt=limit - 1000, maximum=1000)), ["fast"])
        self.assertEqual(list(self.decode(prompt=limit - 999, maximum=1000)), ["standard"])
        self.assertEqual(list(self.decode(batch=2)), ["standard"])
        self.assertEqual(list(self.decode(prompt=24, maximum=limit - 23)), ["standard"])
        self.assertIs(self.encoder.forward_one_step, self.original)

    def test_interrupt_and_failure_restore_the_original_step(self):
        self.graph.install(self.lm)
        stream = self.decode()
        self.assertEqual(next(stream), "fast")
        stream.close()
        self.assertIs(self.encoder.forward_one_step, self.original)
        with self.assertRaisesRegex(RuntimeError, "stream failed"):
            list(self.decode(name="fail"))
        self.assertIs(self.encoder.forward_one_step, self.original)

    def test_disabled_or_failed_capture_does_not_modify_decoder(self):
        with patch("voice_worker.CosyDecodeGraph", side_effect=RuntimeError) as capture:
            with patch.dict(os.environ, NAIWA_COSY_GRAPH="0"):
                self.assertFalse(enable_cosy_graph(self.model, Mock()))
                capture.assert_not_called()
            with patch.dict(os.environ, NAIWA_COSY_GRAPH="1"):
                self.assertFalse(enable_cosy_graph(self.model, Mock()))
                capture.assert_called_once()
        self.assertEqual(list(self.decode()), ["standard"])

    def test_self_check_compares_hidden_dimension_at_both_positions(self):
        probe = Mock()
        probe.__getitem__ = Mock(return_value=probe)
        self.graph.model = Mock()
        self.graph.model.embed_tokens.weight = probe
        probe.float.return_value.unsqueeze.return_value = probe
        self.graph.model.return_value.last_hidden_state = probe
        self.graph.torch = Mock()
        compare = self.graph.torch.nn.functional.cosine_similarity
        for last in (1., .5, float("nan")):
            self.graph.step.side_effect = [(probe, 4), (probe, 5), (probe, 6)]
            compare.side_effect = [np.array([1.]), np.array([last])]
            if last == 1.:
                self.graph.verify()
            else:
                with self.assertRaises(ValueError):
                    self.graph.verify()
        self.assertEqual(compare.call_count, 6)
        self.assertTrue(all(c.kwargs["dim"] == -1 for c in compare.call_args_list))
