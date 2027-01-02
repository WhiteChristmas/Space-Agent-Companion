package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import android.content.Context
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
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
import com.example.picospatialdemo.pa7f3c912.BuildConfig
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

internal class StageDrag {
    private var origin: StageOffset? = null
    var consumed = false
        private set

    fun press() { if (origin == null) consumed = false }
    fun start(position: StageOffset) {
        origin = position
        consumed = true
    }
    fun finish(): StageOffset? = origin.also { origin = null }
}

internal fun whaleTouch(x: Float, y: Float, repeat: Int = 0): PetMove? {
    val i = (repeat.coerceAtLeast(0)) % 3
    return when {
        y in -.48f..-.25f && kotlin.math.abs(x) <= .13f -> listOf(PetMove.wink, PetMove.pat, PetMove.laugh)[i]
        y in -.24f..-.12f && kotlin.math.abs(x) in .07f.. .18f -> listOf(PetMove.shy, PetMove.shrug, PetMove.nod)[i]
        y in -.12f.. .09f && kotlin.math.abs(x) in .145f.. .28f -> listOf(PetMove.hello, PetMove.wave, PetMove.cheer)[i]
        else -> null
    }
}

// A press only records the hit. Drag, double tap, cancellation or sleep must
// never advance the next reaction for that region.
internal class WhaleTouches {
    private val counts = mutableMapOf<PetMove, Int>()
    var point: Pair<Float, Float>? = null

    fun accept(): PetMove? {
        val (x, y) = point ?: return null
        point = null
        val zone = whaleTouch(x, y) ?: return null
        val index = counts[zone] ?: 0
        counts[zone] = (index + 1) % 3
        return whaleTouch(x, y, index)
    }
}

internal data class StageInteraction(val input: Modifier, val placement: Modifier)

