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
}
