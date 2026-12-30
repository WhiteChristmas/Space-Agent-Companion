package com.example.picospatialdemo.pa7f3c912.ui.voice.components

import kotlin.math.exp
import kotlin.math.sqrt

// Model metres, before stage/character scaling.
internal data class MotionVec(val x: Float, val y: Float, val z: Float) {
    operator fun plus(b: MotionVec) = MotionVec(x + b.x, y + b.y, z + b.z)
    operator fun minus(b: MotionVec) = MotionVec(x - b.x, y - b.y, z - b.z)
    operator fun times(k: Float) = MotionVec(x * k, y * k, z * k)
    fun dot(b: MotionVec) = x*b.x + y*b.y + z*b.z
    fun cross(b: MotionVec) = MotionVec(y*b.z-z*b.y, z*b.x-x*b.z, x*b.y-y*b.x)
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

internal class BodyCapsule(private val start: MotionVec, end: MotionVec, val radius: Float) {
    private val axis = end - start
    private val invLength2 = 1f / axis.dot(axis).coerceAtLeast(1e-9f)
    fun distanceVector(p: MotionVec): MotionVec {
        val d = p - start
        return d - axis * (d.dot(axis) * invLength2).coerceIn(0f, 1f)
    }
}

internal class SecondaryPoint(private val hair: Boolean) {
    private var position: MotionVec? = null
    private var velocity = MotionVec.ZERO
    fun step(anchor: MotionVec, dt: Float, obstacles: List<BodyCapsule>): MotionVec {
        val cap = if (hair) .022f else .014f
        val stiffness = if (hair) 245f else 350f
        var p = position ?: anchor
        val delta = p - anchor
        if (dt !in .0001f.. .1f || delta.dot(delta) > .15f * .15f) {
            position = anchor
            velocity = MotionVec.ZERO
            return MotionVec.ZERO
        }
        var remaining = dt
        while (remaining > 0f) {
            val h = minOf(remaining, 1f / 120f)
            velocity = velocity + ((anchor - p) * stiffness - velocity * 22f) * h
            p += velocity * h
            remaining -= h
        }
        p = anchor + (p - anchor).limit(cap)
        for (body in obstacles) {
            val d = body.distanceVector(p)
            val n = d.dot(d)
            // A fold represents a wider strip of fabric than a lock of hair.
            val radius = body.radius + if (hair) .008f else .05f
            if (n >= radius * radius) continue
            val normal = if (n > 1e-10f) d * (1f / sqrt(n)) else MotionVec(0f, 0f, if (hair) -1f else 1f)
            p += normal * (radius - sqrt(n))
            velocity -= normal * (1.12f * minOf(0f, velocity.dot(normal)))
        }
        val offset = (p - anchor).limit(cap)
        position = anchor + offset
        return offset
    }
}
