package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.platform.*
import com.example.picospatialdemo.pa7f3c912.ui.voice.*
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.*
import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.*
import org.junit.Test

class WhalePresenceTest {
    @Test fun spectralVowelsFollowPlaybackNotWriteTime() {
        val meter = SpeechEnvelope()
        val tones = listOf(700 to 1200, 300 to 2300, 300 to 900, 500 to 2000, 500 to 1000)
        for ((low, high) in tones) {
            val pcm = ByteArray(960)
            for (i in 0 until 480) {
                val phase = 2*PI*i/24000
                val value = (4000*sin(phase*low)+2300*sin(phase*high)).toInt()
                pcm[2*i] = value.toByte()
                pcm[2*i+1] = (value shr 8).toByte()
            }
            meter.append(pcm,0,166)
            meter.append(pcm,166,794)
        }
        for ((i, v) in Vowel.entries.withIndex()) {
            assertEquals(v,meter.vowel(i*480+205))
            assertTrue(meter.level(i*480+205) > .1f)
        }
        meter.reset()
        assertEquals(0f,meter.level(0))
        assertEquals(Vowel.A,meter.vowel(0))
    }

    @Test fun zonesLeaveTheCentreAndHemAvailable() {
        assertEquals(PetMove.wink, whaleTouch(.05f,-.33f))
        assertEquals(PetMove.shy, whaleTouch(-.1f,-.16f))
        assertEquals(PetMove.hello, whaleTouch(.19f,0f))
        assertNull(whaleTouch(0f,0f))
        assertNull(whaleTouch(0f,.27f))
    }

    @Test fun autonomousClipsAreRoleScopedAndYieldToQuietMode() {
        val clips = setOf("idle","sitSeiza","tailGreeting","slowBlink","yawn","report")
        fun cycle(round: Int, role: CompanionRole = CompanionRole.WHALE, style: IdleStyle = IdleStyle.NORMAL) =
            role.restRoutine(style,Feeling.CALM,0,round,clips).last().first
        assertEquals(listOf("sitSeiza","tailGreeting","slowBlink","yawn","sitSeiza","tailGreeting"),
            (0..5).map { cycle(it) })
        assertEquals("idle",cycle(1, CompanionRole.DRAGON))
        assertEquals("idle",cycle(1,style=IdleStyle.QUIET))
        assertTrue(availableGestures(clips).isEmpty())
        assertTrue(attentionCycle(Act.WORK,clips).contains("report" to 2400L))
    }

    @Test fun moodFollowUpsRespectQuietMode() {
        val reactions = mapOf(Feeling.CARING to "offerHands", Feeling.BASHFUL to "bashfulTurn",
            Feeling.PUZZLED to "curiousLean", Feeling.DELIGHTED to "airHeart", Feeling.RELIEVED to "tailGreeting")
        val clips = reactions.values.toSet() + "idle"
        for ((mood, move) in reactions) {
            fun sample(style: IdleStyle, fresh: Boolean = true) =
                CompanionRole.WHALE.restRoutine(style, mood, 15000, 8, clips + "sitSeiza", fresh).last().first
            assertEquals(move, sample(IdleStyle.NORMAL))
            assertEquals("idle", sample(IdleStyle.QUIET))
            assertNotEquals(move, sample(IdleStyle.NORMAL, false))
        }
    }

    @Test fun fixationMovesEyesButLeavesNeckStill() {
        val motion = EyeGazeMotion()
        var sample = EyeGazeSample()
        for (i in 0..90) {
            sample = motion.sample(i*33_000_000L, Act.IDLE, "idle", IdleStyle.NORMAL,
                "front", GazeTarget(0f,0f,true), glance=true)!!
        }
        assertTrue(sample.gazeX > .15f)
        assertEquals(0f,sample.headYaw)
    }
}
