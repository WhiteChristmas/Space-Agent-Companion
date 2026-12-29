package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.exp
import kotlin.math.sqrt

internal data class UserHeadPose(
    val neckYawDeg: Float = 0f,
    val neckPitchDeg: Float = 0f,
    val gazeTarget: GazeTarget = GazeTarget(),
    val probeActive: Boolean = false,
    val useEntityLookAtFallback: Boolean = false,
)

/**
 * Extracts yaw and pitch degrees from a +Z-forward LookAt quaternion.
 * Yaw is positive when looking right (+X); pitch is negative when looking up (+Y).
 */
internal fun extractViewerAngles(qx: Float, qy: Float, qz: Float, qw: Float): Pair<Float, Float> {
    if (!qx.isFinite() || !qy.isFinite() || !qz.isFinite() || !qw.isFinite()) return 0f to 0f
    val normSq = qx * qx + qy * qy + qz * qz + qw * qw
    if (normSq < 1e-12f) return 0f to 0f
    val inv = 1f / sqrt(normSq)
    val x = qx * inv
    val y = qy * inv
    val z = qz * inv
    val w = qw * inv
    val fwdX = 2f * (x * z + w * y)
    val fwdY = 2f * (y * z - w * x)
    val fwdZ = 1f - 2f * (x * x + y * y)
    val yawDeg = (atan2(fwdX.toDouble(), fwdZ.toDouble()) * 180.0 / PI).toFloat()
    val pitchDeg = (-asin(fwdY.coerceIn(-1f, 1f).toDouble()) * 180.0 / PI).toFloat()
    return yawDeg to pitchDeg
}

/** Prefer exact "Head" (portraits) or "head" (open-source rigs), then case-insensitive fallback. */
internal fun findHeadJointName(jointNames: List<String>): String? =
    jointNames.firstOrNull { it == "Head" }
        ?: jointNames.firstOrNull { it == "head" }
        ?: jointNames.firstOrNull { it.equals("head", ignoreCase = true) }

/**
 * Smoothly tracks the viewer orientation reported by a LookAtComponent probe entity.
 * If the runtime never mirrors non-identity rotation back to client TransformComponent,
 * activates entity-level LookAtComponent fallback after 1.5 s.
 */
internal class UserHeadFollower(private val immediateEntityLookAt: Boolean = false) {
    var probeActive: Boolean = false
        private set
    private var probeWatchSec = 0f
    private var neckYawDeg = 0f
    private var neckPitchDeg = 0f

    fun reset() {
        probeActive = false
        probeWatchSec = 0f
        neckYawDeg = 0f
        neckPitchDeg = 0f
    }

    fun step(
        dtSec: Float,
        qx: Float,
        qy: Float,
        qz: Float,
        qw: Float,
        enabled: Boolean,
        suppressed: Boolean,
        fallbackYawDeg: Float = 0f,
        fallbackPitchDeg: Float = 0f,
    ): UserHeadPose {
        val dt = if (dtSec.isFinite()) dtSec.coerceIn(0f, 0.15f) else 0f
        val (rawYaw, rawPitch) = extractViewerAngles(qx, qy, qz, qw)
        if (!probeActive) {
            if (abs(rawYaw) > 0.35f || abs(rawPitch) > 0.35f) {
                probeActive = true
            } else if (enabled) {
                probeWatchSec += dt
            }
        }
        val useFallback = enabled && !suppressed && !probeActive &&
            (immediateEntityLookAt || probeWatchSec >= 1.5f)

        val goalYaw: Float
        val goalPitch: Float
        val gaze: GazeTarget
        when {
            !enabled || suppressed -> {
                goalYaw = 0f
                goalPitch = 0f
                gaze = GazeTarget()
            }
            probeActive -> {
                if (abs(rawYaw) > 110f) {
                    goalYaw = 0f
                    goalPitch = 0f
                    gaze = GazeTarget()
                } else {
                    val clampedYaw = rawYaw.coerceIn(-45f, 45f)
                    val clampedPitch = rawPitch.coerceIn(-22f, 22f)
                    goalYaw = (clampedYaw * 0.72f).coerceIn(-28f, 28f)
                    goalPitch = (clampedPitch * 0.68f).coerceIn(-16f, 16f)
                    gaze = GazeTarget(
                        x = (clampedYaw / 35f).coerceIn(-1f, 1f),
                        y = (-clampedPitch / 20f).coerceIn(-1f, 1f),
                        active = true,
                    )
                }
            }
            else -> {
                val safeYaw = if (fallbackYawDeg.isFinite()) fallbackYawDeg else 0f
                val safePitch = if (fallbackPitchDeg.isFinite()) fallbackPitchDeg else 0f
                goalYaw = (safeYaw * 1.4f).coerceIn(-14f, 14f)
                goalPitch = (safePitch * 1.2f).coerceIn(-10f, 10f)
                gaze = GazeTarget()
            }
        }

        val alpha = 1f - exp(-dt / 0.14f)
        neckYawDeg += (goalYaw - neckYawDeg) * alpha
        neckPitchDeg += (goalPitch - neckPitchDeg) * alpha
        return UserHeadPose(
            neckYawDeg = neckYawDeg.coerceIn(-28f, 28f),
            neckPitchDeg = neckPitchDeg.coerceIn(-16f, 16f),
            gazeTarget = gaze,
            probeActive = probeActive,
            useEntityLookAtFallback = useFallback,
        )
    }
}
