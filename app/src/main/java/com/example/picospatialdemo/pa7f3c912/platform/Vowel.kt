package com.example.picospatialdemo.pa7f3c912.platform

import kotlin.math.cos
import kotlin.math.PI

/** Approximate visible vowel shapes from the two strongest speech bands.
 * No phoneme transcript or input capture. Samples come from 20 ms of output PCM. */
enum class Vowel(val key: String, val gain: Float) {
    A("EA_aa", .84f), I("EA_ih", .72f), U("EA_ou", .78f),
    E("EA_ee", .74f), O("EA_oh", .80f);

    companion object {
        private val taper = DoubleArray(480) { .5 - .5 * cos(2 * PI * it / 479) }
        private val coefficients = DoubleArray(28) { 2 * cos(2 * PI * (300 + it * 100) / 24000) }

        internal fun detect(pcm: FloatArray): Vowel {
            var low = 0
            var high = 0
            var first = 0.0
            var second = 0.0
            for (k in coefficients.indices) {
                val c = coefficients[k]
                var a = 0.0
                var b = 0.0
                for (i in pcm.indices) {
                    val next = pcm[i] * taper[i] + c * a - b
                    b = a
                    a = next
                }
                val energy = a*a + b*b - c*a*b
                val hz = 300 + 100*k
                if (hz <= 800 && energy > first) {
                    first = energy
                    low = hz
                }
                if (hz >= 900 && energy > second) {
                    second = energy
                    high = hz
                }
            }
            return when {
                first <= 0 || second < .012 * first -> A
                high >= 1850 -> if (low <= 400) I else E
                low >= 650 -> A
                low <= 400 -> U
                high <= 1250 -> O
                else -> E
            }
        }
    }
}
