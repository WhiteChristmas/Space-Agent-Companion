package com.example.picospatialdemo.pa7f3c912

import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.picospatialdemo.pa7f3c912.platform.SpatialApplication
import com.example.picospatialdemo.pa7f3c912.ui.voice.MascotStageScreen
import com.example.picospatialdemo.pa7f3c912.ui.voice.VoicePanelScreen
import com.example.picospatialdemo.pa7f3c912.ui.voice.resolveStageDimensions
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.foundation.dsl.DefaultWindowContainer
import com.pico.spatial.ui.foundation.dsl.Form
import com.pico.spatial.ui.foundation.dsl.Placement
import com.pico.spatial.ui.foundation.dsl.SpatialAppScope
import com.pico.spatial.ui.foundation.dsl.WindowContainer
import com.pico.spatial.ui.foundation.dsl.WindowContainerSize
import com.pico.spatial.ui.platform.LengthUnit
import com.pico.spatial.ui.platform.LocalPhysicalLengthConverter
import com.pico.spatial.ui.platform.resize.ContainerResizeType

const val MAIN_WINDOW_ID = "YourPlanarWindowContainer"
const val PANEL_WINDOW_ID = "NaiwaPanelWindow"
const val PANEL_WINDOW_TAG = "naiwa-panel"

fun mainApp(scope: SpatialAppScope) =
    with(scope) {
        val voiceViewModel = (context.applicationContext as SpatialApplication).voiceViewModel

        DefaultWindowContainer {
            PicoTheme {
                val state by voiceViewModel.uiState.collectAsStateWithLifecycle()
                val converter = LocalPhysicalLengthConverter.current
                val dpPerMeter = remember(converter) {
                    val m = converter.dpToLength(1000.dp, LengthUnit.Meters)
                    if (m.isFinite() && m > 0.05f) 1000f / m else 1250f
                }
                val assets = LocalContext.current.assets
                val files = remember(assets) { assets.list("").orEmpty().toSet() }
                val portrait = "${state.role.id}-portrait.glb" in files
                val isWhale = portrait && state.role.id == "whale"
                val dims = resolveStageDimensions(
                    heightMeters = state.characterHeightM,
                    isPortrait = portrait,
                    isWhale = isWhale,
                    dpPerMeter = dpPerMeter,
                )
                MascotStageScreen(
                    viewModel = voiceViewModel,
                    modifier = Modifier.windowConstraints(
                        width = dims.windowWidthDp.dp,
                        height = dims.windowHeightDp.dp,
                        depth = dims.windowDepthDp.dp,
                    ),
                )
            }
        }

        WindowContainer(
            id = PANEL_WINDOW_ID,
            form = Form.Planar,
            defaultSize = WindowContainerSize(width = 760.dp, height = 620.dp),
            resizeType = ContainerResizeType.ContentMinSize,
            enableMaterialBackground = true,
            placement = {
                val main = containers.firstOrNull { it.id == MAIN_WINDOW_ID }
                if (main != null) Placement.right(main, offset = 120.dp)
                else Placement.none()
            },
        ) {
            PicoTheme {
                VoicePanelScreen(
                    viewModel = voiceViewModel,
                    modifier = Modifier.windowConstraints(minWidth = 640.dp, minHeight = 480.dp),
                )
            }
        }
    }
