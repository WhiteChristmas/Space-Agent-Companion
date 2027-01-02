package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.ui.voice.components.*
import org.junit.Assert.*
import org.junit.Test

class SecondaryMotionTest {
    private val zero = MotionVec.ZERO
    @Test fun strandTipInheritsTheMidJointOnceAndKeepsItsOwnRebound() {
        val mid = SecondaryPoint(true, 340f, 25f, .013f, -.002f, .006f)
        val tip = SecondaryPoint(true, 205f, 17f, .025f, -.004f, .008f)
        for (x in listOf(0f, .18f)) {
            mid.step(MotionVec(x, 1f, 0f), 1f / 30f, emptyList())
            tip.step(MotionVec(x, .86f, 0f), 1f / 30f, emptyList(), parentSpring = mid)
        }
        val delivered = mid.relativeOffset(null) + tip.relativeOffset(mid)
        assertEquals(0f, (delivered - tip.lastOffset).length(), .000001f)
        assertEquals(.025f, delivered.length(), .00001f)
    }

    @Test fun rapidLiftReleaseAgreesAcrossFrameRatesAndTeleportsReset() {
        val layers = listOf(
            { SecondaryPoint(true, 340f, 25f, .013f, -.002f, .006f) },
            { SecondaryPoint(true, 205f, 17f, .025f, -.004f, .008f) },
            { SecondaryPoint(false, gravityY = -.0018f) },
        )
        for (makePoint in layers) {
            val rebound = mutableListOf<Float>()
            for (fps in listOf(30, 60, 72, 90, 120)) {
                val spring = makePoint()
                val dt = 1f / fps
                spring.step(MotionVec(0f, 1f, 0f), dt, emptyList())
                for (i in 1..fps) {
                    val x = .18f * minOf(1f, i * 30f / fps)
                    val delta = spring.step(MotionVec(x, 1f, 0f), dt, emptyList())
                    if (i == (fps + 29) / 30) assertTrue(delta.x < -.012f)
                    if (i == fps / 6) rebound.add(delta.x)
                }
                assertEquals(0f, spring.lastOffset.x, .0001f)
                assertEquals(zero, spring.step(MotionVec(1f, 1f, 0f), dt, emptyList()))
            }
            assertTrue(rebound.max() - rebound.min() < .0005f)
        }
    }

    @Test fun slidingPleatReservesCapsuleClearanceBeforeLimitingTravel() {
        val pleat = SecondaryPoint(false, gravityY = -.0018f)
        val leg = BodyCapsule(zero, MotionVec(0f, 2f, 0f), .07f)
        pleat.step(MotionVec(.11f, 1.014f, 0f), 1f / 120f, emptyList())
        val delta = pleat.step(MotionVec(.11f, 1f, 0f), 1f / 120f, listOf(leg))
        assertEquals(.01f, delta.x, .0001f)
        assertTrue(delta.y > .009f && delta.length() <= .014001f)
    }

    @Test fun obstructedTipCanUseTheMidJointsOutwardMotion() {
        val mid = SecondaryPoint(true, cap = .013f, margin = .006f)
        val tip = SecondaryPoint(true, cap = .025f)
        val shoulder = listOf(BodyCapsule(zero, MotionVec(0f, 2f, 0f), .07f))
        mid.step(MotionVec(.063f, 1f, 0f), 1f / 60f, shoulder)
        val delta = tip.step(MotionVec(.045f, .9f, 0f), 1f / 60f, shoulder, parentSpring = mid)
        assertEquals(.033f, delta.x, .00001f)
        assertTrue(tip.relativeOffset(mid).length() <= .025001f)
    }

