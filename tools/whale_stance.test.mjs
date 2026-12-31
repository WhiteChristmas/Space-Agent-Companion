import test from "node:test"
import assert from "node:assert/strict"
import { qFromEulerXYZ, qMul, rotVec, stanceTargets, solveStandingStance } from "./whale_stance.mjs"
import { cleanShoeSoleWeights } from "./whale_sculpt.mjs"

// Real DeepSeek-chan.vrm bind link vectors (metres, +X = left, +Y = up, +Z = forward).
const RIG_LINKS = {
  hipL: [0.0794, -0.0397, 0.0],
  thighL: [0.0, -0.3838, -0.0132],
  shinL: [0.0132, -0.4367, -0.0331],
  hipR: [-0.0794, -0.0397, 0.0],
  thighR: [0.0, -0.3838, -0.0132],
  shinR: [-0.0132, -0.4367, -0.0331],
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const len = a => Math.hypot(a[0], a[1], a[2])

function fkLeg(hipOffset, thigh0, shin0, stance, leg) {
  const rHips = qFromEulerXYZ(...stance.hips)
  const rUpper = qMul(rHips, leg.relUpper)
  const rLower = qMul(rUpper, leg.relLower)
  const rFoot = qMul(rLower, leg.relFoot)
  const hipWorld = add(stance.hipPos, rotVec(rHips, hipOffset))
  const kneeWorld = add(hipWorld, rotVec(rUpper, thigh0))
  const ankleWorld = add(kneeWorld, rotVec(rLower, shin0))
  const bindAnkle = add(add(hipOffset, thigh0), shin0)
  return { hipWorld, kneeWorld, ankleWorld, bindAnkle, rFoot }
}

test("unknown clips return null stance targets", () => {
  assert.equal(stanceTargets("sitSeiza", 0.5, 4.0), null)
  assert.equal(stanceTargets("wave", 0.25, 2.0), null)
})

test("idle, listen, and talk lock ankles, keep feet flat, bend knees forward, and counter-balance torso", () => {
  const specs = [
    ["idle", 3.6, 0.03],
    ["listen", 2.6, 0.02],
    ["talk", 1.6, 0.02],
  ]
  for (const [name, duration, minTravel] of specs) {
    let minX = Infinity, maxX = -Infinity
    for (let i = 0; i <= 64; i++) {
      const u = i / 64
      const t = stanceTargets(name, u, duration)
      assert.ok(t, `missing targets for ${name}`)
      const stance = solveStandingStance(RIG_LINKS, t)
      minX = Math.min(minX, stance.hipPos[0])
      maxX = Math.max(maxX, stance.hipPos[0])

      for (const [hip0, thigh0, shin0, leg, side] of [
        [RIG_LINKS.hipL, RIG_LINKS.thighL, RIG_LINKS.shinL, stance.L, "L"],
        [RIG_LINKS.hipR, RIG_LINKS.thighR, RIG_LINKS.shinR, stance.R, "R"],
      ]) {
        const fk = fkLeg(hip0, thigh0, shin0, stance, leg)
        const err = len(sub(fk.ankleWorld, fk.bindAnkle))
        assert.ok(err < 5e-5, `${name} ${side} u=${u}: ankle error ${(err * 1000).toFixed(4)} mm`)

        const footErr = Math.hypot(fk.rFoot[0], fk.rFoot[1], fk.rFoot[2], Math.abs(fk.rFoot[3]) - 1)
        assert.ok(footErr < 1e-6, `${name} ${side} u=${u}: foot tilted ${footErr}`)

        assert.ok(fk.kneeWorld[2] > fk.hipWorld[2] - 0.005, `${name} ${side} u=${u}: knee behind hip`)
        assert.ok(leg.kneeAngleDeg > 2 && leg.kneeAngleDeg < 30, `${name} ${side} u=${u}: kneeAngle ${leg.kneeAngleDeg}`)
      }

      if (Math.abs(stance.hipPos[0]) > 0.002) {
        const torsoRoll = stance.spine[2] + stance.chest[2]
        assert.ok(stance.hips[2] * torsoRoll < 0, `${name} u=${u}: spine/chest roll must oppose hips roll`)
      }
    }
    assert.ok(maxX - minX >= minTravel, `${name} lateral travel ${(maxX - minX) * 1000} mm < ${minTravel * 1000} mm`)
  }
})

test("stance cycles are C1-continuous across the loop seam with centered start/end", () => {
  const eps = 1e-4
  for (const [name, duration] of [["idle", 3.6], ["listen", 2.6], ["talk", 1.6]]) {
    const a = stanceTargets(name, 0, duration)
    const b = stanceTargets(name, 1, duration)
    assert.ok(Math.abs(a.hipX) < 1e-9, `${name} should start centered`)
    assert.ok(Math.abs(a.hipX - b.hipX) < 1e-9)
    assert.ok(Math.abs(a.hips[2] - b.hips[2]) < 1e-9)

    const prev = stanceTargets(name, 1 - eps, duration)
    const next = stanceTargets(name, eps, duration)
    const vIn = (a.hipX - prev.hipX) / eps
    const vOut = (next.hipX - a.hipX) / eps
    assert.ok(Math.abs(vIn - vOut) < 1e-3, `${name} hipX velocity seam mismatch: ${vIn} vs ${vOut}`)

    const rIn = (a.hips[2] - prev.hips[2]) / eps
    const rOut = (next.hips[2] - a.hips[2]) / eps
    assert.ok(Math.abs(rIn - rOut) < 1e-2, `${name} hipRoll velocity seam mismatch: ${rIn} vs ${rOut}`)
  }
})

test("cleanShoeSoleWeights removes lower_leg bleed on soles, blends ankle, and keeps weights normalized", () => {
  const legJ = 10, footJ = 11, otherJ = 12
  const pos = new Float32Array([
    0, 0.011, 0, // rigid sole (y <= 0.055)
    0, 0.080, 0, // mid blend (0.055 < y < 0.105)
    0, 0.110, 0, // upper ankle (y >= 0.105, untouched)
  ])
  const joints = new Uint16Array([
    footJ, legJ, 0, 0,
    footJ, legJ, otherJ, 0,
    footJ, legJ, 0, 0,
  ])
  const weights = new Float32Array([
    0.725, 0.275, 0, 0,
    0.6, 0.3, 0.1, 0,
    0.5, 0.5, 0, 0,
  ])
  const touched = cleanShoeSoleWeights(pos, joints, weights, [[legJ, footJ]])
  assert.equal(touched, 2)
  // Sole: 100% transferred to footJ, 0% left on legJ
  assert.equal(weights[0], 1)
  assert.equal(weights[1], 0)
  // Mid blend: legJ reduced by half (smoothstep at 0.5 is 0.5)
  assert.ok(Math.abs(weights[5] - 0.15) < 1e-6)
  assert.ok(Math.abs(weights[4] - 0.75) < 1e-6)
  assert.ok(Math.abs(weights[6] - 0.1) < 1e-6)
  // Upper ankle: completely untouched
  assert.equal(weights[8], 0.5)
  assert.equal(weights[9], 0.5)
  // Normalization
  for (let i = 0; i < 3; i++) {
    const sum = weights[4 * i] + weights[4 * i + 1] + weights[4 * i + 2] + weights[4 * i + 3]
    assert.ok(Math.abs(sum - 1) < 1e-6, `vertex ${i} weight sum ${sum}`)
  }
})
