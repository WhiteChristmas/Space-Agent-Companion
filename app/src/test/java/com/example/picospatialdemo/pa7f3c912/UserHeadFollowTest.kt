package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.ui.voice.components.UserHeadFollower
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.extractViewerAngles
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.findHeadJointName
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

class UserHeadFollowTest {
    private fun yawQuat(deg: Float): FloatArray {
        val rad = deg * PI.toFloat() / 360f
        return floatArrayOf(0f, sin(rad), 0f, cos(rad))
    }

    private fun pitchQuat(deg: Float): FloatArray {
        val rad = deg * PI.toFloat() / 360f
        return floatArrayOf(sin(rad), 0f, 0f, cos(rad))
    }

    @Test fun extractViewerAnglesHandlesCardinalAndInvalidInputs() {
        val (idYaw, idPitch) = extractViewerAngles(0f, 0f, 0f, 1f)
        assertEquals(0f, idYaw, 0.01f)
        assertEquals(0f, idPitch, 0.01f)

        val qr = yawQuat(30f)
        val (rYaw, rPitch) = extractViewerAngles(qr[0], qr[1], qr[2], qr[3])
        assertEquals(30f, rYaw, 0.1f)
        assertEquals(0f, rPitch, 0.1f)

        val ql = yawQuat(-40f)
        val (lYaw, _) = extractViewerAngles(ql[0], ql[1], ql[2], ql[3])
        assertEquals(-40f, lYaw, 0.1f)

        // Looking up rotates +Z toward +Y (negative X-axis rotation).
        val qu = pitchQuat(-20f)
        val (_, uPitch) = extractViewerAngles(qu[0], qu[1], qu[2], qu[3])
        assertEquals(-20f, uPitch, 0.1f)

        val qd = pitchQuat(15f)
        val (_, dPitch) = extractViewerAngles(qd[0], qd[1], qd[2], qd[3])
        assertEquals(15f, dPitch, 0.1f)

        assertEquals(0f to 0f, extractViewerAngles(Float.NaN, 0f, 0f, 1f))
        assertEquals(0f to 0f, extractViewerAngles(0f, 0f, 0f, 0f))
    }

    @Test fun findHeadJointNameMatchesPortraitAndOpenSourceRigs() {
        assertEquals("Head", findHeadJointName(listOf("Root", "Chest", "Head", "Lip")))
        assertEquals("head", findHeadJointName(listOf("hips", "chest", "head", "jaw")))
        assertNull(findHeadJointName(listOf("root", "HEAD_TOP")))
        assertEquals("HEAD", findHeadJointName(listOf("root", "HEAD")))
        assertNull(findHeadJointName(listOf("root", "chest", "wing")))
    }

    @Test fun followerTracksActiveProbeClampsNeckAndFeedsEyeGaze() {
        val follower = UserHeadFollower()
        val qRight = yawQuat(70f)
        var pose = follower.step(0.05f, qRight[0], qRight[1], qRight[2], qRight[3], enabled = true, suppressed = false)
        repeat(30) {
            pose = follower.step(0.05f, qRight[0], qRight[1], qRight[2], qRight[3], enabled = true, suppressed = false)
        }
        assertTrue(pose.probeActive)
        assertFalse(pose.useEntityLookAtFallback)
        assertTrue("neckYaw should clamp <= 28 (got ${pose.neckYawDeg})", pose.neckYawDeg in 26f..28f)
        assertTrue(pose.gazeTarget.active)
        assertEquals(1f, pose.gazeTarget.x, 0.01f)

        // Viewer behind character (> 110°) gently returns head to center.
        val qBehind = yawQuat(150f)
        repeat(30) {
            pose = follower.step(0.05f, qBehind[0], qBehind[1], qBehind[2], qBehind[3], enabled = true, suppressed = false)
        }
        assertTrue("should recenter when user is behind (got ${pose.neckYawDeg})", kotlin.math.abs(pose.neckYawDeg) < 0.5f)
        assertFalse(pose.gazeTarget.active)

        // Disabled or suppressed returns cleanly to zero.
        repeat(30) {
            pose = follower.step(0.05f, qRight[0], qRight[1], qRight[2], qRight[3], enabled = false, suppressed = false)
        }
        assertTrue(kotlin.math.abs(pose.neckYawDeg) < 0.5f)
        assertFalse(pose.gazeTarget.active)
    }

    @Test fun followerActivatesEntityLookAtFallbackWhenProbeStaysIdentity() {
        val follower = UserHeadFollower()
        var pose = follower.step(0.1f, 0f, 0f, 0f, 1f, enabled = true, suppressed = false, fallbackYawDeg = 5f)
        assertFalse(pose.useEntityLookAtFallback)
        repeat(15) {
            pose = follower.step(0.1f, 0f, 0f, 0f, 1f, enabled = true, suppressed = false, fallbackYawDeg = 5f)
        }
        assertFalse(pose.probeActive)
        assertTrue(pose.useEntityLookAtFallback)
        assertTrue(pose.neckYawDeg > 4f)

        // Turning the toggle off clears fallback immediately.
        val off = follower.step(0.1f, 0f, 0f, 0f, 1f, enabled = false, suppressed = false, fallbackYawDeg = 5f)
        assertFalse(off.useEntityLookAtFallback)
    }

    @Test fun immediateEntityLookAtActivatesOnFirstFrameAndRespectsSuppression() {
        val follower = UserHeadFollower(immediateEntityLookAt = true)
        val first = follower.step(0.016f, 0f, 0f, 0f, 1f, enabled = true, suppressed = false)
        assertTrue(first.useEntityLookAtFallback)
        assertFalse(first.probeActive)

        val suppressed = follower.step(0.016f, 0f, 0f, 0f, 1f, enabled = true, suppressed = true)
        assertFalse(suppressed.useEntityLookAtFallback)

        val disabled = follower.step(0.016f, 0f, 0f, 0f, 1f, enabled = false, suppressed = false)
        assertFalse(disabled.useEntityLookAtFallback)
    }
}
