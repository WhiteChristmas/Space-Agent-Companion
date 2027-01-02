package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import android.util.Log
import com.example.picospatialdemo.pa7f3c912.BuildConfig
import com.example.picospatialdemo.pa7f3c912.platform.Vowel
import com.pico.spatial.core.ecs.BlendShapeControllerComponent
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.animation.AnimationPlaybackController
import com.pico.spatial.core.math.Vector3

internal data class BlendShapeTarget(
    val entity: Entity,
    val controller: BlendShapeControllerComponent,
    val names: Set<String>,
)

/** Opt-in readback for the disconnected, on-device motion test. Never drives playback. */
internal object WhaleMorphProbe {
    @Volatile var observer: ((String, Map<String, Float>) -> Unit)? = null
}

/** Apply the authored mesh tracks after the SDK updates the skeleton, on its own playback clock. */
internal class WhaleMeshPlayback(
    private val tracks: WhaleTracks,
    targets: List<BlendShapeTarget>,
    private val shadow: TransformComponent?,
) {
    private class Binding(
        val controller: BlendShapeControllerComponent,
        val key: String,
        val index: Int,
        val vowel: Vowel? = Vowel.entries.find { it.key == key },
    )

    val greetingFold: Float get() = tracks.greetingFold

    private val bindings = buildList {
        var offset = WhaleTracks.FIRST_WEIGHT
        for ((node, keys) in tracks.meshes) {
            val mesh = targets.singleOrNull { it.entity.getName() == node }
            for (key in keys) {
                if (mesh != null && key in mesh.names) add(Binding(mesh.controller, key, offset))
                offset++
            }
        }
    }
    private val written = FloatArray(tracks.frame.size) { Float.NaN }
    private var controller: AnimationPlaybackController? = null
    private var clip = ""
    private var warned = false

    init {
        val count = tracks.frame.size - WhaleTracks.FIRST_WEIGHT
        val ready = bindings.size == count && shadow != null
        val detail = "mesh tracks=${tracks.channelCount} keys=${bindings.size}/$count shadow=${shadow != null}"
        if (ready) Log.i(TAG, detail) else Log.w(TAG, "Incomplete $detail")
    }

    fun start(name: String, playback: AnimationPlaybackController, fade: Float) {
        tracks.start(name, fade)
        clip = name
        controller = playback
    }

    fun stop(playback: AnimationPlaybackController) {
        if (controller === playback) controller = null
    }

    fun apply(blink: Float?, speech: SpeechMouth?) {
        val active = controller
        if (active == null || !active.valid) {
            // Continue live speech and blinking during the short delay before a reaction.
            write(blink, speech)
            return
        }
        tracks.sample(active.getTime())
        write(blink, speech)
        if (BuildConfig.DEBUG) WhaleMorphProbe.observer?.let { observe ->
            val values = mutableMapOf<String, Float>()
            for (b in bindings) if (b.key in PROBED_KEYS) {
                b.controller.getBlendShapeWeight(b.key)?.let { values[b.key] = it }
            }
            shadow?.let {
                values["shadowZ"] = it.position.z
                values["shadowScaleX"] = it.scaleVector.x
                values["shadowScaleZ"] = it.scaleVector.z
            }
            observe(clip, values)
        }
    }

    fun reset() {
        tracks.reset()
        write(null, null)
        written.fill(Float.NaN)
    }

    private fun write(blink: Float?, speech: SpeechMouth?) {
        val frame = tracks.frame
        for (i in bindings.indices) {
            val b = bindings[i]
            val value = when {
                blink != null && b.key == "EA_blink" -> blink
                speech != null && b.vowel != null -> speech[b.vowel]
                else -> frame[b.index]
            }.coerceIn(0f, 1f)
            if (written[b.index] == value) continue
            if (b.controller.setBlendShapeWeight(b.key, value)) {
                written[b.index] = value
            } else if (!warned) {
                Log.w(TAG, "Failed to write ${b.key} for $clip")
                warned = true
            }
        }
        if (shadow != null) {
            if (written[0] != frame[0] || written[1] != frame[1] || written[2] != frame[2]) {
                shadow.setPosition(Vector3(frame[0], frame[1], frame[2]))
            }
            if (written[3] != frame[3] || written[4] != frame[4] || written[5] != frame[5]) {
                shadow.setScaleVector(Vector3(frame[3], frame[4], frame[5]))
            }
            frame.copyInto(written, endIndex = WhaleTracks.FIRST_WEIGHT)
        }
    }

    private companion object {
        const val TAG = "PortraitPreview"
        val PROBED_KEYS = setOf("KneeFold", "SeatedDrape", "ApronEase", "TailLift", "GreetingFold", "EA_aa", "EA_happy_mouth")
    }
}
