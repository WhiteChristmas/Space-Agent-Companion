package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.ui.voice.components.whileInteractive
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class MotionDisplayTest {
    @Test fun sleepingStartAndRepeatedWakeKeepOnlyOneController() = runTest {
        val display = MutableStateFlow(false)
        val events = mutableListOf<String>()
        val job = launch {
            display.whileInteractive {
                events.add("start")
                try { awaitCancellation() } finally { events.add("close") }
            }
        }
        runCurrent()
        assertEquals(emptyList<String>(), events)
        repeat(2) {
            display.value = true
            runCurrent()
            display.value = true
            runCurrent()
            display.value = false
            runCurrent()
        }
        job.cancelAndJoin()
        assertEquals(listOf("start", "close", "start", "close"), events)
    }

    @Test fun sleepCancelsPendingReactionAndDisposalStopsBothLayers() = runTest {
        val display = MutableStateFlow(true)
        var reactions = 0
        var active = 0
        val jobs = List(2) {
            launch {
                display.whileInteractive {
                    active++
                    try {
                        delay(350)
                        reactions++
                        awaitCancellation()
                    } finally { active-- }
                }
            }
        }
        advanceTimeBy(100)
        assertEquals(2, active)
        display.value = false
        advanceTimeBy(600_000)
        assertEquals(0, active)
        assertEquals(0, reactions)
        display.value = true
        advanceTimeBy(400)
        assertEquals(2, reactions)
        jobs.forEach { it.cancelAndJoin() }
        assertEquals(0, active)
    }
}
