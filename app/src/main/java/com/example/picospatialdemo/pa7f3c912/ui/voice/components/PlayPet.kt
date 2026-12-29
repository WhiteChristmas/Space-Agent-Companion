package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import android.util.Log
import com.example.picospatialdemo.pa7f3c912.BuildConfig
import com.example.picospatialdemo.pa7f3c912.ui.voice.PetMove
import com.example.picospatialdemo.pa7f3c912.ui.voice.IdleStyle
import com.example.picospatialdemo.pa7f3c912.ui.voice.Feeling
import com.example.picospatialdemo.pa7f3c912.ui.voice.idleCycle
import com.example.picospatialdemo.pa7f3c912.ui.voice.reaction
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.Composable
import kotlinx.coroutines.flow.StateFlow
import androidx.compose.runtime.withFrameNanos
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.animation.AnimationPlayConfig
import com.pico.spatial.core.ecs.animation.AnimationPlaybackController
import com.pico.spatial.core.ecs.animation.AnimationTransitionMode
import com.pico.spatial.core.ecs.resource.AnimationResource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay

internal interface RigPlayer {
    fun getAnimationResources(): List<AnimationResource>
    fun playAnimation(clip: AnimationResource, config: AnimationPlayConfig): AnimationPlaybackController?
}

internal fun Entity.asRigPlayer(): RigPlayer = object : RigPlayer {
    override fun getAnimationResources(): List<AnimationResource> =
        this@asRigPlayer.getAnimationResources().toList()

    override fun playAnimation(clip: AnimationResource, config: AnimationPlayConfig): AnimationPlaybackController =
        this@asRigPlayer.playAnimation(clip, config)
}

internal const val RIG = "naiwa-animated.glb"
internal val CONTROL_CLIPS = setOf("jawLevel", "blinkLevel", "gazeLevel", "decor")

internal fun stateClip(act: Act, clips: Set<String>): String =
    act.name.lowercase().takeIf { it in clips } ?: "idle"

