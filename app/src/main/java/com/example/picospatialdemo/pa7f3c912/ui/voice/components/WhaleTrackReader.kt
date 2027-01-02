package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import android.content.res.AssetManager
import org.json.JSONObject
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel

/** Read just the V51 application-driven samplers. Geometry and textures stay with PICO. */
internal fun loadWhaleTracks(assets: AssetManager, name: String): WhaleTracks? =
    assets.openFd(name).use { asset ->
        FileInputStream(asset.fileDescriptor).channel.use { file ->
            // GLBs are stored uncompressed. Map the APK entry without copying the textures.
            val bytes = file.map(FileChannel.MapMode.READ_ONLY, asset.startOffset, asset.length)
            readWhaleTracks(bytes.order(ByteOrder.LITTLE_ENDIAN))
        }
    }

private fun readWhaleTracks(data: ByteBuffer): WhaleTracks? {
    require(data.int == 0x46546C67 && data.int == 2 && data.int == data.limit())
    val length = data.int
    require(data.int == 0x4E4F534A && length in 1..(data.remaining() - 8))
    val text = ByteArray(length).also { data.get(it) }.toString(Charsets.UTF_8)
    // Older portraits, including the V19 control, use only standard animation channels.
    if (!text.contains("\"picoChannels\"")) return null
    val doc = JSONObject(text)
    val byteLength = data.int
    require(data.int == 0x004E4942 && data.remaining() == byteLength)
    val bin = data.position()
    val accessors = doc.getJSONArray("accessors")
    val views = doc.getJSONArray("bufferViews")

    fun floats(index: Int, width: Int): FloatArray {
        val a = accessors.getJSONObject(index)
        require(a.getInt("componentType") == 5126 && !a.has("sparse"))
        require(a.getString("type") == if (width == 1) "SCALAR" else "VEC3")
        val view = views.getJSONObject(a.getInt("bufferView"))
        require(view.getInt("buffer") == 0 && view.optInt("byteStride", width * 4) == width * 4)
        val count = a.getInt("count")
        val start = view.optLong("byteOffset", 0)
        val offset = a.optLong("byteOffset", 0)
        val size = view.getInt("byteLength")
        require(start in 0L..byteLength.toLong() && size in 0..byteLength && start + size <= byteLength)
        require(count > 0 && offset in 0L..size.toLong() && offset + count.toLong() * width * 4 <= size)
        data.position(bin + (start + offset).toInt())
        return FloatArray(count * width).also { data.asFloatBuffer().get(it) }
    }

    val nodes = doc.getJSONArray("nodes")
    val meshes = doc.getJSONArray("meshes")
    val targets = linkedMapOf<String, List<String>>()
    val offsets = mutableMapOf<String, Int>()
    var next = WhaleTracks.FIRST_WEIGHT
    val clips = mutableMapOf<String, List<WhaleChannel>>()
    val animations = doc.getJSONArray("animations")
    for (i in 0 until animations.length()) {
        val clip = animations.getJSONObject(i)
        val channels = clip.optJSONObject("extras")?.optJSONArray("picoChannels") ?: continue
        val samplers = clip.getJSONArray("samplers")
        val tracks = List(channels.length()) { j ->
            val channel = channels.getJSONObject(j)
            val sampler = samplers.getJSONObject(channel.getInt("sampler"))
            require(sampler.optString("interpolation", "LINEAR") == "LINEAR")
            val target = channel.getJSONObject("target")
            val node = nodes.getJSONObject(target.getInt("node"))
            val name = node.getString("name")
            val times = floats(sampler.getInt("input"), 1)
            val output = sampler.getInt("output")
            when (val path = target.getString("path")) {
                "weights" -> {
                    val keys = targets.getOrPut(name) {
                        val list = meshes.getJSONObject(node.getInt("mesh"))
                            .getJSONObject("extras").getJSONArray("targetNames")
                        offsets[name] = next
                        next += list.length()
                        List(list.length()) { list.getString(it) }
                    }
                    WhaleChannel(offsets.getValue(name), keys.size, times, floats(output, 1))
                }
                "translation", "scale" -> {
                    require(name == "ContactShadow")
                    WhaleChannel(if (path == "translation") 0 else 3, 3, times, floats(output, 3))
                }
                else -> error("Unsupported portrait animation path $path")
            }
        }
        clips[clip.getString("name")] = tracks
    }
    require(targets.isNotEmpty())
    val grip = doc.getJSONObject("asset").optJSONObject("extras")?.optJSONArray("greetingGrip")
    return WhaleTracks(targets, clips, gripEnabled = grip != null && grip.length() > 0)
}
