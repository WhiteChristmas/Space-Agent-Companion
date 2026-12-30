package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.platform.Vowel
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.SpeechMouth
import org.junit.Assert.*
import org.junit.Test

class SpeechMouthTest {
    @Test fun transitionIsBoundedAndFrameRateIndependent() {
        fun sample(fps: Int): SpeechMouth {
            val mouth = SpeechMouth()
            repeat(fps / 2) { mouth.step(1f / fps, 1f, Vowel.A, false) }
            repeat(fps / 30) { mouth.step(1f / fps, 1f, Vowel.I, false) }
            assertTrue(mouth[Vowel.A] > 0f && mouth[Vowel.I] > 0f)
            assertTrue(Vowel.entries.sumOf { mouth[it].toDouble() } <= .84)
            return mouth
        }
        val slow = sample(30)
        val fast = sample(90)
        for (v in Vowel.entries) assertEquals(slow[v], fast[v], .00001f)
    }

    @Test fun shortGapDecaysThenReturnsControlOnce() {
        val mouth = SpeechMouth()
        assertFalse(mouth.step(.02f, 0f, Vowel.A, false))
        mouth.step(.1f, 1f, Vowel.O, true)
        assertTrue(mouth.step(.02f, 0f, Vowel.A, false))
        assertTrue(mouth[Vowel.O] in 0.3f..0.4f)
        repeat(5) { assertTrue(mouth.step(.02f, 0f, Vowel.A, false)) }
        assertTrue(mouth.step(.02f, 0f, Vowel.A, false))
        assertEquals(0f, mouth[Vowel.O], 0f)
        assertFalse(mouth.step(.02f, 0f, Vowel.A, false))
    }

    @Test fun interruptionClosesQuicklyEvenWithInvalidSample() {
        val mouth = SpeechMouth()
        mouth.step(Float.NaN, 2f, Vowel.U, false)
        assertTrue(mouth[Vowel.U] > 0f)
        assertTrue(mouth.step(.07f, Float.NaN, Vowel.A, true))
        assertEquals(0f, mouth[Vowel.U], 0f)
        assertFalse(mouth.step(.02f, 0f, Vowel.A, true))
    }
}
