package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.PowerManager
import android.util.Log
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import com.example.picospatialdemo.pa7f3c912.BuildConfig
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest

/** The spatial window may outlive the interactive display. Don't wait for
 * another rendered frame to cancel the animation controllers. */
@Composable
internal fun rememberMotionDisplay(): StateFlow<Boolean> {
    val context = LocalContext.current.applicationContext
    val power = remember(context) { requireNotNull(context.getSystemService(PowerManager::class.java)) }
    val display = remember(power) { MutableStateFlow(power.isInteractive) }
    DisposableEffect(context, display) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                display.value = power.isInteractive
                if (BuildConfig.DEBUG) Log.i("NaiwaRig", "Display interactive=${display.value}")
            }
        }
        val filter = IntentFilter(Intent.ACTION_SCREEN_ON).apply { addAction(Intent.ACTION_SCREEN_OFF) }
        context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        display.value = power.isInteractive
        onDispose { context.unregisterReceiver(receiver) }
    }
    return display
}

internal suspend fun StateFlow<Boolean>.whileInteractive(play: suspend () -> Unit) {
    collectLatest { active -> if (active) play() }
}

@Composable
internal fun MotionEffect(display: StateFlow<Boolean>, vararg keys: Any?, play: suspend () -> Unit) {
    LaunchedEffect(display, *keys) { display.whileInteractive(play) }
}
