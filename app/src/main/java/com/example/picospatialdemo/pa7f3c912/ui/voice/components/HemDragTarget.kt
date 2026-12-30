package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import android.util.Log
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import com.example.picospatialdemo.pa7f3c912.BuildConfig
import com.pico.spatial.core.ecs.CollisionComponent
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.InteractableComponent
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.PhysicsMaterialResource
import com.pico.spatial.core.ecs.resource.ShapeResource
import com.pico.spatial.core.ecs.simulation.CollisionResponseMode
import com.pico.spatial.core.math.Vector3
import com.pico.spatial.ui.foundation.gesture.TargetEntity
import com.pico.spatial.ui.foundation.gesture.detectSpatialDragGesture

// Attach below the fitted model so a size change or a stage drag moves the hit area too.
internal fun attachHemTarget(model: Entity, size: Vector3, center: Vector3): Entity? {
    val extent = maxOf(size.x, size.y)
    if (!extent.isFinite() || extent <= 0f) return null
    val target = Entity()
    return try {
        target.components.set(TransformComponent())
        model.addChild(target)
        val material = PhysicsMaterialResource()
        for (band in hemBands) {
            val zone = Entity()
            target.addChild(zone)
            zone.components.set(TransformComponent().apply {
                setPosition(Vector3(center.x, center.y - (band.top + band.bottom) * .5f * extent,
                    center.z + .15f * extent))
            })
            val shape = ShapeResource.createBox(Vector3(
                2f * band.halfWidth * extent, (band.bottom - band.top) * extent, .44f * extent))
            zone.components.set(CollisionComponent(listOf(shape), material, CollisionResponseMode.TRIGGER_FULL))
            zone.components.set(InteractableComponent())
        }
        if (BuildConfig.DEBUG) Log.i("PortraitPreview", "Hem target ready: ${hemBands.size} bands")
        target
    } catch (failure: Exception) {
        runCatching { target.destroy(recursively = true) }
        Log.w("PortraitPreview", "Using plane-only hem input", failure)
        null
    }
}

@Composable
internal fun Modifier.hemDragTarget(
    target: Entity?, enabled: Boolean, extentDp: Float, onPull: (HemPull?) -> Unit,
): Modifier {
    if (target == null) return this
    val context = LocalContext.current
    val deliver by rememberUpdatedState(onPull)
    val allowed by rememberUpdatedState(enabled)
    return pointerInput(target, extentDp) {
        var pull: HemPull? = null
        fun release() {
            if (pull == null) return
            pull = null
            deliver(null)
        }
        try {
            detectSpatialDragGesture(context, TargetEntity.hit(target),
                onDragStart = { _, _ ->
                    if (BuildConfig.DEBUG) Log.i("PortraitPreview", "Hem 3D drag: enabled=$allowed")
                    if (allowed) {
                        pull = HemPull()
                        deliver(pull)
                    }
                },
                onDragEnd = { release() },
                onDragCancel = { release() },
            ) { event ->
                if (!allowed) release()
                val delta = event.dragAmount
                pull?.let {
                    pull = it.dragPixels(delta.x, delta.y, density, extentDp)
                    deliver(pull)
                }
            }
        } finally {
            release()
        }
    }
}
