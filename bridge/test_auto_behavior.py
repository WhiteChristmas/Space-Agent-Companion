"""Unit tests for anti-repetition automatic behavior selection (A2)."""

import unittest

from auto_behavior import AutoBehaviorSelector


class AutoBehaviorTests(unittest.TestCase):
    def test_anti_repetition_rotates_gestures_across_turns(self):
        selector = AutoBehaviorSelector("naiwa", has_motion=True)
        picks = [selector.select(tone="cheer", activity="speaking").gesture for _ in range(4)]
        self.assertTrue(all(p is not None for p in picks))
        self.assertEqual(len(set(picks)), 4)

        # Even with a repeated preferred hint, consecutive turns avoid back-to-back repeats.
        sel2 = AutoBehaviorSelector("whale", has_motion=True)
        first = sel2.select(tone="warm", preferred="hug").gesture
        second = sel2.select(tone="warm", preferred="hug").gesture
        self.assertEqual(first, "hug")
        self.assertNotEqual(first, second)

    def test_task_outcome_selection_and_hints(self):
        selector = AutoBehaviorSelector("naiwa", has_motion=True)
        done = selector.select(task_status="done")
        err = selector.select(task_status="error")
        awaiting = selector.select(task_status="awaiting_approval")
        cancelled = selector.select(task_status="cancelled")

        self.assertEqual(done.mood, "happy")
        self.assertEqual(err.mood, "error")
        self.assertEqual(awaiting.mood, "thinking")
        self.assertEqual(cancelled.mood, "idle")
        self.assertTrue(done.subtitle_hint)
        self.assertTrue(err.subtitle_hint)
        self.assertIsNotNone(done.gesture)
        self.assertIsNotNone(err.gesture)

    def test_task_and_interrupt_honor_available_clips_and_reload(self):
        selector = AutoBehaviorSelector("dragon")
        selector.set_clips(frozenset({"nod", "proud"}))
        self.assertEqual("proud", selector.select(task_status="done").gesture)
        self.assertIsNone(selector.select(task_status="error").gesture)
        self.assertIsNone(selector.on_interrupt().gesture)
        selector.set_clips(frozenset())
        self.assertFalse(selector.has_motion)
        self.assertIsNone(selector.select(task_status="done").gesture)
        selector.set_clips(frozenset({"listen"}))
        self.assertEqual("listen", selector.on_interrupt().gesture)

    def test_interrupt_returns_listen_and_resets_window(self):
        selector = AutoBehaviorSelector("naiwa", has_motion=True)
        selector.select(tone="warm", preferred="hug")
        interrupted = selector.on_interrupt()
        self.assertEqual(interrupted.mood, "listening")
        self.assertEqual(interrupted.gesture, "listen")
        self.assertEqual(len(selector.recent), 0)

    def test_static_character_never_emits_gesture_but_keeps_mood_and_hints(self):
        dragon = AutoBehaviorSelector("dragon")
        self.assertFalse(dragon.has_motion)

        for status in ("done", "error", "cancelled", "awaiting_approval"):
            choice = dragon.select(task_status=status, preferred="wave")
            self.assertIsNone(choice.gesture)
            self.assertTrue(choice.mood)
            self.assertTrue(choice.subtitle_hint)

        interrupted = dragon.on_interrupt()
        self.assertIsNone(interrupted.gesture)
        self.assertEqual(interrupted.mood, "listening")

        # Switching from animated to static clears motion and never leaks gestures.
        dragon.set_character("whale", has_motion=False)
        self.assertIsNone(dragon.select(tone="cheer", preferred="cheer").gesture)

    def test_switching_from_animated_whale_to_static_dragon_never_inherits_actions(self):
        selector = AutoBehaviorSelector("whale", has_motion=True)
        w = selector.select(tone="cheer", preferred="cheer")
        self.assertEqual("cheer", w.gesture)
        self.assertTrue(selector.recent)

        # Switch to static dragon (clips=[]): history cleared, zero gestures, moods/hints preserved.
        selector.set_character("dragon")
        selector.set_clips(frozenset())
        self.assertFalse(selector.has_motion)
        self.assertEqual(0, len(selector.recent))
        thinking = selector.select(activity="thinking")
        speaking = selector.select(tone="warm", activity="speaking", preferred="hug")
        interrupted = selector.on_interrupt()
        self.assertIsNone(thinking.gesture)
        self.assertEqual("thinking", thinking.mood)
        self.assertIsNone(speaking.gesture)
        self.assertEqual("speaking", speaking.mood)
        self.assertIsNone(interrupted.gesture)
        self.assertEqual("listening", interrupted.mood)


if __name__ == "__main__":
    unittest.main()
