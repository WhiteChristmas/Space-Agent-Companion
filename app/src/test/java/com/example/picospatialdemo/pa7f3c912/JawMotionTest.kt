package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.ui.voice.components.JawMotion
import org.junit.Assert.*
import org.junit.Test

class JawMotionTest {
    @Test fun shortPeakBetweenSeeksIsNotLost() {
        val jaw = JawMotion()
        assertEquals(0f, jaw.sample(0, 0f))
        assertNull(jaw.sample(11_000_000, 1f))
        assertNull(jaw.sample(22_000_000, .2f))
        assertTrue(jaw.sample(33_000_000, 0f)!! > .8f)
        assertEquals(0f, jaw.sample(150_000_000, 0f))
    }

    @Test fun silenceClosesAtDifferentRefreshRates() {
        for (hz in listOf(60, 72, 90, 120)) {
            val jaw = JawMotion()
            var level = jaw.sample(0, 1f)!!
            for (frame in 1..(hz * 155 / 1000)) {
                val next = jaw.sample(frame * 1_000_000_000L / hz, 0f) ?: continue
                assertTrue(next in 0f..level)
                level = next
            }
            assertEquals("refresh rate $hz", 0f, level, 0f)
        }
    }

    @Test fun resumeDropsStalePeaksAndBoundsBadValues() {
        val jaw = JawMotion()
        assertEquals(0f, jaw.sample(0, Float.NaN))
        assertNull(jaw.sample(12_000_000, 1f))
        assertEquals(0f, jaw.sample(500_000_000, -1f))
        assertTrue(jaw.sample(533_000_000, 5f)!! in .8f..1f)
    }
}
