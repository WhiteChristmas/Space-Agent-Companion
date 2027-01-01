package com.example.picospatialdemo.pa7f3c912

import com.example.picospatialdemo.pa7f3c912.ui.voice.Feeling
import com.example.picospatialdemo.pa7f3c912.ui.voice.IdleStyle
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.Act
import com.example.picospatialdemo.pa7f3c912.ui.voice.components.WhaleMotionLibrary
import org.junit.Assert.*
import org.junit.Test

class WhaleMotionLibraryTest {
    private val clips = setOf("talk","chat","explain","listen","think","work","nod","puzzle",
        "curiousLean","slowBlink","shiftWeight","report","peek","idle","jawLevel","sitSeiza")

    @Test fun eachContextUsesOnlySupportedClipsAndSkipsImmediateRepeats() {
        val library = WhaleMotionLibrary()
        for (act in listOf(Act.TALK,Act.LISTEN,Act.THINK,Act.WORK)) {
            val names = List(48) { i ->
                val feeling = Feeling.entries[i % Feeling.entries.size]
                val (name,ms) = library.next(act,feeling,IdleStyle.NORMAL,clips)!!
                assertTrue(ms > 0 && name in clips && name !in setOf("jawLevel","sitSeiza"))
                if (act == Act.TALK) assertTrue(name in setOf("talk","chat","explain"))
                name
            }
            assertTrue(names.toSet().size >= 3)
            assertTrue(names.zipWithNext().none { (a,b) -> a == b })
        }
        assertNull(library.next(Act.IDLE,Feeling.CALM,IdleStyle.NORMAL,clips))
    }

    @Test fun feelingsQuietModeAndMissingClipsHaveSafeDefaults() {
        fun first(feeling: Feeling, style: IdleStyle = IdleStyle.NORMAL, available: Set<String> = clips) =
            WhaleMotionLibrary().next(Act.TALK, feeling, style, available)
        assertEquals("chat" to 1900L, first(Feeling.CARING))
        assertEquals("explain" to 2200L, first(Feeling.PUZZLED))
        assertEquals("talk" to 1600L, first(Feeling.DELIGHTED,IdleStyle.QUIET))
        assertEquals("idle" to 3600L, first(Feeling.CALM,available=setOf("idle","jawLevel")))
        val library = WhaleMotionLibrary()
        repeat(12) {
            val next = library.next(Act.TALK,Feeling.CALM,IdleStyle.NORMAL,setOf("chat","explain"))
            assertEquals(if (it%2==0) "chat" else "explain",next?.first)
        }
    }
}
