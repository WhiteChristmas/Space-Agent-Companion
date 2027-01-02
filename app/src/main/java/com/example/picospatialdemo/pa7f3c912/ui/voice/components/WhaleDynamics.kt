package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.SkeletonPoseComponent
import com.pico.spatial.core.math.Quat
import com.pico.spatial.core.math.Vector3
import com.example.picospatialdemo.pa7f3c912.ui.voice.Feeling

/** One layered physics simulation for the entire VRM: 16 hair + 7 coupled cloth springs, 20 capsules. */
internal class WhaleDynamics(meshes: List<Pair<Entity, SkeletonPoseComponent>>) {
    private val poses = meshes.map { it.second }
    private val meshNames = meshes.map { it.first.getName() }
    private class Bone(val name: String, val parent: Bone?, val spring: SecondaryPoint?, val inertia: JointInertia?, val hair: Boolean = false) {
        lateinit var point: MotionVec
        lateinit var orientation: MotionRotation
        var bind: MotionVec? = null
        var restLen = 0f
        var scale = 1f
        lateinit var targets: List<SkeletonPoseComponent>
        var input: Quat? = null
        var output: Quat? = null
    }
    private val bones = linkedMapOf<String, Bone>()
    private val segments = mutableListOf<Quad>()
    private data class Quad(val a: Bone, val b: Bone, val r: Float, val torso: Boolean)
    private var reported = false
    private var lastClip: String? = null
    private val body = meshes.singleOrNull { it.first.getName() == "Body" }?.second
    private val source = body ?: poses.first()
    private val batchedHair = meshes.singleOrNull { it.first.getName() == "Hair" }
        ?.takeIf { meshNames.none { name -> name.startsWith("Spring_") && "_hair_" in name } }?.second
    private val names = source.getJointNames().toSet()
    private val pleatNeighbors = mapOf(
        "DS_skirtFold_C_LowerL" to listOf("DS_skirtFold_L_Lower", "DS_skirtFold_R_Lower"),
        "DS_skirtFold_L_Lower" to listOf("DS_skirtFold_C_LowerL", "DS_skirt_1_02", "DS_skirt_5_02"),
        "DS_skirtFold_R_Lower" to listOf("DS_skirtFold_C_LowerL", "DS_skirt_6_02", "DS_skirt_8_02"),
        "DS_skirt_1_02" to listOf("DS_skirtFold_L_Lower", "DS_skirt_5_02"),
        "DS_skirt_5_02" to listOf("DS_skirtFold_L_Lower", "DS_skirt_1_02"),
        "DS_skirt_6_02" to listOf("DS_skirtFold_R_Lower", "DS_skirt_8_02"),
        "DS_skirt_8_02" to listOf("DS_skirtFold_R_Lower", "DS_skirt_6_02"),
    )