@Composable
internal fun Modifier.stageInteraction(
    label: String,
    canTap: Boolean,
    canReact: Boolean,
    allowHover: Boolean,
    onTap: () -> Unit,
    onReact: (PetMove) -> Unit,
    onDrop: () -> Unit,
    onGaze: (GazeTarget) -> Unit = {},
    regionalTap: Boolean = false,
    interactive: Boolean = true,
    hemEnabled: Boolean = false,
    hemPose: Pose = Pose(),
    hemExtentDp: Float = 412f,
    grip: HemGrip,
): StageInteraction {
    val context = LocalContext.current
    val scale = LocalDensity.current.density
    val hover = remember { MutableInteractionSource() }
    val hovered by hover.collectIsHoveredAsState()
    val react by rememberUpdatedState(onReact)
    val ready by rememberUpdatedState(canReact)
    val gaze by rememberUpdatedState(onGaze)
    val drop by rememberUpdatedState(onDrop)
    val gesture = remember { StageDrag() }
    val touches = remember(grip, interactive) { WhaleTouches() }
    val allowHem by rememberUpdatedState(hemEnabled)
    val currentPose by rememberUpdatedState(hemPose)
    val currentHemExtentDp by rememberUpdatedState(hemExtentDp)
    var boxSize by remember { mutableStateOf(androidx.compose.ui.unit.IntSize.Zero) }
    var hitHem by remember { mutableStateOf(false) }
    var pulling by remember { mutableStateOf(false) }
    fun releaseHem() {
        grip.release(HemGrip.Source.PLANE)
        hitHem = false
        pulling = false
    }
    LaunchedEffect(hemEnabled, grip) {
        if (!hemEnabled) {
            hitHem = false
            // Leave pulling set until up so a cancelled grip cannot turn into a stage drag.
            grip.reset()
        }
    }
    var pressed by remember { mutableStateOf(false) }
    val resetSeq by StagePositionStore.resetSeq.collectAsState()
    var position by remember { mutableStateOf(StagePositionStore.load(context)) }
    fun modelPoint(x: Float, y: Float): Pair<Float, Float>? {
        if (boxSize.width <= 0 || boxSize.height <= 0) return null
        val pose = currentPose
        val extent = currentHemExtentDp * scale * pose.scale
        return Pair(
            (x - boxSize.width / 2f - (position.x + pose.side) * scale) / extent,
            (y - boxSize.height / 2f - (position.y - pose.lift) * scale) / extent,
        )
    }
    fun isPointOnHem(x: Float, y: Float) = modelPoint(x, y)?.let { hitsHem(it.first, it.second) } == true
    var dragging by remember { mutableStateOf(false) }
    var handledReset by remember { mutableStateOf(resetSeq) }
    LaunchedEffect(resetSeq) {
        if (handledReset != resetSeq) {
            handledReset = resetSeq
            gesture.finish()
            dragging = false
            position = StageOffset()
        }
    }
    val touchScale by animateFloatAsState(
        when { pulling || hitHem -> 1f; dragging -> 1.035f; pressed -> .955f; else -> 1f },
        animationSpec = spring(dampingRatio = .53f, stiffness = 520f), label = "touch"
    )
    LaunchedEffect(hovered, dragging, pressed, allowHover, interactive, grip) {
        if (interactive && allowHover && hovered && !dragging && !pressed && ready) {
            delay(2200)
            if (ready) react(PetMove.wink)
        }
    }
    // Keep the pointer surface stationary. Only the model travels under the ray.
    val placement = Modifier.offsetXY(position.x.dp, position.y.dp)
        .offset(z = position.z.dp)
        .graphicsLayer { scaleX = touchScale; scaleY = touchScale }
    val input = this
        .onSizeChanged {
            boxSize = it
            position = position.clamp(it.width / scale, it.height / scale)
        }
        .hoverable(hover)
        .pointerInput(grip, interactive) {
            if (!interactive) return@pointerInput
            awaitPointerEventScope {
                while (true) {
                    val event = awaitPointerEvent(PointerEventPass.Initial)
                    if (event.type == PointerEventType.Press && !dragging) {
                        gesture.press()
                        val point = event.changes.firstOrNull()?.position
                        touches.point = point?.let { modelPoint(it.x, it.y) }
                        hitHem = allowHem && point != null && isPointOnHem(point.x, point.y)
                    }
                    pressed = event.changes.any { it.pressed }
                    if (!pressed && !dragging) hitHem = false
                    when (event.type) {
                        PointerEventType.Enter, PointerEventType.Move -> {
                            val pos = if (dragging) null else event.changes.firstOrNull()?.position
                            if (pos != null && size.width > 0 && size.height > 0) {
                                val nx = (((pos.x - position.x * density) / size.width) * 2f - 1f).coerceIn(-1f, 1f)
                                val ny = (1f - ((pos.y - position.y * density) / size.height) * 2f).coerceIn(-1f, 1f)
                                gaze(GazeTarget(nx, ny, active = true))
                            }
                        }
                        PointerEventType.Exit -> gaze(GazeTarget())
                        else -> Unit
                    }
                }
            }
        }
        .combinedClickable(
            enabled = interactive,
            interactionSource = hover, indication = null,
            onClickLabel = label,
            onClick = {
                if (canTap && !gesture.consumed && !dragging) {
                    val move = if (regionalTap && ready) touches.accept() else null
                    if (move != null) react(move) else onTap()
                }
            },
            onDoubleClick = {
                if (!gesture.consumed && !dragging) {
                    position = StageOffset()
                    StagePositionStore.save(context, position)
                }
            },
            onLongClickLabel = "抱抱",
            onLongClick = { if (ready && !dragging && !gesture.consumed) react(PetMove.hug) },
        )
        .pointerInput(context, resetSeq, grip, hemExtentDp, interactive) {
            if (!interactive) return@pointerInput
            try {
                detectSpatialDragGesture(
                    context,
                    onDragStart = { startOffset, _ ->
                        touches.point = null
                        pulling = allowHem && (hitHem || isPointOnHem(startOffset.x, startOffset.y))
                        if (pulling) grip.start(HemGrip.Source.PLANE)
                        if (BuildConfig.DEBUG) {
                            android.util.Log.i(
                                "PortraitPreview",
                                "StageDrag start: pulling=$pulling, hitHem=$hitHem, allowHem=$allowHem, start=(${startOffset.x.toInt()},${startOffset.y.toInt()}), box=${boxSize.width}x${boxSize.height}",
                            )
                        }
                        gesture.start(position)
                        dragging = true
                        gaze(GazeTarget())
                    },
                    onDragEnd = {
                        releaseHem()
                        dragging = false
                        val origin = gesture.finish()
                        if (origin != null && origin != position) {
                            StagePositionStore.save(context, position)
                            if (ready) drop()
                        }
                    },
                    onDragCancel = {
                        releaseHem()
                        dragging = false
                        gesture.finish()?.let { position = it }
                    },
                ) { event ->
                    val delta = event.dragAmount
                    if (pulling) {
                        if (allowHem) {
                            grip.move(HemGrip.Source.PLANE, delta.x, delta.y, density, currentHemExtentDp)
                        }
                    } else {
                        position = position.move(delta.x / density, delta.y / density, delta.z / density,
                            size.width / density, size.height / density)
                    }
                }
            } finally {
                releaseHem()
                dragging = false
                pressed = false
                gesture.finish()?.let { position = it }
            }
        }
    return StageInteraction(input, placement)
}
