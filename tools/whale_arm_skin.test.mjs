import test from "node:test"
import assert from "node:assert/strict"
import {
  decomposeTwist,
  scaleTwist,
  clavicleOffset,
  smoothArmWeights,
  splitForearmTwistWeights,
} from "./whale_arm_skin.mjs"

const DEG = Math.PI / 180
const qAxisAngle = ([ax, ay, az], deg) => {
  const h = deg * DEG * 0.5
  const s = Math.sin(h) / (Math.hypot(ax, ay, az) || 1)
  return [ax * s, ay * s, az * s, Math.cos(h)]
}
const qMul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
]
const qAngleDeg = q => 2 * Math.acos(Math.min(1, Math.abs(q[3]))) / DEG

test("decomposeTwist and scaleTwist isolate axial rotation cleanly", () => {
  const pureTwist = qAxisAngle([1, 0, 0], 90)
  const qt = decomposeTwist(pureTwist, [1, 0, 0])
  assert.ok(Math.abs(qAngleDeg(qt) - 90) < 1e-4)
  const scaled = scaleTwist(qt, 0.55)
  assert.ok(Math.abs(qAngleDeg(scaled) - 49.5) < 1e-4)

  const pureSwing = qAxisAngle([0, 0, 1], 45)
  const qs = decomposeTwist(pureSwing, [1, 0, 0])
  assert.ok(qAngleDeg(qs) < 1e-4)

  const combined = qMul(qAxisAngle([0, 1, 0], 30), qAxisAngle([1, 0, 0], 60))
  const qc = decomposeTwist(combined, [1, 0, 0])
  assert.ok(qAngleDeg(qc) > 50 && qAngleDeg(qc) < 70)
})

test("clavicleOffset stays zero in A-pose and lifts smoothly on raised arms", () => {
  const restL = clavicleOffset(1, [-22, 0, -54])
  assert.deepEqual(restL.shoulder, [0, 0, 0])
  assert.deepEqual(restL.upperArmCounter, [0, 0, 0])

  const restR = clavicleOffset(-1, [-22, 0, 54])
  assert.deepEqual(restR.shoulder, [0, 0, 0])

  const waveL = clavicleOffset(1, [-30, 0, 40])
  assert.ok(waveL.shoulder[2] > 8 && waveL.shoulder[2] <= 12)
  assert.ok(waveL.shoulder[2] * waveL.upperArmCounter[2] < 0)
  assert.ok(waveL.shoulder[1] < 0)
})

test("smoothArmWeights removes hard seam jumps, welds UV duplicates, and protects forbidden joints", () => {
  // 5-vertex strip along X: v0(chest) - v1(chest) - v2(upper_arm) - v3(upper_arm) - v4(neck, forbidden)
  // Plus v5 duplicating v1 at identical position (UV seam).
  const pos = new Float32Array([
    0.05, 1.30, 0.23,
    0.10, 1.30, 0.23,
    0.11, 1.30, 0.23,
    0.18, 1.30, 0.23,
    0.09, 1.35, 0.23,
    0.10, 1.30, 0.23, // UV dup of v1
  ])
  const indices = new Uint16Array([
    0, 1, 2,
    1, 2, 3,
    0, 5, 2,
    2, 3, 4,
  ])
  const chest = 1, uArm = 2, neck = 9
  const joints = new Uint16Array([
    chest, 0, 0, 0,
    chest, 0, 0, 0,
    uArm, 0, 0, 0,
    uArm, 0, 0, 0,
    neck, 0, 0, 0,
    chest, 0, 0, 0,
  ])
  const weights = new Float32Array([
    1, 0, 0, 0,
    1, 0, 0, 0,
    1, 0, 0, 0,
    1, 0, 0, 0,
    1, 0, 0, 0,
    1, 0, 0, 0,
  ])
  const allowed = new Set([chest, uArm])
  const inBand = x => x >= 0.08 && x <= 0.16
  smoothArmWeights(pos, indices, joints, weights, allowed, inBand, 20, 0.55)

  const getW = (v, b) => {
    let s = 0
    for (let k = 0; k < 4; k++) if (joints[4 * v + k] === b) s += weights[4 * v + k]
    return s
  }
  const jump = Math.abs(getW(1, uArm) - getW(2, uArm))
  assert.ok(jump < 0.30, `expected smoothed seam jump < 0.30, got ${jump}`)
  // UV-seam duplicate matches v1 exactly
  assert.ok(Math.abs(getW(1, chest) - getW(5, chest)) < 1e-6)
  assert.ok(Math.abs(getW(1, uArm) - getW(5, uArm)) < 1e-6)
  // Forbidden neck vertex stays 100% untouched
  assert.equal(getW(4, neck), 1)
  // All vertices normalized
  for (let v = 0; v < 6; v++) {
    const sum = weights[4 * v] + weights[4 * v + 1] + weights[4 * v + 2] + weights[4 * v + 3]
    assert.ok(Math.abs(sum - 1) < 1e-6)
  }
})

test("splitForearmTwistWeights distributes sleeve, skin, and cuff weights with normalization", () => {
  const lArm = 5, twist = 10, hand = 6
  const pos = new Float32Array([
    0.34, 1.30, 0.23, // elbow (untouched in sleeve & skin)
    0.55, 1.29, 0.23, // distal sleeve/skin
    0.59, 1.29, 0.23, // cuff
  ])
  const make = () => ({
    joints: new Uint16Array([lArm, 0, 0, 0, lArm, hand, 0, 0, lArm, 0, 0, 0]),
    weights: new Float32Array([1, 0, 0, 0, 0.6, 0.4, 0, 0, 1, 0, 0, 0]),
  })
  const getW = (arr, v, b) => {
    let s = 0
    for (let k = 0; k < 4; k++) if (arr.joints[4 * v + k] === b) s += arr.weights[4 * v + k]
    return s
  }

  const sl = make()
  splitForearmTwistWeights(pos, sl.joints, sl.weights, [[lArm, twist]], "sleeve")
  assert.equal(getW(sl, 0, twist), 0)
  assert.ok(getW(sl, 1, twist) > 0.55)
  assert.ok(Math.abs(getW(sl, 1, hand) - 0.4) < 1e-6)

  const sk = make()
  splitForearmTwistWeights(pos, sk.joints, sk.weights, [[lArm, twist]], "skin")
  assert.equal(getW(sk, 0, twist), 0)
  assert.ok(getW(sk, 1, twist) > 0.55)

  const cf = make()
  splitForearmTwistWeights(pos, cf.joints, cf.weights, [[lArm, twist]], "cuff")
  assert.equal(getW(cf, 0, twist), 0)
  assert.ok(getW(cf, 2, twist) > 0.85)
})
