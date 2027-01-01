package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.ui.voice.Feeling
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.*
import org.junit.Assert.*
import org.junit.Test

class WhaleSpeechMotionTest {
    private val rest = MotionRotation(MotionVec.ZERO, 1f)

    @Test fun accentsFollowPlaybackAndDoNotRepeatOnSustainedSound() {
        for (fps in listOf(30,72,90,120)) {
            val layer = WhaleSpeechMotion()
            val peaks = mutableListOf<Int>()
            var wasMoving = false
            repeat(10*fps) { i ->
                val clip = listOf("talk","chat","explain")[(i/fps)%3]
                val energy = if (i in 4*fps until 5*fps) 0f else .55f
                layer.step(1f/fps, clip, energy, Feeling.CALM)
                val moving = layer.apply("neck",rest).v.x > .0001f
                if (!wasMoving && moving) peaks.add(i/fps)
                wasMoving = moving
                assertSame(rest,layer.apply("hips",rest))
                assertSame(rest,layer.apply("foot.L",rest))
            }
            assertEquals(listOf(0,5),peaks)
        }
    }

    @Test fun torsoLeadsWristAndInterruptClearsOffsets() {
        fun sample(feeling: Feeling): Float {
            val layer = WhaleSpeechMotion()
            repeat(8){ layer.step(.01f,"talk",.4f,feeling) }
            assertTrue(layer.apply("spine",rest).v.x > 0)
            assertSame(rest,layer.apply("hand.L",rest))
            repeat(16){ layer.step(.01f,"talk",.4f,feeling) }
            val peak = layer.apply("hand.L",rest).v.z
            assertTrue(peak > 0)
            layer.step(.01f,"listen",.9f,feeling)
            assertSame(rest,layer.apply("hand.L",rest))
            layer.step(Float.NaN,"talk",Float.NaN,feeling)
            assertSame(rest,layer.apply("neck",rest))
            return peak
        }
        assertTrue(sample(Feeling.DELIGHTED) > sample(Feeling.BASHFUL))
    }
}
