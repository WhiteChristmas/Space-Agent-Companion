package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import com.example.picospatialdemo.pa7f3c912.ui.voice.Feeling
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin

/** A short emphasis follows playback energy, independent of the body clip clock. */
internal class WhaleSpeechMotion {
    private var baseline = 0f
    private var armed = true
    private var age = 1f
    private var strength = 0f
    private var release = 0f

    fun step(dt: Float, clip: String?, level: Float, feeling: Feeling) {
        if (!dt.isFinite() || dt <= 0f || dt > .1f || !level.isFinite() ||
            (clip != "talk" && clip != "chat" && clip != "explain")) {
            baseline = 0f
            armed = true
            age = 1f
            release = 0f
            return
        }
        val energy = level.coerceIn(0f, 1f)
        age += dt
        val rise = energy - baseline
        baseline += rise * (1f - exp(-dt * 6f))
        if (energy < .065f || rise < -.045f) armed = true
        if (armed && age >= .46f && rise > .105f) {
            val gain = when (feeling) {
                Feeling.DELIGHTED -> 1.25f
                Feeling.RELIEVED -> 1.08f
                Feeling.CARING -> .68f
                Feeling.BASHFUL -> .55f
                Feeling.PUZZLED -> .82f
                Feeling.CALM -> 1f
            }
            strength = ((.3f + rise) * gain).coerceAtMost(1f)
            age = 0f
            release = 1f
            armed = false
        }
        if (energy < .03f) release *= exp(-dt * 16f)
    }

    // Spine leads, then chest, neck and the free wrist. Leave hips and planted feet alone.
    fun apply(name: String, pose: MotionRotation): MotionRotation {
        if (age >= .45f || release < .001f) return pose
        val delay = when (name) {
            "spine" -> 0f
            "chest" -> .035f
            "neck" -> .07f
            "hand.L" -> .11f
            else -> return pose
        }
        val u = (age - delay) / .34f
        if (u <= 0f || u >= 1f) return pose
        val degrees = when (name) {
            "spine" -> .45f
            "chest" -> .7f
            "neck" -> 1.3f
            else -> 3.2f
        }
        val half = degrees * .008726646f * strength * release * (.5f - .5f * cos(6.2831853f*u))
        val axis = if (name == "hand.L") MotionVec(0f,0f,sin(half)) else MotionVec(sin(half),0f,0f)
        return pose * MotionRotation(axis,cos(half))
    }
}
