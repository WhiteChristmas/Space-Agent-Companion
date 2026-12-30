package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import androidx.compose.runtime.mutableStateOf
import kotlin.math.abs
import kotlin.math.min

private val blocked = setOf("sitSeiza", "jump", "bow")
private val raisedArms = setOf("wave", "hello", "cheer", "stretch", "puzzle", "doubleWave", "offerHands", "airHeart", "report")

internal fun canPullHem(clip: String?, vrm: Boolean): Boolean =
    !clip.isNullOrEmpty() && clip !in blocked && !(vrm && clip in raisedArms)

/** Coordinates relative to the centre of the standing model, positive Y down. */
internal fun hitsHem(x: Float, y: Float): Boolean =
    y in 0.06f..0.45f && abs(x) <= hemHalfWidth(y)

internal data class HemPull(val lift: Float = 0f, val side: Float = 0f) {
    fun move(dx: Float, dy: Float, liftSpanDp: Float = 100f, sideSpanDp: Float = 80f): HemPull {
        if (!dx.isFinite() || !dy.isFinite()) return this
        val safeLift = if (liftSpanDp.isFinite() && liftSpanDp > 1f) liftSpanDp else 100f
        val safeSide = if (sideSpanDp.isFinite() && sideSpanDp > 1f) sideSpanDp else 80f
        return HemPull((lift - dy / safeLift).coerceIn(0f, 1f), (side + dx / safeSide).coerceIn(-1f, 1f))
    }
}

/** A damped spring in model space. Substeps keep release stable on a slow frame. */
internal class HemMotion {
    private var lift = 0f
    private var side = 0f
    private var upSpeed = 0f
    private var sideSpeed = 0f

    fun reset() {
        lift = 0f
        side = 0f
        upSpeed = 0f
        sideSpeed = 0f
    }

    fun step(seconds: Float, target: HemPull): HemPull {
        var remaining = if (seconds.isFinite()) seconds.coerceIn(0f, .08f) else 0f
        while (remaining > 0f) {
            val dt = min(remaining, 1f / 120f)
            upSpeed += ((target.lift - lift) * 340f - 29f * upSpeed) * dt
            sideSpeed += ((target.side - side) * 235f - 18f * sideSpeed) * dt
            lift = (lift + upSpeed * dt).coerceIn(0f, 1f)
            side = (side + sideSpeed * dt).coerceIn(-1f, 1f)
            remaining -= dt
        }
        if (abs(lift - target.lift) < .001f && abs(upSpeed) < .01f) {
            lift = target.lift
            upSpeed = 0f
        }
        if (abs(side - target.side) < .001f && abs(sideSpeed) < .01f) {
            side = target.side
            sideSpeed = 0f
        }
        return HemPull(lift, side)
    }
}

// Normalized model-local bands, with positive Y down as in hitsHem.
internal data class HemBand(val top: Float, val bottom: Float) {
    val halfWidth get() = hemHalfWidth((top + bottom) / 2f)
}

internal val hemBands = listOf(HemBand(.06f, .19f), HemBand(.19f, .32f), HemBand(.32f, .45f))
private fun hemHalfWidth(y: Float) = .17f + (y - .06f) * .38f

internal fun HemPull.dragPixels(dx: Float, dy: Float, density: Float, extentDp: Float) =
    move(dx / density, dy / density, (extentDp * .243f).coerceIn(100f, 220f),
        (extentDp * .194f).coerceIn(80f, 180f))

// A release from the other recognizer must not drop a live grip. After reset,
// only a fresh down/drag-start can take ownership, never a late move.
internal class HemGrip {
    enum class Source { PLANE, MODEL }
    private val owner = mutableStateOf<Source?>(null)
    private var pull = HemPull()
    val active get() = owner.value != null
    val target get() = pull

    fun start(source: Source) {
        if (active) return
        pull = HemPull()
        owner.value = source
    }

    fun move(source: Source, dx: Float, dy: Float, density: Float, extentDp: Float) {
        if (owner.value == source) pull = pull.dragPixels(dx, dy, density, extentDp)
    }

    fun release(source: Source) {
        if (owner.value == source) reset()
    }

    fun reset() {
        pull = HemPull()
        owner.value = null
    }
}
