package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.ui.voice.*
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.*
import org.junit.Assert.*
import org.junit.Test

class StagePresenceTest {
    private val clips = PetMove.entries.map { it.name }.toSet() + "idle"

    @Test fun raisedArmClipsClearBothHemAndShoulderOffsets() {
        for (clip in listOf("wave", "hello", "cheer", "stretch", "puzzle")) {
            assertFalse(canPullHem(clip, true))
            assertTrue(canPullHem(clip, false))
        }
        for (clip in listOf(null, "sitSeiza", "jump", "bow")) {
            assertFalse(canPullHem(clip, true))
            assertFalse(canPullHem(clip, false))
        }
        assertTrue(canPullHem("talk", true))
        val motion = HemMotion()
        assertTrue(motion.step(.06f, HemPull(1f, -1f)).lift > 0f)
        motion.reset()
        assertEquals(HemPull(), motion.step(.016f, HemPull()))
    }

    @Test fun dockStaysReachableAndLeavesTheSkirtFree() {
        for (whale in listOf(false, true)) for (density in listOf(1000f, 1250f, 1500f)) {
            for (preset in SizePreset.entries) {
                val d = resolveStageDimensions(preset.meters, true, whale, density)
                assertTrue(d.gestureZDp > 0f)
                assertTrue(d.gestureZDp + 39f < d.hudZDp)
                assertTrue(d.hudZDp < d.windowDepthDp / 2f)
                if (preset == SizePreset.LIFE_SIZE) {
                    assertTrue(d.sideDock)
                    assertTrue(d.dockXDp + 260f < d.windowWidthDp / 2f)
                    assertTrue(d.dockRiseDp >= d.boxDp / 2f)
                }
                if (preset == SizePreset.DESK) assertFalse(d.sideDock)
            }
        }
    }

    @Test fun lateDragAfterDisplaySleepCannotFreezeIdle() {
        for (source in HemGrip.Source.entries) {
            val grip = HemGrip()
            grip.start(source)
            grip.move(source, 0f, -60f, 1f, 500f)
            assertTrue(grip.target.lift > 0f)
            grip.reset()
            grip.move(source, 0f, -60f, 1f, 500f)
            assertFalse(grip.active)
            assertEquals(HemPull(), grip.target)
            grip.start(source)
            assertTrue(grip.active)
            grip.release(source)
            assertFalse(grip.active)
        }
    }

    @Test fun overlappingHemDetectorsDoNotDoubleLiftOrReleaseEachOther() {
        val grip = HemGrip()
        for (first in HemGrip.Source.entries) {
            val second = HemGrip.Source.entries.single { it != first }
            grip.start(first)
            grip.start(second)
            grip.move(first, 0f, -50f, 1f, 375f)
            grip.move(second, 0f, -50f, 1f, 375f)
            grip.release(second)
            assertTrue(grip.active)
            assertEquals(.5f, grip.target.lift, .001f)
            grip.release(first)
            assertFalse(grip.active)
            assertEquals(HemPull(), grip.target)
        }
    }

    @Test fun hemCollidersMatchThePlaneAndExcludeTheTorso() {
        assertEquals(.06f, hemBands.first().top)
        assertEquals(.45f, hemBands.last().bottom)
        for ((a,b) in hemBands.zipWithNext()) {
            assertEquals(a.bottom, b.top)
            assertTrue(a.halfWidth < b.halfWidth)
        }
        for (band in hemBands) {
            val y = (band.top + band.bottom) / 2f
            assertTrue(hitsHem(band.halfWidth, y))
            assertFalse(hitsHem(band.halfWidth + .01f, y))
        }
    }

    @Test fun bothHemInputPathsLiftUpAndRespectPixelDensity() {
        for (extent in listOf(375f, 500f, 1187.5f, 2000f)) {
            val base = HemPull().dragPixels(20f, -45f, 1f, extent)
            assertTrue(base.lift > 0f && base.side > 0f)
            assertEquals(base, HemPull().dragPixels(40f, -90f, 2f, extent))
            assertEquals(HemPull(), base.dragPixels(-20f, 45f, 1f, extent))
            assertEquals(1f, base.dragPixels(0f, -500f, 1f, extent).lift)
        }
    }

