package com.example.picospatialdemo.pa7f3c912.ui.voice

const val MIN_CHARACTER_HEIGHT_M = 0.25f
const val DEFAULT_CHARACTER_HEIGHT_M = 0.40f
const val LIFE_SIZE_HEIGHT_M = 1.60f
const val MAX_CHARACTER_HEIGHT_M = 1.65f

private const val MAX_WINDOW_DP = 2660f
private const val VERTICAL_CHROME_DP = 300f
private const val HORIZONTAL_CHROME_DP = 128f
private const val DEPTH_PADDING_DP = 64f
private const val FALLBACK_DP_PER_METER = 1250f

enum class SizePreset(val title: String, val meters: Float) {
    MINI("迷你", 0.30f),
    DESK("桌面", 0.40f),
    LARGE("大号", 0.95f),
    LIFE_SIZE("等身", LIFE_SIZE_HEIGHT_M),
}

fun clampCharacterHeight(meters: Float): Float =
    if (meters.isFinite()) meters.coerceIn(MIN_CHARACTER_HEIGHT_M, MAX_CHARACTER_HEIGHT_M)
    else DEFAULT_CHARACTER_HEIGHT_M

fun nextQuickCharacterHeight(current: Float): Float = when {
    !current.isFinite() || current < 0.70f -> 0.95f
    current < 1.35f -> LIFE_SIZE_HEIGHT_M
    else -> DEFAULT_CHARACTER_HEIGHT_M
}

data class StageDimensions(
    val boxDp: Float,
    val depthDp: Float,
    val windowWidthDp: Float,
    val windowHeightDp: Float,
    val windowDepthDp: Float,
    val hudZDp: Float,
) {
    // Keep the pick surface near the front fabric, behind the dock and inside the volume.
    val gestureZDp get() = minOf(boxDp * .19f, hudZDp - 40f)
    val sideDock get() = boxDp >= 1500f
    val dockXDp get() = if (sideDock) boxDp * .305f else 0f
    val dockRiseDp get() = if (sideDock) boxDp * .54f else 0f
}

fun resolveStageDimensions(
    heightMeters: Float,
    isPortrait: Boolean,
    isWhale: Boolean,
    dpPerMeter: Float,
): StageDimensions {
    val dpm = if (dpPerMeter.isFinite() && dpPerMeter > 100f) dpPerMeter else FALLBACK_DP_PER_METER
    val h = clampCharacterHeight(heightMeters)
    val maxBoxDp = MAX_WINDOW_DP - VERTICAL_CHROME_DP
    val boxDp = (h * dpm).coerceIn(260f, maxBoxDp)
    val depthRatio = when {
        isWhale -> 1.15f
        isPortrait -> 0.75f
        else -> 0.75f
    }
    val depthDp = (boxDp * depthRatio).coerceIn(240f, MAX_WINDOW_DP - DEPTH_PADDING_DP)
    val windowWidthDp = (boxDp + HORIZONTAL_CHROME_DP).coerceIn(500f, MAX_WINDOW_DP)
    val windowHeightDp = (boxDp + VERTICAL_CHROME_DP).coerceIn(640f, MAX_WINDOW_DP)
    val windowDepthDp = (depthDp + DEPTH_PADDING_DP).coerceIn(360f, MAX_WINDOW_DP)
    val hudZDp = minOf(depthDp * .45f, boxDp * .36f, 760f)
    return StageDimensions(
        boxDp = boxDp,
        depthDp = depthDp,
        windowWidthDp = windowWidthDp,
        windowHeightDp = windowHeightDp,
        windowDepthDp = windowDepthDp,
        hudZDp = hudZDp,
    )
}
