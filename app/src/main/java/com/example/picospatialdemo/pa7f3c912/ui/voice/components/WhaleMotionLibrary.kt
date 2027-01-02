package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import com.example.picospatialdemo.pa7f3c912.ui.voice.Feeling
import com.example.picospatialdemo.pa7f3c912.ui.voice.IdleStyle
import com.example.picospatialdemo.pa7f3c912.ui.voice.PetMove

internal val Act.whaleAttending: Boolean
    get() = this == Act.LISTEN || this == Act.NOD || this == Act.THINK

/** One selector per model. Authored rest, touch and seated exit keep their own clocks. */
internal class WhaleMotionLibrary {
    private val durations = PetMove.entries.associate { it.name to it.ms } + mapOf(
        "curiousLean" to 3200L, "slowBlink" to 2400L, "report" to 2400L,
        "shiftWeight" to 4200L, "idle" to 3600L
    )
    private val rounds = mutableMapOf<Act, Int>()
    private var previous: String? = null
    private var lastAct: Act? = null

    fun resume() {
        lastAct = null
    }

    fun next(act: Act, feeling: Feeling, style: IdleStyle, clips: Set<String>): Pair<String, Long>? {
        if (lastAct != act && (act == Act.LISTEN || act == Act.THINK)) {
            rounds.remove(act)
            previous = null
        }
        lastAct = act
        val pool = when (act) {
            Act.TALK -> when (feeling) {
                Feeling.CARING, Feeling.BASHFUL -> listOf("chat","talk","chat","explain")
                Feeling.PUZZLED, Feeling.RELIEVED -> listOf("explain","talk","chat","talk")
                Feeling.DELIGHTED -> listOf("chat","explain","talk","explain")
                Feeling.CALM -> listOf("talk","chat","explain","chat","talk","explain")
            }
            Act.LISTEN -> if (feeling == Feeling.PUZZLED)
                listOf("listen","curiousLean","listen","nod","listen","slowBlink")
                else listOf("listen","nod","listen","slowBlink")
            Act.THINK -> if (feeling == Feeling.PUZZLED || "think" !in clips)
                listOf("think","puzzle","think","shiftWeight","think","slowBlink")
                else listOf("think","shiftWeight","think","slowBlink")
            Act.WORK -> listOf("work","think","work","peek","report","work","shiftWeight")
            else -> return null
        }
        val base = act.name.lowercase()
        if (style == IdleStyle.QUIET) {
            // A nod or report is a momentary reaction, never a resting pose.
            val quiet = if (act == Act.TALK) listOf("talk", "chat", "explain").firstOrNull { it in clips }
                else base.takeIf { it in clips }
            val name = quiet ?: "idle"
            previous = name
            return name to durations.getValue(name)
        }
        // Preserve the neutral beats on partial rigs instead of chaining gestures.
        val available = pool.mapNotNull { name ->
            when {
                name in clips -> name
                name == base && act != Act.TALK -> "idle"
                else -> null
            }
        }.ifEmpty { listOf("idle") }
        var index = (rounds[act] ?: 0) % available.size
        // The clip set can shrink with a legacy export, and feelings may change mid-sentence.
        for (attempt in available.indices) {
            if (available[index] != previous) break
            index = (index + 1) % available.size
        }
        val name = available[index]
        rounds[act] = (index + 1) % available.size
        previous = name
        return name to durations.getValue(name)
    }
}