    @Test fun hairAndClothPushOutOfCapsulesAndSettle() {
        val limb = BodyCapsule(zero, MotionVec(0f,1f,0f), .07f)
        for (hair in listOf(false,true)) for (fps in listOf(30,60,90,120)) {
            val particle = SecondaryPoint(hair)
            val anchor = MotionVec(if (hair) .068f else .11f,.5f,0f)
            val dt = 1f/fps
            val delta = particle.step(anchor, dt, listOf(limb))
            assertEquals(.01f, delta.x, .0001f)
            repeat(fps*2) { particle.step(anchor,dt,emptyList()) }
            assertEquals(0f,particle.step(anchor,dt,emptyList()).x,.0001f)
            assertEquals(zero, particle.step(zero,dt,emptyList()))
            assertEquals(zero, particle.step(anchor,Float.NaN,emptyList()))
        }
    }
    @Test fun shoeTipPushesClothAndNeckOnlyAffectsHair() {
        val shoe = BodyCapsule(zero, MotionVec(0f,0f,.13f), .041f)
        val neck = BodyCapsule(zero, MotionVec(0f,.08f,0f), .042f, true)
        for (fps in listOf(30,60,90,120)) {
            val dt = 1f/fps
            val toe = SecondaryPoint(false).step(MotionVec(0f,0f,.213f),dt,listOf(shoe))
            assertEquals(.008f, toe.z, .0001f)
            val anchor = MotionVec(.045f,.04f,0f)
            assertEquals(.005f,SecondaryPoint(true).step(anchor,dt,listOf(neck)).x,.0001f)
            assertEquals(0f,SecondaryPoint(false).step(anchor,dt,listOf(neck)).x,.0001f)
        }
    }
    @Test fun limitsDeepContactAndHandlesZeroLengthCapsules() {
        val sphere = BodyCapsule(zero,zero,.2f)
        assertEquals(.014f,SecondaryPoint(false).step(zero,.016f,listOf(sphere)).z,.0001f)
        assertEquals(-.022f,SecondaryPoint(true).step(zero,.016f,listOf(sphere)).z,.0001f)
    }
    @Test fun abruptTurnAndInterruptionRemainContinuous() {
        val joint = JointInertia()
        val start = MotionRotation(zero,1f)
        val end = MotionRotation(MotionVec(0f,.6f,0f),.8f)
        joint.step(start,.016f,false)
        val first = joint.step(end,.016f,true)
        assertTrue(first.v.y in 0f.. .12f)
        val back = joint.step(start,.016f,true)
        assertTrue(back.v.y < .2f)
        repeat(30) { joint.step(start,.016f,false) }
        assertEquals(start,joint.step(start,.016f,false))
        assertEquals(end,joint.step(end,.5f,true))
    }
    @Test fun layeredHairAndCoupledPleatsBehavePhysically() {
        val mid = SecondaryPoint(hair = true, stiffness = 340f, damping = 25f, cap = .013f, gravityY = -.002f, margin = .006f)
        val tip = SecondaryPoint(hair = true, stiffness = 205f, damping = 17f, cap = .025f, gravityY = -.004f, margin = .008f)
        val a0 = MotionVec(0f, 1.2f, 0f)
        val a1 = MotionVec(.06f, 1.2f, 0f)
        mid.step(a0, 1f/60f, emptyList())
        tip.step(a0, 1f/60f, emptyList())
        var midMax = 0f; var tipMax = 0f
        repeat(12) {
            midMax = maxOf(midMax, mid.step(a1, 1f/60f, emptyList()).length())
            tipMax = maxOf(tipMax, tip.step(a1, 1f/60f, emptyList()).length())
        }
        assertTrue("tip ($tipMax) should deflect further than mid ($midMax)", tipMax > midMax * 1.15f)

        val pleat = SecondaryPoint(hair = false, gravityY = -.0018f)
        val anchor = MotionVec(.15f, .5f, .2f)
        val parent = MotionVec(.15f, .6f, .2f)
        pleat.step(anchor, 1f/60f, emptyList(), parentAnchor = parent, restLen = .1f)
        var d = zero
        repeat(10) { d = pleat.step(anchor, 1f/60f, emptyList(), neighborDelta = MotionVec(.02f, 0f, .01f), parentAnchor = parent, restLen = .1f) }
        assertTrue("neighbor pull should deflect pleat (${d.x})", d.x > .002f)
        assertTrue("arc constraint violated", (anchor + d - parent).length() <= .105f)
    }
}
