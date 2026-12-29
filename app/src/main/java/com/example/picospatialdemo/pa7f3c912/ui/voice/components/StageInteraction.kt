package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import android.content.Context
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.layout.offset as offsetXY
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.dp
import com.example.picospatialdemo.pa7f3c912.ui.voice.PetMove
import com.pico.spatial.ui.foundation.gesture.detectSpatialDragGesture
import com.pico.spatial.ui.foundation.layout.offset
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

internal data class StageOffset(val x: Float = 0f, val y: Float = 0f, val z: Float = 0f) {
    fun clamp(width: Float, height: Float): StageOffset {
        val side = ((width - 320f) / 2).coerceIn(0f, 80f)
        val lift = ((height - 320f) / 2).coerceIn(0f, 40f)
        val safeX = if (!x.isFinite() || side == 0f) 0f else x.coerceIn(-side, side)
        val safeY = if (!y.isFinite() || lift == 0f) 0f else y.coerceIn(-lift, lift)
        val safeZ = if (!z.isFinite()) 0f else z.coerceIn(-48f, 48f)
        return StageOffset(safeX, safeY, safeZ)
    }

    fun move(dx: Float, dy: Float, dz: Float, width: Float, height: Float): StageOffset {
        if (!dx.isFinite() || !dy.isFinite() || !dz.isFinite()) return this
        return StageOffset(x + dx, y + dy, z + dz).clamp(width, height)
    }

    fun serialize(): String = "$x,$y,$z"

    companion object {
        fun parse(raw: String?): StageOffset {
            if (raw.isNullOrBlank()) return StageOffset()
            val parts = raw.split(",")
            if (parts.size != 3) return StageOffset()
            val x = parts[0].toFloatOrNull()
            val y = parts[1].toFloatOrNull()
            val z = parts[2].toFloatOrNull()
            if (x == null || y == null || z == null || !x.isFinite() || !y.isFinite() || !z.isFinite()) {
                return StageOffset()
            }
            return StageOffset(x.coerceIn(-80f, 80f), y.coerceIn(-40f, 40f), z.coerceIn(-48f, 48f))
        }
    }
}

internal object StagePositionStore {
    private const val PREFS_NAME = "stage_position"
    private const val KEY_OFFSET = "offset"

    private val _resetSeq = MutableStateFlow(0L)
    val resetSeq: StateFlow<Long> = _resetSeq.asStateFlow()

    fun load(context: Context): StageOffset = runCatching {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getString(KEY_OFFSET, null)
        StageOffset.parse(raw)
    }.getOrDefault(StageOffset())

    fun save(context: Context, offset: StageOffset) {
        runCatching {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_OFFSET, offset.serialize())
                .apply()
        }
    }

    fun requestReset(context: Context) {
        save(context, StageOffset())
        _resetSeq.value = _resetSeq.value + 1L
    }
}

@Composable
internal fun Modifier.stageInteraction(
    label: String,
    canTap: Boolean,
    canReact: Boolean,
    allowHover: Boolean,
    onTap: () -> Unit,
    onReact: (PetMove) -> Unit,
    onGaze: (GazeTarget) -> Unit = {},
): Modifier {
    val context = LocalContext.current
    val scale = LocalDensity.current.density
    val hover = remember { MutableInteractionSource() }
    val hovered by hover.collectIsHoveredAsState()
    val react by rememberUpdatedState(onReact)
    val ready by rememberUpdatedState(canReact)
    val gaze by rememberUpdatedState(onGaze)
    val resetSeq by StagePositionStore.resetSeq.collectAsState()
    var position by remember { mutableStateOf(StagePositionStore.load(context)) }
    var dragging by remember { mutableStateOf(false) }
    LaunchedEffect(resetSeq) {
        if (resetSeq > 0L) position = StageOffset()
    }
    val x by animateFloatAsState(position.x, label = "stageX")
    val y by animateFloatAsState(position.y, label = "stageY")
    val z by animateFloatAsState(position.z, label = "stageZ")
    LaunchedEffect(hovered, dragging, allowHover) {
        if (allowHover && hovered && !dragging && ready) {
            delay(2200)
            if (ready) react(PetMove.wink)
        }
    }
    return offsetXY(x.dp, y.dp).offset(z = z.dp)
        .onSizeChanged {
            position = position.clamp(it.width / scale, it.height / scale)
        }
        .hoverable(hover)
        .pointerInput(Unit) {
            awaitPointerEventScope {
                while (true) {
                    val event = awaitPointerEvent()
                    when (event.type) {
                        PointerEventType.Enter, PointerEventType.Move -> {
                            val pos = event.changes.firstOrNull()?.position
                            if (pos != null && size.width > 0 && size.height > 0) {
                                val nx = ((pos.x / size.width) * 2f - 1f).coerceIn(-1f, 1f)
                                val ny = (1f - (pos.y / size.height) * 2f).coerceIn(-1f, 1f)
                                gaze(GazeTarget(nx, ny, active = true))
                            }
                        }
                        PointerEventType.Exit -> gaze(GazeTarget())
                        else -> Unit
                    }
                }
            }
        }
        .pointerInput(context) {
            try {
                detectSpatialDragGesture(
                    context,
                    onDragStart = { _, _ -> dragging = true },
                    onDragEnd = {
                        dragging = false
                        StagePositionStore.save(context, position)
                    },
                    onDragCancel = {
                        dragging = false
                        StagePositionStore.save(context, position)
                    },
                ) { event ->
                    val delta = event.dragAmount
                    position = position.move(delta.x / density, delta.y / density, delta.z / density,
                        size.width / density, size.height / density)
                }
            } finally {
                dragging = false
            }
        }
        .combinedClickable(
            onClickLabel = label,
            onClick = { if (canTap) onTap() },
            onDoubleClick = {
                position = StageOffset()
                StagePositionStore.save(context, position)
            },
            onLongClickLabel = "抱抱",
            onLongClick = { if (ready && !dragging) react(PetMove.hug) },
        )
}
