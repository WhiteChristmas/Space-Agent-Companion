package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.ui.voice.IdleStyle
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.Act
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.EyeGazeMotion
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.GazeTarget
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.suppressBlink
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.suppressGaze
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EyeGazeMotionTest {
    @Test fun naturalBlinkFiresAndReturnsToOpen() {
        for (hz in listOf(60, 72, 90, 120)) {
            val motion = EyeGazeMotion()
            var peakBlink = 0f
            var closedThenOpened = false
            val stepNs = 1_000_000_000L / hz
            val totalFrames = hz * 5 // 5 seconds covers the first 3.4 s natural blink
            for (frame in 0..totalFrames) {
                val sample = motion.sample(
                    nowNs = frame * stepNs,
                    act = Act.IDLE,
                    action = null,
                    style = IdleStyle.PLAYFUL,
                    viewpoint = "正面",
                    pointer = GazeTarget(),
                ) ?: continue
                if (sample.blink > peakBlink) peakBlink = sample.blink
                if (peakBlink >= 0.99f && sample.blink == 0f) {
                    closedThenOpened = true
                    break
                }
            }
            assertTrue("refresh rate $hz should blink fully (peak=$peakBlink)", peakBlink >= 0.99f)
            assertTrue("refresh rate $hz should reopen after blinking", closedThenOpened)
        }
    }

    @Test fun gazeShiftTriggersReflexBlinkWithCooldown() {
        val motion = EyeGazeMotion()
        val stepNs = 33_000_000L
        var now = 0L
        // Warm up for 900 ms looking straight ahead so the 650 ms reflex cooldown is clear.
        repeat(28) {
            motion.sample(now, Act.IDLE, null, IdleStyle.PLAYFUL, "正面", GazeTarget(0f, 0f, active = true))
            now += stepNs
        }
        val jump = motion.sample(now, Act.IDLE, null, IdleStyle.PLAYFUL, "正面", GazeTarget(0.8f, 0f, active = true))!!
        assertEquals(0f, jump.blink, 0f)
        now += stepNs
        val mid = motion.sample(now, Act.IDLE, null, IdleStyle.PLAYFUL, "正面", GazeTarget(0.8f, 0f, active = true))!!
        assertTrue("reflex blink should fire on sharp gaze shift", mid.blink > 0.4f)

        // Advance past the 170 ms blink and then rapidly jitter inside the 650 ms cooldown.
        var jitterBlinks = 0
        repeat(15) { i ->
            now += stepNs
            val tx = if (i % 2 == 0) -0.9f else 0.9f
            val s = motion.sample(now, Act.IDLE, null, IdleStyle.PLAYFUL, "正面", GazeTarget(tx, 0f, active = true))!!
            if (i >= 5 && s.blink > 0f) jitterBlinks++
        }
        assertEquals("rapid jitter inside cooldown must not spam blinks", 0, jitterBlinks)
    }

    @Test fun pointerOverridesViewpointAndMoodThenRecovers() {
        val motion = EyeGazeMotion()
        var now = 0L
        val stepNs = 33_000_000L
        lateinit var last: com.example.picospatialdemo.pa7f3c912.ui.voice.components.EyeGazeSample
        repeat(15) {
            last = motion.sample(now, Act.IDLE, null, IdleStyle.PLAYFUL, "右侧", GazeTarget(-0.9f, 0.8f, active = true))!!
            now += stepNs
        }
        assertTrue("pointer should override viewpoint (gazeX=${last.gazeX})", last.gazeX < -0.6f)
        assertTrue("pointer up should pitch head upward (pitch=${last.headPitch})", last.headPitch < -1.5f)

        // NaN and out-of-range pointer values must stay safely bounded.
        val safe = motion.sample(now, Act.IDLE, null, IdleStyle.PLAYFUL, "正面", GazeTarget(Float.NaN, 99f, active = true))!!
        assertTrue(safe.gazeX.isFinite() && safe.gazeX in -1f..1f)
        assertTrue(safe.headYaw.isFinite() && safe.headYaw in -7f..7f)
        assertTrue(safe.headPitch.isFinite() && safe.headPitch in -4f..4f)
        now += stepNs

        // Exit pointer -> viewpoint "左侧" takes over.
        repeat(20) {
            last = motion.sample(now, Act.IDLE, null, IdleStyle.PLAYFUL, "左侧", GazeTarget())!!
            now += stepNs
        }
        assertTrue("should settle to left viewpoint (gazeX=${last.gazeX})", last.gazeX < -0.45f)

        // Front viewpoint + THINK mood looks up-right.
        repeat(20) {
            last = motion.sample(now, Act.THINK, null, IdleStyle.PLAYFUL, "正面", GazeTarget())!!
            now += stepNs
        }
        assertTrue("THINK mood should look right (gazeX=${last.gazeX})", last.gazeX > 0.3f)
        assertTrue("THINK mood should pitch slightly upward (pitch=${last.headPitch})", last.headPitch < -0.4f)
    }

    @Test fun suppressBlinkAndGazeProtectBaseClips() {
        assertTrue(suppressBlink(Act.LAUGH, null))
        assertTrue(suppressBlink(Act.IDLE, "sleep"))
        assertTrue(suppressBlink(Act.IDLE, "wink"))
        assertFalse(suppressBlink(Act.TALK, "talk"))

        assertTrue(suppressGaze(Act.DANCE, null))
        assertTrue(suppressGaze(Act.GAGA, null))
        assertTrue(suppressGaze(Act.IDLE, "sleep"))
        assertTrue(suppressGaze(Act.IDLE, "peek"))
        assertFalse(suppressGaze(Act.THINK, null))

        // After a > 150 ms sleep gap, blinking cancels cleanly and gaze stays bounded.
        val motion = EyeGazeMotion()
        motion.sample(0L, Act.IDLE, null, IdleStyle.PLAYFUL, "正面", GazeTarget())
        val afterSleep = motion.sample(500_000_000L, Act.IDLE, "sleep", IdleStyle.PLAYFUL, "正面", GazeTarget(1f, 0f, active = true))!!
        assertEquals(0f, afterSleep.blink, 0f)
        assertEquals(0f, afterSleep.gazeX, 0f)
    }

    @Test fun threeStageLagAndMicroExpressionsStayBounded() {
        val motion = EyeGazeMotion()
        var now = 0L
        val stepNs = 33_000_000L
        repeat(20) {
            motion.sample(now, Act.IDLE, null, IdleStyle.PLAYFUL, "正面", GazeTarget(0f, 0f, active = true))
            now += stepNs
        }
        lateinit var s: com.example.picospatialdemo.pa7f3c912.ui.voice.components.EyeGazeSample
        repeat(3) {
            s = motion.sample(now, Act.IDLE, null, IdleStyle.PLAYFUL, "正面", GazeTarget(0.9f, 0.8f, active = true))!!
            now += stepNs
        }
        val eyeFrac = s.gazeX / 0.9f
        val headFrac = s.headYaw / (0.9f * 6.5f)
        val bodyFrac = s.bodyYaw / (0.9f * 6.5f * 0.42f)
        assertTrue("Eyes should lead head and body ($eyeFrac > $headFrac > $bodyFrac)", eyeFrac > headFrac && headFrac > bodyFrac && bodyFrac > 0f)
        repeat(40) {
            s = motion.sample(now, Act.IDLE, null, IdleStyle.PLAYFUL, "正面", GazeTarget(0.9f, 0.8f, active = true))!!
            now += stepNs
        }
        assertTrue(s.browLift in 0.08f..0.16f)
        assertTrue(s.bodyYaw in 1.8f..3f)
        repeat(45) {
            s = motion.sample(now, Act.LISTEN, null, IdleStyle.PLAYFUL, "正面", GazeTarget(0f, 0f, active = true))!!
            now += stepNs
        }
        assertTrue("Sustained eye contact should warm microSmile (${s.microSmile})", s.microSmile in 0.02f..0.08f)
    }
}
