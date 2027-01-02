package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.ui.voice.components.WhaleChannel
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.WhaleTracks
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class WhaleTracksTest {
    private val neutral = floatArrayOf(0f, 0f, 0f, 1f, 1f, 1f, 0f, 0f)
    private fun tracks(): WhaleTracks {
        val clock = floatArrayOf(0f, 1f, 3f)
        return WhaleTracks(
            mapOf("Skirt" to listOf("SeatedDrape", "GreetingFold")),
            mapOf(
                "seat" to listOf(
                    WhaleChannel(6, 2, clock, floatArrayOf(0f, 0f, .2f, 0f, 1f, 0f)),
                    WhaleChannel(0, 3, floatArrayOf(0f, 3f), floatArrayOf(0f, 0f, 0f, 0f, 0f, -.21f)),
                    WhaleChannel(3, 3, floatArrayOf(0f, 3f), floatArrayOf(1f, 1f, 1f, 1.4f, 1f, 1.7f)),
                ),
                "greet" to listOf(WhaleChannel(6, 2, clock, floatArrayOf(0f, 0f, 0f, 1f, 0f, 0f))),
            ),
        )
    }

    @Test fun samplesUnevenIntervalsInEitherDirection() {
        val tracks = tracks()
        tracks.start("seat", 0f)
        tracks.sample(9f)
        assertEquals(1f, tracks.frame[6], .0001f)
        tracks.sample(2f)
        assertEquals(.6f, tracks.frame[6], .0001f)
        assertEquals(-.14f, tracks.frame[2], .0001f)
        tracks.sample(1f)
        assertEquals(.2f, tracks.frame[6], .0001f)
        tracks.sample(-.5f)
        assertArrayEquals(neutral, tracks.frame, .0001f)
    }

    @Test fun interruptedFadeUsesLastAppliedPoseAndReleasesMissingChannels() {
        val tracks = tracks()
        tracks.start("seat", 0f)
        tracks.sample(3f)
        tracks.start("greet", .2f)
        tracks.sample(.1f)
        assertArrayEquals(floatArrayOf(0f, 0f, -.105f, 1.2f, 1f, 1.35f, .5f, .05f), tracks.frame, .0001f)
        tracks.start("wave", .2f)
        tracks.sample(.1f)
        assertEquals(.25f, tracks.frame[6], .0001f)
        tracks.sample(.2f)
        assertArrayEquals(neutral, tracks.frame, .0001f)
    }

    @Test fun reverseSeekAndLoopDoNotRestartTransition() {
        val tracks = tracks()
        tracks.start("greet", 0f)
        tracks.sample(1f)
        tracks.start("seat", .14f)
        tracks.sample(.14f)
        tracks.sample(0f)
        assertArrayEquals(neutral, tracks.frame, .0001f)
        tracks.sample(3f)
        tracks.reset()
        tracks.sample(2f)
        assertArrayEquals(neutral, tracks.frame, .0001f)
    }

    @Test fun rejectsInvalidTimelinesAndInterleaving() {
        for (bad in listOf(floatArrayOf(0f, 0f), floatArrayOf(1f, 0f), floatArrayOf(0f, Float.NaN))) {
            assertThrows(IllegalArgumentException::class.java) { WhaleChannel(0, 1, bad, floatArrayOf(1f, 0f)) }
        }
        assertThrows(IllegalArgumentException::class.java) { WhaleChannel(0, 3, floatArrayOf(0f), floatArrayOf(0f)) }
        assertThrows(IllegalArgumentException::class.java) { WhaleChannel(0, 1, floatArrayOf(0f), floatArrayOf(Float.NaN)) }
    }
}