    @Test fun hemGripIsSeparateFromTorsoAndClampsToTheModel() {
        assertTrue(hitsHem(.14f, .3f))
        assertTrue(hitsHem(0f, .12f))
        assertTrue(hitsHem(.24f, .38f))
        assertFalse(hitsHem(.30f, .31f))
        assertFalse(hitsHem(0f, .04f))
        assertFalse(hitsHem(0f, .46f))
        val pull = HemPull().move(1000f, -500f)
        assertEquals(HemPull(1f, 1f), pull)
        assertEquals(pull, pull.move(Float.NaN, 1f))
        assertEquals(HemPull(0f, -1f), pull.move(-1000f, 500f))
    }

    @Test fun hemSpringsBackAtDifferentDisplayRates() {
        for (fps in listOf(30, 72, 90, 120)) {
            val motion = HemMotion()
            val target = HemPull(1f, -.8f)
            repeat(fps) { motion.step(1f / fps, target) }
            assertEquals(target, motion.step(Float.NaN, target))
            repeat(fps * 2) {
                val sample = motion.step(1f / fps, HemPull())
                assertTrue(sample.lift in 0f..1f && sample.side in -1f..1f)
            }
            assertEquals(HemPull(), motion.step(.01f, HemPull()))
        }
    }

    @Test fun seatExitUsesAuthoredArcsAndFinishesWithin350ms() {
        for (halfFrame in 0..480) {
            val at = halfFrame / 48f
            val direction = if (at < 5f) -1f else 1f
            var previous = seatExitSeconds(at, 0f)
            assertEquals(at, previous, .000001f)
            for (ms in 1..350) {
                val time = seatExitSeconds(at, ms / 1000f)
                val step = direction * (time - previous)
                assertTrue(time in 0f..10f && step in 0f..0.040001f)
                previous = time
            }
            assertEquals(if (at < 5f) 0f else 10f, previous, 0f)
        }
        // The drape is still settling at 2.5 s. It must rewind with the knees.
        val reverse = seatExitSeconds(2.5f, 1f / 30f)
        val forward = seatExitSeconds(7.5f, 1f / 30f)
        assertTrue(reverse > 2.48f && reverse < 2.5f && forward > 7.5f && forward < 7.52f)
        assertTrue(seatExitSeconds(5f, 1f / 72f) < 5.03f)
        // Cross the slower wrist turn at 1.84 s from two partial starts.
        assertEquals(1.788211f, seatExitSeconds(2f, .1f), .000001f)
        assertEquals(8.211789f, seatExitSeconds(8f, .1f), .000001f)
        assertEquals(1.668329f, seatExitSeconds(1.9f, .1f), .000001f)
        assertEquals(8.331671f, seatExitSeconds(8.1f, .1f), .000001f)
        assertEquals(10f, seatExitSeconds(5f, .346f), 0f)
    }

    @Test fun settledInterruptionsShareWristAndShoulderTimingsOnBothArcs() {
        val samples = listOf(
            .134f to 1.922560f, .2f to 1.536631f, .26f to 1.061872f, .3f to .713960f, .345f to 0f,
        )
        for (at in listOf(2.5f, 2.55f, 2.75f, 3f, 4f, 5f, 6f, 7f, 7.25f, 7.45f, 7.5f)) {
            for ((time, pose) in samples) {
                val t = seatExitSeconds(at, time)
                assertEquals(pose, if (at < 5f) t else 10f - t, .00001f)
            }
        }
    }

    @Test fun seatedRestRequiresTheWhaleClipAndYieldsToQuietMode() {
        fun sits(role: CompanionRole, style: IdleStyle, round: Int, available: Set<String>) =
            role.restRoutine(style, Feeling.CALM, 0L, round, available).contains("sitSeiza" to 10000L)
        val seated = clips + "sitSeiza"
        for (role in CompanionRole.entries) {
            assertEquals(role == CompanionRole.WHALE, sits(role, IdleStyle.NORMAL, 0, seated))
            assertFalse(sits(role, IdleStyle.NORMAL, 1, seated))
            assertFalse(sits(role, IdleStyle.QUIET, 0, seated))
            assertFalse(sits(role, IdleStyle.NORMAL, 0, clips))
        }
    }

    @Test fun coarseViewpointTracksOnlyToTheSideAndRelaxesBehind() {
        val follower = UserHeadFollower()
        fun settle(side: String, enabled: Boolean = true): UserHeadPose {
            fun frame() = follower.step(.05f, 0f, 0f, 0f, 1f, enabled, false, viewpoint = side)
            repeat(40) { frame() }
            return frame()
        }
        assertEquals(-18f, settle("左侧").neckYawDeg, .01f)
        assertTrue(settle("右侧").gazeTarget.x > 0)
        assertEquals(0f, settle("背面").neckYawDeg, .01f)
        assertFalse(settle("左侧", false).gazeTarget.active)
    }

