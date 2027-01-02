package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import com.example.picospatialdemo.pa7f3c912.ui.voice.IdleStyle
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.sin

internal data class GazeTarget(
    val x: Float = 0f,
    val y: Float = 0f,
    val active: Boolean = false,
)

internal data class EyeGazeSample(
    val blink: Float = 0f,
    val gazeX: Float = 0f,
    val gazeY: Float = 0f,
    val headYaw: Float = 0f,
    val headPitch: Float = 0f,
    val bodyYaw: Float = 0f,
    val bodyPitch: Float = 0f,
    val browLift: Float = 0f,
    val microSmile: Float = 0f,
)

private val SUPPRESS_BLINK_ACTIONS = setOf("yawn", "slowBlink", "sleep", "wink", "laugh", "stretch", "bow", "sneeze", "shiver")
private val SUPPRESS_GAZE_ACTIONS = setOf("yawn", "slowBlink", "sleep", "peek", "shake", "shy", "bow")
private val NATURAL_BLINK_CADENCE_MS = floatArrayOf(3400f, 4700f, 3100f, 5200f, 3900f)

internal fun suppressBlink(act: Act, action: String?): Boolean =
    act == Act.LAUGH || (action != null && action in SUPPRESS_BLINK_ACTIONS)

// A greeting can finish long before the speaking event carrying it ends.
internal fun gazeAction(act: Act, action: String?, playing: String?, whale: Boolean): String? =
    if (whale && act == Act.TALK) playing else action ?: playing

internal fun suppressGaze(act: Act, action: String?, whale: Boolean = false): Boolean = when {
    whale && act.whaleAttending && action == "slowBlink" -> false
    else -> act == Act.DANCE || act == Act.GAGA || (action != null && action in SUPPRESS_GAZE_ACTIONS)
}

/** Frame-rate-independent gaze damping and gaze-linked blink scheduler (~30 Hz seek cap). */
internal class EyeGazeMotion(private val whale: Boolean = false) {
    private var lastSeekNs: Long? = null
    private var elapsedSec = 0.0
    private var lastTargetX = 0f
    private var lastAct: Act? = null
    private var actSeconds = 0f
    private var glanceDirection = 1f
    private var timeSinceBlinkMs = 0f
    private var blinkPhaseMs = -1f
    private var blinkIndex = 0
    private var nextBlinkMs = NATURAL_BLINK_CADENCE_MS[0]
    private var pendingDoubleBlink = false
    private var gazeX = 0f
    private var gazeY = 0f
    private var headYaw = 0f
    private var headPitch = 0f
    private var bodyYaw = 0f
    private var bodyPitch = 0f
    private var contactSec = 0f

    fun sample(
        nowNs: Long,
        act: Act,
        action: String?,
        style: IdleStyle,
        viewpoint: String,
        pointer: GazeTarget,
        glance: Boolean = false,
    ): EyeGazeSample? {
        val prev = lastSeekNs
        val rawElapsedNs = prev?.let { nowNs - it } ?: 33_000_000L
        if (prev != null && rawElapsedNs < 28_000_000L) return null
        lastSeekNs = nowNs

        // Reset transient timing and held pose across suspended windows (e.g. display sleep/wake).
        val staleGap = prev != null && rawElapsedNs > 150_000_000L
        val dtMs = if (staleGap) {
            blinkPhaseMs = -1f
            pendingDoubleBlink = false
            gazeX = 0f
            gazeY = 0f
            headYaw = 0f
            headPitch = 0f
            bodyYaw = 0f
            bodyPitch = 0f
            contactSec = 0f
            33f
        } else {
            (rawElapsedNs / 1_000_000.0).toFloat().coerceIn(0f, 150f)
        }
        elapsedSec += dtMs / 1000.0

        val (tx, ty) = desiredTarget(act, style, viewpoint, pointer)
        if (act != lastAct || staleGap) {
            actSeconds = 0f
            // Pick once per turn so a moving viewer can't flip the glance.
            glanceDirection = if (tx > .5f) -1f else 1f
        } else actSeconds += dtMs / 1000f
        val noBlink = suppressBlink(act, action)
        val noGaze = suppressGaze(act, action, whale)

        val blink = stepBlink(dtMs, tx, act, style, noBlink)

        // A short fixation, then return to the viewer. Do not steer the neck.
        val phase = elapsedSec % 11.0
        val shift = when {
            style == IdleStyle.QUIET -> 0f
            whale && act == Act.THINK -> {
                // One brief aside, even when a long inference loops the thinking clip.
                val amount = minOf((actSeconds - .12f) / .2f, (.94f - actSeconds) / .32f).coerceIn(0f, 1f)
                glanceDirection * .32f * amount * amount * (3f - 2f * amount)
            }
            glance && act == Act.IDLE && phase in 2.75..3.35 -> .22f
            glance && act == Act.IDLE && phase in 7.35..8.25 -> -.26f
            else -> 0f
        }
        val gazeGoal = if (noGaze) 0f else (tx + shift).coerceIn(-1f,1f)
        val yawGoal = if (noGaze) 0f else (tx * 6.5f).coerceIn(-7f, 7f)
        val pitchGoal = if (noGaze) 0f else (-ty * 3.5f).coerceIn(-4f, 4f)

        val gazeAlpha = 1f - exp(-dtMs / 65f)
        val headAlpha = 1f - exp(-dtMs / 160f)
        val bodyAlpha = 1f - exp(-dtMs / 380f)
        gazeX += (gazeGoal - gazeX) * gazeAlpha
        gazeY += ((if (noGaze) 0f else (ty - kotlin.math.abs(shift) * .48f).coerceIn(-1f,1f)) - gazeY) * gazeAlpha
        headYaw += (yawGoal - headYaw) * headAlpha
        headPitch += (pitchGoal - headPitch) * headAlpha
        val bodyYawGoal = if (whale || noGaze) 0f else (headYaw * 0.42f).coerceIn(-3f, 3f)
        val bodyPitchGoal = if (whale || noGaze) 0f else (headPitch * 0.35f).coerceIn(-1.5f, 1.5f)
        bodyYaw += (bodyYawGoal - bodyYaw) * bodyAlpha
        bodyPitch += (bodyPitchGoal - bodyPitch) * bodyAlpha

        val eyeContact = !noGaze && abs(gazeX) < 0.25f && abs(gazeY) < 0.25f
        val dtSec = dtMs / 1000f
        contactSec = if (eyeContact) (contactSec + dtSec).coerceAtMost(2f) else (contactSec - dtSec * 2.5f).coerceAtLeast(0f)
        val browLift = if (noGaze) 0f else ((gazeY - 0.12f) * 0.28f + if (act == Act.LISTEN) 0.04f else 0f).coerceIn(0f, 0.16f)
        val microSmile = if (noGaze || act == Act.TALK) 0f else (contactSec * 0.04f).coerceIn(0f, 0.08f)

        lastTargetX = tx
        lastAct = act

        return EyeGazeSample(
            blink = blink.coerceIn(0f, 1f),
            gazeX = gazeX.coerceIn(-1f, 1f),
            gazeY = gazeY.coerceIn(-1f, 1f),
            headYaw = headYaw.coerceIn(-7f, 7f),
            headPitch = headPitch.coerceIn(-4f, 4f),
            bodyYaw = bodyYaw.coerceIn(-3f, 3f),
            bodyPitch = bodyPitch.coerceIn(-1.5f, 1.5f),
            browLift = browLift,
            microSmile = microSmile,
        )
    }

