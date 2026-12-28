package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import kotlin.math.exp

/** Sample each display frame but limit animation seeks to about 30 Hz. */
internal class JawMotion {
    private var lastSeek: Long? = null
    private var peak = 0f
    private var level = 0f

    fun sample(nowNs: Long, input: Float): Float? {
        val elapsed = lastSeek?.let { nowNs - it } ?: 33_000_000L
        // Never replay a peak held across a suspended window.
        if (elapsed > 150_000_000L) peak = 0f
        if (input.isFinite()) peak = maxOf(peak, input.coerceIn(0f, 1f))
        if (elapsed < 28_000_000L) return null
        lastSeek = nowNs
        val tau = if (peak > level) 19_000_000.0 else 36_000_000.0
        level = peak + (level - peak) * exp(-elapsed / tau).toFloat()
        if (peak == 0f && level < .05f) level = 0f
        peak = 0f
        return level
    }
}