    @Test fun dragKeepsOriginalForCancelAndBlocksTapUntilNextPress() {
        val gesture = StageDrag()
        val origin = StageOffset(35f, 4f, -3f)
        gesture.press()
        assertFalse(gesture.consumed)
        gesture.start(origin)
        assertEquals(origin, gesture.finish())
        assertTrue(gesture.consumed)
        assertNull(gesture.finish())
        gesture.press()
        assertFalse(gesture.consumed)
    }

    @Test fun eachRoleHasItsOwnOpeningAndLandingAndNineDifferentHabits() {
        val openings = mutableSetOf<String>()
        val landings = mutableSetOf<PetMove>()
        for (role in CompanionRole.entries) {
            val moves = (0..8).map {
                val cycle = role.restRoutine(IdleStyle.NORMAL, Feeling.CALM, it * 7000L, it, clips)
                assertEquals("idle", cycle.first().first)
                assertTrue(cycle.all { (name, duration) -> duration > 0 && name in clips })
                cycle.last().first
            }
            assertEquals(9, moves.distinct().size)
            openings.add(moves.first())
            landings.add(role.landingMove())
        }
        assertEquals(3, openings.size)
        assertEquals(3, landings.size)
    }

    @Test fun silentAndPartialRigsNeverScheduleUnavailableGestures() {
        for (role in CompanionRole.entries) {
            val quiet = role.restRoutine(IdleStyle.QUIET, Feeling.DELIGHTED, 0, 0, clips)
            assertEquals(listOf("idle" to 7200L), quiet)
            val partial = role.restRoutine(IdleStyle.PLAYFUL, Feeling.CALM, 0, 0, setOf("idle", "peek"))
            assertEquals(listOf("idle", "peek"), partial.map { it.first })
            assertEquals(quiet, role.restRoutine(IdleStyle.NORMAL, Feeling.CALM, 0, 0, setOf("idle")))
        }
    }

    @Test fun longRunningStatesHaveTimedCyclesAndSafeFallbacks() {
        for (act in listOf(Act.LISTEN, Act.WORK, Act.THINK)) {
            val cycle = attentionCycle(act, clips)
            assertTrue(cycle.map { it.first }.distinct().size >= 2)
            assertTrue(cycle.all { it.second > 0 })
            assertEquals("idle", attentionCycle(act, setOf("idle")).single().first)
        }
    }

    @Test fun characterSizeClampsCyclesAndFitsWithinVolumetricWindowLimit() {
        assertEquals(MIN_CHARACTER_HEIGHT_M, clampCharacterHeight(0.05f), 1e-4f)
        assertEquals(MAX_CHARACTER_HEIGHT_M, clampCharacterHeight(3.0f), 1e-4f)
        assertEquals(DEFAULT_CHARACTER_HEIGHT_M, clampCharacterHeight(Float.NaN), 1e-4f)
        assertEquals(DEFAULT_CHARACTER_HEIGHT_M, clampCharacterHeight(Float.POSITIVE_INFINITY), 1e-4f)

        assertEquals(0.95f, nextQuickCharacterHeight(0.40f), 1e-4f)
        assertEquals(LIFE_SIZE_HEIGHT_M, nextQuickCharacterHeight(0.95f), 1e-4f)
        assertEquals(DEFAULT_CHARACTER_HEIGHT_M, nextQuickCharacterHeight(LIFE_SIZE_HEIGHT_M), 1e-4f)

        for (dpm in listOf(1250f, 1500f)) {
            val heights = listOf(0.30f, 0.40f, 0.95f, 1.60f, 1.65f)
            val dims = heights.map { resolveStageDimensions(it, isPortrait = true, isWhale = true, dpPerMeter = dpm) }
            for (d in dims) {
                assertTrue(d.windowWidthDp <= 2660f)
                assertTrue(d.windowHeightDp <= 2660f)
                assertTrue(d.windowDepthDp <= 2660f)
                assertTrue(d.windowHeightDp >= d.boxDp + 240f)
                assertTrue(d.windowDepthDp >= d.depthDp + 48f)
                assertTrue(d.hudZDp >= 48f && d.hudZDp < d.windowDepthDp * 0.5f)
            }
            assertTrue(dims[3].hudZDp >= 400f)
            assertTrue(dims.zipWithNext().all { (a, b) -> b.boxDp >= a.boxDp })
        }
    }
}
