package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.platform.*
import com.example.picospatialdemo.pa7f3c912.ui.voice.*
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.*
import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.*
import org.junit.Test

class WhalePresenceTest {
    @Test fun onlyWhaleWaveSettlesOverTheListeningIntro() {
        assertEquals(.30f, bodyBlendSeconds(CompanionRole.WHALE, Act.LISTEN, "wave", "listen"))
        assertEquals(.14f, bodyBlendSeconds(CompanionRole.WHALE, Act.TALK, "listen", "talk"))
        assertEquals(.14f, bodyBlendSeconds(CompanionRole.WHALE, Act.LISTEN, null, "listen"))
        assertEquals(.045f, bodyBlendSeconds(CompanionRole.WHALE, Act.GAGA, "wave", "listen"))
    }

    @Test fun authoredBlinkKeepsAttentionAndGreetingStopsSuppressingTrackingAsSoonAsItEnds() {
        assertTrue(suppressBlink(Act.LISTEN, "slowBlink"))
        assertFalse(suppressGaze(Act.LISTEN, "slowBlink", whale = true))
        assertTrue(suppressGaze(Act.IDLE, "slowBlink", whale = true))
        assertTrue(suppressGaze(Act.LISTEN, "slowBlink"))
        fun suppressed(clip: String) = suppressGaze(Act.TALK, gazeAction(Act.TALK, "shy", clip, true), true)
        assertTrue(suppressed("shy"))
        assertFalse(suppressed("chat"))
        assertEquals("shy", gazeAction(Act.TALK, "shy", "chat", false))
    }

    @Test fun twoTurnsListenBeforeReactingAndOnlyPuzzleWhenPrompted() {
        val library = WhaleMotionLibrary()
        val clips = setOf("idle","listen","think","nod","slowBlink","curiousLean","puzzle","talk","chat")
        fun next(act: Act, feeling: Feeling = Feeling.CALM) =
            library.next(act, feeling, IdleStyle.NORMAL, clips)!!.first
        repeat(2) {
            assertEquals("listen", next(Act.LISTEN))
            assertEquals("think", next(Act.THINK))
            assertTrue(next(Act.TALK) in setOf("talk","chat"))
        }
        assertEquals("listen", next(Act.LISTEN))
        library.resume()
        assertEquals("listen", next(Act.LISTEN))
        assertEquals("curiousLean", next(Act.LISTEN, Feeling.PUZZLED))
        assertEquals("think", next(Act.THINK))
        assertEquals("puzzle", next(Act.THINK, Feeling.PUZZLED))
        assertTrue(List(8) { next(Act.LISTEN) }.none { it == "curiousLean" })
        assertTrue(List(8) { next(Act.THINK) }.none { it == "puzzle" })
    }

    @Test fun oneThinkingGlancePerTurnReturnsToMovingViewerAndLeavesFeetStill() {
        for (side in listOf(-1f, 1f)) {
            val motion = EyeGazeMotion(whale = true)
            var frame = 0L
            fun sample(act: Act, style: IdleStyle = IdleStyle.NORMAL) =
                motion.sample(frame++ * 33_000_000L, act, null, style, "正面", GazeTarget(.8f * side, .1f, true))!!
            val first = sample(Act.LISTEN)
            assertTrue(first.gazeX * side > first.headYaw * side / 6.5f)
            repeat(40) { sample(Act.LISTEN) }
            repeat(2) {
                repeat(13) { sample(Act.THINK) }
                val aside = sample(Act.THINK)
                assertTrue(aside.gazeX * side < .54f)
                assertEquals(.8f * side, aside.headYaw / 6.5f, .001f)
                assertEquals(0f, aside.bodyYaw)
                assertEquals(0f, aside.bodyPitch)
                repeat(24) { sample(Act.THINK) }
                val held = List(135) { sample(Act.THINK) }
                assertTrue(held.any { it.blink > .6f })
                assertTrue(held.all { it.gazeX * side > .79f })
                sample(Act.TALK)
                sample(Act.LISTEN)
            }
            repeat(30) { assertEquals(.8f * side, sample(Act.THINK, IdleStyle.QUIET).gazeX, .001f) }
            sample(Act.LISTEN)
            repeat(14) { sample(Act.THINK) }
            repeat(4) { sample(Act.TALK) }
            assertEquals(.8f * side, sample(Act.TALK).gazeX, .03f)
        }
    }

    @Test fun outputClockOwnsPausesAndRejectsBothInterruptedTails() {
        val envelope = SpeechEnvelope()
        val mouth = SpeechMouth()
        val pcm = ByteArray(960 * 30)
        for (i in 0 until pcm.size / 2) {
            if (i / 480 in 6..17) continue
            val sample = (8000 * sin(2 * PI * 700 * i / 24000)).toInt()
            pcm[2*i] = sample.toByte()
            pcm[2*i+1] = (sample shr 8).toByte()
        }
        envelope.append(pcm, 0, pcm.size)
        fun step(tick: Int, act: Act): Float {
            val frame = tick * 480
            assertTrue(mouth.stepWhale(.02f, envelope.level(frame), envelope.vowel(frame), act))
            return Vowel.entries.maxOf { mouth[it] }
        }
        repeat(2) { round ->
            assertTrue(step(0, Act.TALK) > .1f)
            if (round == 1) {
                for (tick in 1..13) step(tick, Act.TALK)
                for (tick in 14..17) assertEquals(0f, step(tick, Act.TALK))
                assertTrue(step(18, Act.TALK) > .1f)
            }
            // The old track deliberately continues to report loud output after interruption.
            for (tick in 19..21) step(tick, Act.LISTEN)
            for (tick in 22..29) assertEquals(0f, step(tick, Act.LISTEN))
            assertEquals(0f, step(23, Act.NOD))
            assertEquals(0f, step(24, Act.THINK))
        }
        assertFalse(mouth.stepWhale(.02f, 0f, Vowel.A, Act.IDLE))
    }

    @Test fun touchesAdvanceOnAcceptanceOnlyAndKeepRegionsIndependent() {
        val touches = WhaleTouches()
        val head = .05f to -.33f
        val shoulder = -.1f to -.16f
        val hand = .19f to 0f
        fun tap(point: Pair<Float, Float>) = touches.run { this.point = point; accept() }
        touches.point = head
        touches.point = null
        assertNull(touches.accept())
        val acts = List(3) { listOf(tap(head), tap(shoulder), tap(hand)) }
        assertEquals(listOf(PetMove.wink, PetMove.pat, PetMove.laugh), acts.map { it[0] })
        assertEquals(listOf(PetMove.shy, PetMove.shrug, PetMove.nod), acts.map { it[1] })
        assertEquals(listOf(PetMove.hello, PetMove.wave, PetMove.cheer), acts.map { it[2] })
        assertNull(touches.accept())
        assertEquals(PetMove.wink, tap(head))
    }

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
