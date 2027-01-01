package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.ui.voice.components.*
import org.junit.Assert.*
import org.junit.Test

class SecondaryMotionTest {
    private val zero = MotionVec.ZERO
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
