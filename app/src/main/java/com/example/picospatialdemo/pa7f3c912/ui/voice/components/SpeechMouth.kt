package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import com.example.picospatialdemo.pa7f3c912.platform.Vowel
import kotlin.math.exp

/** Smooth output PCM envelopes without delaying audio or taking over silent animation. */
internal class SpeechMouth {
    private val weights = FloatArray(Vowel.entries.size)
    private var active = false

    operator fun get(vowel: Vowel) = weights[vowel.ordinal]

    // Keep writing zeros through pauses: otherwise an authored vowel can reappear
    // on the next mixer update. Idle may still have real buffered output to play.
    fun stepWhale(seconds: Float, level: Float, vowel: Vowel, act: Act): Boolean {
        val interrupted = act.whaleAttending
        val moving = step(seconds, if (interrupted) 0f else level, vowel, interrupted)
        return moving || interrupted || act == Act.TALK
    }

    // Return true for one final zero frame before handing vowels back to the clip.
    fun step(seconds: Float, level: Float, vowel: Vowel, listening: Boolean): Boolean {
        val drive = level.isFinite() && level > .012f
        if (!drive && !active) return false
        val dt = if (seconds.isFinite()) seconds.coerceIn(0f, .1f) else 1f / 60f
        val rate = when {
            drive -> 32f
            listening -> 80f
            else -> 36f
        }
        val alpha = 1f - exp(-dt * rate)
        var peak = 0f
        for (v in Vowel.entries) {
            val target = if (drive && v == vowel) level.coerceAtMost(1f) * v.gain else 0f
            weights[v.ordinal] += (target - this[v]) * alpha
            peak = maxOf(peak, this[v])
        }
        active = drive || peak > .005f
        if (!active) weights.fill(0f)
        return true
    }
}