    private fun desiredTarget(
        act: Act,
        style: IdleStyle,
        viewpoint: String,
        pointer: GazeTarget,
    ): Pair<Float, Float> {
        if (pointer.active) {
            val px = if (pointer.x.isFinite()) pointer.x.coerceIn(-1f, 1f) else 0f
            val py = if (pointer.y.isFinite()) pointer.y.coerceIn(-1f, 1f) else 0f
            return px to py
        }
        if (viewpoint == "左侧") return -0.55f to 0f
        if (viewpoint == "右侧") return 0.55f to 0f
        if (whale && (act.whaleAttending || act == Act.TALK)) {
            return 0f to 0f
        }
        return when (act) {
            Act.THINK -> 0.42f to 0.28f
            Act.WORK -> (0.26f * sin(elapsedSec * 1.1).toFloat()) to -0.30f
            Act.SHRINK -> -0.45f to -0.25f
            Act.LISTEN, Act.TALK, Act.NOD ->
                (0.11f * sin(elapsedSec * 0.9).toFloat()) to (0.04f * sin(elapsedSec * 0.6).toFloat())
            Act.IDLE -> {
                val amp = if (style == IdleStyle.QUIET) 0.10f else 0.28f
                (amp * sin(elapsedSec * 0.55).toFloat()) to 0f
            }
            else -> 0f to 0f
        }
    }

    private fun stepBlink(
        dtMs: Float,
        targetX: Float,
        act: Act,
        style: IdleStyle,
        suppressed: Boolean,
    ): Float {
        if (suppressed) {
            blinkPhaseMs = -1f
            pendingDoubleBlink = false
            timeSinceBlinkMs += dtMs
            return 0f
        }
        if (blinkPhaseMs >= 0f) {
            blinkPhaseMs += dtMs
            return blinkWaveform(blinkPhaseMs)
        }
        timeSinceBlinkMs += dtMs
        val styleScale = when {
            style == IdleStyle.QUIET -> 1.2f
            act == Act.TALK || act == Act.LISTEN -> 0.85f
            else -> 1.0f
        }
        val shifted = abs(targetX - lastTargetX) >= 0.45f ||
            (lastAct != null && act != lastAct && (act == Act.LISTEN || act == Act.TALK))
        val scheduled = timeSinceBlinkMs >= nextBlinkMs * styleScale
        val doubleNow = pendingDoubleBlink && timeSinceBlinkMs >= 240f
        val reflex = shifted && timeSinceBlinkMs >= 650f

        if (scheduled || doubleNow || reflex) {
            blinkPhaseMs = 0f
            timeSinceBlinkMs = 0f
            if (doubleNow) {
                pendingDoubleBlink = false
            } else {
                pendingDoubleBlink = (blinkIndex % 5 == 4)
                blinkIndex++
                nextBlinkMs = NATURAL_BLINK_CADENCE_MS[blinkIndex % NATURAL_BLINK_CADENCE_MS.size]
            }
            return blinkWaveform(0f)
        }
        return 0f
    }

    private fun blinkWaveform(phaseMs: Float): Float = when {
        phaseMs < 0f -> 0f
        phaseMs < 50f -> phaseMs / 50f
        phaseMs < 90f -> 1f
        phaseMs < 180f -> 1f - (phaseMs - 90f) / 90f
        else -> {
            blinkPhaseMs = -1f
            0f
        }
    }
}