@Composable
internal fun PlayPet(display: StateFlow<Boolean>, player: RigPlayer, modelKey: Any, act: Act, action: String?, step: Long, style: IdleStyle,
                     feeling: Feeling, reactionId: Long, speechLevel: () -> Float,
                     blinkLevel: () -> Float = { 0f }, gazeX: () -> Float = { 0f },
                     fallback: () -> Unit) {
    val idle = style.takeIf { act == Act.IDLE && action == null }
    val currentFeeling = rememberUpdatedState(feeling)
    val lastReaction = remember(modelKey) { longArrayOf(-1L) }
    val pending = reactionId.takeIf { idle != null }
    // A display wake restarts the controller, not the spoken turn's greeting.
    val introPlayed = remember(modelKey, act, action, step, pending) { booleanArrayOf(false) }
    MotionEffect(display, modelKey, act, action, step, idle, pending) {
        try {
            val clips = player.getAnimationResources().associateBy { it.getName() }
            check("idle" in clips) { "Missing idle clip: ${clips.keys}" }
            val config = AnimationPlayConfig(
                transitionDuration = if (act == Act.GAGA) .045f else .14f,
                transitionMode = AnimationTransitionMode.CROSSFADE,
            )
            val resting = idle != null
            val automatic = if (lastReaction[0] == reactionId) Feeling.CALM else currentFeeling.value
            val intro = reaction(automatic, style, action, act == Act.TALK, resting)
            if (resting && intro != null) delay(350) // let an incoming speech turn take priority
            if (resting || act == Act.TALK) lastReaction[0] = reactionId
            if (!introPlayed[0] && (resting || act == Act.TALK) && intro != null && intro.name in clips) {
                val controller = checkNotNull(player.playAnimation(clips.getValue(intro.name), config))
                try {
                    check(controller.valid)
                    introPlayed[0] = true
                    Log.i("NaiwaRig", "Reaction ${intro.name}")
                    delay(intro.ms)
                } finally {
                    controller.close()
                }
            }
            val sequence = when {
                act == Act.TALK -> listOf(PetMove.talk, PetMove.chat, PetMove.explain)
                    .filter { it.name in clips }.map { it.name to it.ms }.ifEmpty { listOf("idle" to 7200L) }
                action != null && action !in CONTROL_CLIPS && action in clips -> listOf(action to 0L)
                act == Act.IDLE -> null
                else -> listOf(stateClip(act, clips.keys) to 0L)
            }
            val started = System.nanoTime()
            while (true) {
                val elapsedMs = (System.nanoTime() - started) / 1_000_000L
                val cycle = sequence ?: idleCycle(style, currentFeeling.value, elapsedMs)
                    .filter { it.first in clips }
                for ((name, duration) in cycle) {
                    val controller = checkNotNull(player.playAnimation(clips.getValue(name), config))
                    try {
                        check(controller.valid)
                        Log.i("NaiwaRig", "Playing $name (${clips.size} clips)")
                        if (duration == 0L) awaitCancellation() else delay(duration)
                    } finally {
                        controller.close()
                    }
                }
            }
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (failure: Exception) {
            Log.w("NaiwaRig", "Using static fallback", failure)
            fallback()
        }
    }

    // Keep authored speech on older rigs and players without layered animation.
    if (act == Act.TALK) MotionEffect(display, modelKey) {
        try {
            val jaw = player.getAnimationResources().firstOrNull { it.getName() == "jawLevel" }
                ?: return@MotionEffect
            val layer = player.playAnimation(jaw, AnimationPlayConfig(
                transitionDuration = 0f, blendLayer = 1, blendWeight = 1f,
            )) ?: return@MotionEffect
            try {
                layer.pause()
                val motion = JawMotion()
                var started = false
                var settled = false
                while (true) {
                    val now = withFrameNanos { it }
                    val level = motion.sample(now, speechLevel()) ?: continue
                    layer.setTime(level)
                    if (BuildConfig.DEBUG && !started && level > 0f) {
                        started = true
                        Log.i("NaiwaRig", "Jaw layer active")
                    } else if (BuildConfig.DEBUG && started && !settled && level == 0f) {
                        settled = true
                        Log.i("NaiwaRig", "Jaw layer at rest")
                    }
                }
            } finally {
                // Release on the closed pose even if barge-in cancels the frame loop.
                runCatching { layer.setTime(0f) }
                layer.close()
            }
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (failure: Exception) {
            Log.w("NaiwaRig", "Using authored mouth motion", failure)
        }
    }

    // Layered blink (blendLayer 2) for rigs that export blinkLevel.
    if (!suppressBlink(act, action)) MotionEffect(display, modelKey) {
        try {
            val blinkClip = player.getAnimationResources().firstOrNull { it.getName() == "blinkLevel" }
                ?: return@MotionEffect
            val layer = player.playAnimation(blinkClip, AnimationPlayConfig(
                transitionDuration = 0f, blendLayer = 2, blendWeight = 1f,
            )) ?: return@MotionEffect
            try {
                layer.pause()
                var started = false
                while (true) {
                    withFrameNanos { }
                    val level = blinkLevel().coerceIn(0f, 1f)
                    layer.setTime(level)
                    if (BuildConfig.DEBUG && !started && level > 0.2f) {
                        started = true
                        Log.i("NaiwaRig", "Blink layer active")
                    }
                }
            } finally {
                runCatching { layer.setTime(0f) }
                layer.close()
            }
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (failure: Exception) {
            Log.w("NaiwaRig", "Using authored blink motion", failure)
        }
    }

    // Layered horizontal gaze (blendLayer 3) for rigs that export gazeLevel.
    if (!suppressGaze(act, action)) MotionEffect(display, modelKey) {
        try {
            val gazeClip = player.getAnimationResources().firstOrNull { it.getName() == "gazeLevel" }
                ?: return@MotionEffect
            val layer = player.playAnimation(gazeClip, AnimationPlayConfig(
                transitionDuration = 0f, blendLayer = 3, blendWeight = 1f,
            )) ?: return@MotionEffect
            try {
                layer.pause()
                var started = false
                while (true) {
                    withFrameNanos { }
                    val t = ((gazeX().coerceIn(-1f, 1f) + 1f) * 0.5f)
                    layer.setTime(t)
                    if (BuildConfig.DEBUG && !started && kotlin.math.abs(t - 0.5f) > 0.05f) {
                        started = true
                        Log.i("NaiwaRig", "Gaze layer active")
                    }
                }
            } finally {
                runCatching { layer.setTime(0.5f) }
                layer.close()
            }
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (failure: Exception) {
            Log.w("NaiwaRig", "Using authored gaze motion", failure)
        }
    }
}
