package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.sqrt

// Model metres, before stage/character scaling.
internal data class MotionVec(val x: Float, val y: Float, val z: Float) {
    operator fun plus(b: MotionVec) = MotionVec(x + b.x, y + b.y, z + b.z)
    operator fun minus(b: MotionVec) = MotionVec(x - b.x, y - b.y, z - b.z)
    operator fun times(k: Float) = MotionVec(x * k, y * k, z * k)
    fun dot(b: MotionVec) = x*b.x + y*b.y + z*b.z
    fun cross(b: MotionVec) = MotionVec(y*b.z-z*b.y, z*b.x-x*b.z, x*b.y-y*b.x)
    fun length() = sqrt(dot(this))
    fun limit(cap: Float): MotionVec {
        val n = dot(this)
        return if (n > cap*cap) this * (cap / sqrt(n)) else this
    }
    companion object { val ZERO = MotionVec(0f, 0f, 0f) }
}

internal data class MotionRotation(val v: MotionVec, val w: Float) {
    fun inverse() = MotionRotation(v * -1f, w)
    fun rotate(a: MotionVec): MotionVec {
        val t = v.cross(a) * 2f
        return a + t * w + v.cross(t)
    }
    operator fun times(b: MotionRotation): MotionRotation {
        val p = b.v * w + v * b.w + v.cross(b.v)
        val s = w*b.w - v.dot(b.v)
        val k = 1f / sqrt((p.dot(p) + s*s).coerceAtLeast(1e-10f))
        return MotionRotation(p * k, s * k)
    }
    fun shortVector() = if (w < 0f) v * -1f else v
}

// Decay a rotation offset and carry the outgoing angular velocity across interruptions.
internal class JointInertia {
    private var previous: MotionRotation? = null
    private var velocity = MotionVec.ZERO
    private var residual = MotionVec.ZERO
    private var speed = MotionVec.ZERO
    private var age = 1f
    fun step(raw: MotionRotation, dt: Float, changed: Boolean): MotionRotation {
        val last = previous
        if (last == null || dt !in .0001f.. .1f) {
            previous = raw
            velocity = MotionVec.ZERO
            age = 1f
            return raw
        }
        if (changed) {
            residual = (raw.inverse() * last).shortVector()
            speed = velocity.limit(2.5f)
            age = 0f
        }
        age += dt
        val result = if (age < .32f) {
            val decay = exp(-26f * age)
            val d = ((residual + (speed + residual * 26f) * age) * decay).limit(.9999f)
            raw * MotionRotation(d, sqrt(1f - d.dot(d)))
        } else raw
        velocity = (last.inverse() * result).shortVector() * (1f / dt)
        previous = result
        return result
    }
}

internal class BodyCapsule(
    private val start: MotionVec,
    end: MotionVec,
    val radius: Float,
    val torso: Boolean = false,
) {
    private val axis = end - start
    private val invLength2 = 1f / axis.dot(axis).coerceAtLeast(1e-9f)
    fun distanceVector(p: MotionVec): MotionVec {
        val d = p - start
        return d - axis * (d.dot(axis) * invLength2).coerceIn(0f, 1f)
    }
}

internal class SecondaryPoint(
    private val hair: Boolean,
    private val stiffness: Float = if (hair) 245f else 350f,
    private val damping: Float = 22f,
    private val cap: Float = if (hair) .022f else .014f,
    private val gravityY: Float = 0f,
    private val margin: Float = if (hair) .008f else .05f,
) {
    private var position: MotionVec? = null
    private var previousParent: MotionVec? = null
    private var velocity = MotionVec.ZERO
    var lastOffset: MotionVec = MotionVec.ZERO
        private set

    // The joint hierarchy already applies the mid strand's displacement.
    fun relativeOffset(parent: SecondaryPoint?) = if (parent == null) lastOffset else lastOffset - parent.lastOffset

    fun step(
        anchor: MotionVec,
        dt: Float,
        obstacles: List<BodyCapsule>,
        neighborDelta: MotionVec? = null,
        parentAnchor: MotionVec? = null,
        restLen: Float = 0f,
        parentSpring: SecondaryPoint? = null,
    ): MotionVec {
        var p = position ?: anchor
        // An interrupted sit can travel over 15 cm per frame at 30 Hz.
        val from = p - lastOffset
        val travel = anchor - from
        val threshold = maxOf(.15f, 7f * dt)
        if (dt !in .0001f.. .1f || travel.dot(travel) > threshold * threshold) {
            position = anchor
            previousParent = null
            velocity = MotionVec.ZERO
            lastOffset = MotionVec.ZERO
            return MotionVec.ZERO
        }
        val grav = if (anchor.y > .08f) gravityY else 0f
        // Feed the animated path to the spring, limiting lag at every substep.
        val count = ceil(dt * 120f).toInt()
        val h = dt / count
        val pull = neighborDelta?.times(h * (.28f * stiffness + 48f))
        val parent = parentAnchor?.takeIf { !hair && restLen > 1e-4f }
        val prior = previousParent
        for (i in 1..count) {
            val target = if (i == count) anchor else from + travel * (i.toFloat() / count)
            val d = (target - p).limit(cap)
            velocity = velocity * (1f - damping * h).coerceAtLeast(0f) +
                MotionVec(d.x, d.y + grav, d.z) * (h * stiffness)
            if (pull != null) velocity += pull
            p += velocity * h
            if (parent != null) {
                val pivot = if (i == count || prior == null) parent else prior + (parent - prior) * (i.toFloat() / count)
                p = pivot + (p - pivot).limit(restLen * 1.02f)
            }
            p = target + (p - target).limit(cap)
        }
        previousParent = parent
        var origin = anchor
        for (body in obstacles) {
            if (body.torso && !hair) continue
            val d = body.distanceVector(p)
            val n = d.dot(d)
            val radius = body.radius + margin
            if (n >= radius * radius) continue
            var normal = if (n > 1e-10f) d * (1f / sqrt(n)) else MotionVec(0f, 0f, if (hair) -1f else 1f)
            p += normal * (radius - sqrt(n))
            val proposed = p - origin
            if (proposed.dot(proposed) > cap * cap) {
                // Reserve normal clearance before applying the travel limit.
                // Deep contact may use the parent's outward motion as support.
                var axisDelta = body.distanceVector(origin)
                var distance = axisDelta.length()
                if (origin === anchor && parentSpring != null && radius - distance > cap &&
                    axisDelta.dot(parentSpring.lastOffset) > 0f) {
                    origin = anchor + parentSpring.lastOffset
                    axisDelta = body.distanceVector(origin)
                    distance = axisDelta.length()
                }
                if (distance > 1e-5f) normal = axisDelta * (1f / distance)
                val push = minOf(cap, radius - distance)
                val delta = p - origin
                val tangent = delta - normal * delta.dot(normal)
                p = origin + normal * push + tangent.limit(sqrt((cap * cap - push * push).coerceAtLeast(0f)))
            }
            velocity -= normal * (1.12f * minOf(0f, velocity.dot(normal)))
        }
        p = origin + (p - origin).limit(cap)
        position = p
        lastOffset = p - anchor
        return lastOffset
    }
}