    private fun targets(name: String): List<SkeletonPoseComponent> {
        if (body != null && (name.startsWith("shoulder.") || name.startsWith("upper_arm.") ||
            name.startsWith("lower_arm.") || name.startsWith("hand."))) return listOf(body)
        if (batchedHair != null && name.startsWith("DS_hair_")) return listOf(batchedHair)
        val ids = when {
            name.startsWith("DS_skirt") -> setOf("59")
            name.startsWith("DS_hair_01") -> setOf("01","32","47","48")
            name.startsWith("DS_hair_31") -> setOf("04","31")
            name.startsWith("DS_hair_51") -> setOf("03","51")
            name.startsWith("DS_hair_56") -> setOf("30","56","57")
            name.startsWith("DS_hair_40") -> setOf("13","14","19","20","40","42")
            else -> return poses
        }
        val selected = poses.filterIndexed { i,_ -> ids.any { meshNames[i].startsWith("Spring_${it}_") } }
        return if (selected.size == ids.size) selected else poses
    }
    private fun add(name: String, parent: String? = null, spring: SecondaryPoint? = null, hair: Boolean = false, smooth: Boolean = false) {
        if (name !in names || (parent != null && parent !in bones)) return
        bones[name] = Bone(name, bones[parent], spring, if (smooth) JointInertia() else null, hair).also { it.targets = targets(name) }
    }
    private fun segment(a: String, b: String, r: Float, torso: Boolean = false) {
        segments.add(Quad(bones[a] ?: return, bones[b] ?: return, r, torso))
    }
    init {
        add("hips")
        add("spine","hips", smooth=true)
        add("chest","spine", smooth=true)
        add("neck","chest", smooth=true)
        add("head","neck")
        segment("hips","spine",.090f, torso=true)
        segment("neck","head",.042f, torso=true)
        segment("spine","chest",.095f, torso=true)
        segment("chest","neck",.075f, torso=true)
        for (s in listOf("L","R")) {
            add("shoulder.$s","chest", smooth=true)
            add("upper_arm.$s","shoulder.$s", smooth=true)
            add("lower_arm.$s","upper_arm.$s", smooth=true)
            add("hand.$s","lower_arm.$s", smooth=true)
            add("middle_proximal.$s","hand.$s")
            add("upper_leg.$s","hips")
            add("lower_leg.$s","upper_leg.$s")
            add("foot.$s","lower_leg.$s")
            add("toes.$s","foot.$s")
            segment("shoulder.$s","upper_arm.$s",.048f)
            segment("hips","upper_leg.$s",.073f)
            segment("foot.$s","toes.$s",.041f)
            segment("upper_arm.$s","lower_arm.$s",.075f)
            segment("lower_arm.$s","hand.$s",.065f)
            segment("hand.$s","middle_proximal.$s",.059f)
            segment("upper_leg.$s","lower_leg.$s",.092f)
            segment("lower_leg.$s","foot.$s",.067f)
            add("DS_skirtFold_${s}_Upper","hips")
            add("DS_skirtFold_${s}_Lower","DS_skirtFold_${s}_Upper", SecondaryPoint(false, gravityY = -.0018f))
        }
        add("DS_skirtFold_C_UpperL","hips")
        add("DS_skirtFold_C_UpperR","DS_skirtFold_C_UpperL")
        add("DS_skirtFold_C_LowerL","DS_skirtFold_C_UpperR", SecondaryPoint(false, gravityY = -.0018f))
        for (i in listOf(1, 5, 6, 8)) {
            add("DS_skirt_${i}_01","hips")
            add("DS_skirt_${i}_02","DS_skirt_${i}_01", SecondaryPoint(false, gravityY = -.0018f))
        }
        for (id in listOf("01_1","01_2","01_3","31_1","51_1","56_1","40_1","40_2")) {
            val prefix = "DS_hair_${id}_0"
            add(prefix+"1","head")
            add(prefix+"2",prefix+"1", SecondaryPoint(true, stiffness = 340f, damping = 25f, cap = .013f, gravityY = -.002f, margin = .006f), hair = true)
            add(prefix+"3",prefix+"2", SecondaryPoint(true, stiffness = 205f, damping = 17f, cap = .025f, gravityY = -.004f, margin = .008f), hair = true)
        }
    }
    fun restoreRotations() {
        for (b in bones.values) {
            val old = b.output ?: continue
            val q = source.getJointTransform(b.name)?.quaternion ?: continue
            if (kotlin.math.abs(q.x*old.x+q.y*old.y+q.z*old.z+q.w*old.w) > .9999999f) {
                val raw = b.input ?: continue
                for (pose in b.targets) pose.setJointRotation(b.name, raw)
            }
            b.output = null
        }
    }
    private val emphasis = WhaleSpeechMotion()
    fun step(dt: Float, clip: String?, level: Float, feeling: Feeling, greetingFold: Float) {
        emphasis.step(dt, clip, level, feeling)
        val changed = clip != lastClip && lastClip != null
        lastClip = clip
        for (b in bones.values) {
            val local = source.getJointTransform(b.name) ?: return
            val q = local.quaternion
            val raw = MotionRotation(MotionVec(q.x,q.y,q.z),q.w)
            val rotation = emphasis.apply(b.name, b.inertia?.step(raw,dt,changed) ?: raw)
            if (rotation !== raw) {
                val out = Quat(rotation.v.x,rotation.v.y,rotation.v.z,rotation.w)
                b.input = q
                b.output = out
                for (pose in b.targets) pose.setJointRotation(b.name,out)
            }
            val p = local.position
            val point = b.bind ?: MotionVec(p.x,p.y,p.z)
            if (b.spring != null && b.bind == null) {
                b.bind = point
                b.restLen = point.length()
            }
            val parent = b.parent
            val parentScale = parent?.scale ?: 1f
            b.scale = parentScale * local.scale.x
            b.point = if (parent == null) point else parent.point + parent.orientation.rotate(point * parentScale)
            b.orientation = if (parent == null) rotation else parent.orientation * rotation
        }
        if (!reported) {
            reported = true
            android.util.Log.i("WhaleDynamics", "Active: springs=${bones.values.count { it.spring != null }}, capsules=${segments.size}")
        }
        val obstacles = segments.map { (a,b,r,torso) -> BodyCapsule(a.point,b.point,r,torso) }
        val prevCloth = bones.values.filter { it.spring != null && !it.hair }.associate { it.name to it.spring!!.lastOffset }
        for (b in bones.values) {
            val spring = b.spring ?: continue
            val parent = checkNotNull(b.parent)
            val nbDelta = if (!b.hair) {
                val nbs = pleatNeighbors[b.name].orEmpty().mapNotNull { prevCloth[it] }
                if (nbs.isNotEmpty()) nbs.fold(MotionVec.ZERO) { acc, v -> acc + v } * (1f / nbs.size) else null
            } else null
            // Bones are registered parent first, so tips see this frame's mid offsets.
            spring.step(b.point, dt, obstacles, nbDelta, if (!b.hair) parent.point else null, b.restLen, parent.spring)
            val delta = spring.relativeOffset(parent.spring)
            val travel = greetingSpringScale(b.name, greetingFold)
            val local = parent.orientation.inverse().rotate(delta) * (travel / parent.scale.coerceAtLeast(.1f))
            publish(b, b.bind!! + local)
        }
    }
    private fun publish(b: Bone, p: MotionVec) {
        val value = Vector3(p.x,p.y,p.z)
        for (pose in b.targets) pose.setJointPosition(b.name,value)
    }
    fun close() {
        restoreRotations()
        for (b in bones.values) b.bind?.let { publish(b,it) }
    }
}
