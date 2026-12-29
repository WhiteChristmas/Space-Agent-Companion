"""Acceptance reports use synthetic fixtures only. No device or real logs."""
import unittest

from acceptance import CHECKS, METRICS, OPTIONS, render, template


def warm_events():
    for number in range(1, 21):
        common = dict(connectionId="private-host", turnId=number)
        yield dict(type="sample", mode="warm", sentence=number, **common)
        yield dict(type="timing", audioSource="audio_track", endpoint=100, asr=300,
                   firstSentence=500, synthesis=400, send=20, playback=100, receiveMs=5,
                   writeMs=30, text="private-conversation", **common)


class AcceptanceTests(unittest.TestCase):
    def setUp(self):
        self.record = template()

    def test_empty_record_cannot_pass(self):
        report = render(self.record, [])
        self.assertIn("热启动中位数 ≤ 3 秒 · 待验", report)
        self.assertIn("| 冷启动 | 0 | 20 | 0 | 待验", report)
        for item in CHECKS:
            self.assertIn("待验 · " + item, report)

    def test_summary_excludes_identifiers_and_unreviewed_input(self):
        self.record["备注"] = "private-local"
        events = list(warm_events())
        text = render(self.record, events)
        self.assertNotIn("private", text)
        self.assertIn("| 热启动 | 20 | 0 | 0 | 1420.0 | 1420.0 | 5.0 | 100.0 |", text)
        self.assertIn("| 热启动 | 100.0 / 100.0 | 300.0 / 300.0 | 500.0 / 500.0 | "
                      "400.0 / 400.0 | 20.0 / 20.0 | 100.0 / 100.0 |", text)
        self.assertIn("热启动中位数 ≤ 3 秒 · 待验", text)
        events.pop()
        self.assertIn("热启动第 20 句 · 缺少播放回执", render(self.record, events))

    def test_goal_requires_confirmed_environment_without_fallback(self):
        self.record.update({key: values[0] for key, values in OPTIONS.items()})
        self.record["系统版本"] = "6.0"
        self.record["体验"][CHECKS[0]] = "通过"
        events = list(warm_events())
        self.assertIn("热启动中位数 ≤ 3 秒 · 待验", render(self.record, events))
        self.record["发生回退"] = "否"
        self.assertIn("热启动中位数 ≤ 3 秒 · 达到", render(self.record, events))
        self.assertIn("热启动中位数 ≤ 3 秒 · 待验", render(self.record, events[:-1]))
        for event in events[1::2]:
            event["synthesis"] = 3500
        self.assertIn("热启动中位数 ≤ 3 秒 · 未达到", render(self.record, events))

    def test_reject_synthetic_unstructured_and_invalid_metrics(self):
        with self.assertRaises(ValueError):
            render(self.record, [{"source": "synthetic"}])
        with self.assertRaises(ValueError):
            render(self.record, [{"source": "local_synthesis"}])
        for key, value in [("设备型号", "private-host"), ("系统版本", "email@example.com"),
                           (METRICS[0], float("nan")), (METRICS[1], True), ("提交", "private-token")]:
            with self.subTest(field=key), self.assertRaises(ValueError):
                render(self.record | {key: value}, [])
