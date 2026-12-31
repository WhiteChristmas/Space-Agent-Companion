import test from "node:test"
import assert from "node:assert/strict"
import { layeredSecondaryMotion } from "./whale_physics.mjs"

test("layeredSecondaryMotion applies progressive phase lag, taper, and hip-velocity skirt coupling", () => {
  const rec = () => {
    const ops = new Map()
    return {
      ops,
      addR(node, rx, ry, rz) {
        const prev = ops.get(node) || [0, 0, 0]
        ops.set(node, [prev[0] + rx, prev[1] + ry, prev[2] + rz])
      },
    }
  }
  const chains = {
    spine: 1, chest: 2,
    tailBones: [10, 11, 12],
    ahogeBones: [20, 21],
    ribbonBones: [30, 31, 32, 33],
    skirtFront: [40, 41, 42, 43],
    skirtBack: [44, 45, 46, 47],
    skirtLeft: [48, 49, 50, 51],
    skirtRight: [52, 53, 54, 55],
  }
  const p0 = rec()
  layeredSecondaryMotion(p0, 0.25, 1, 0, 0, chains)
  const p1 = rec()
  layeredSecondaryMotion(p1, 0.25, 1, 0, 0.04, chains)

  // Tip segment trails further than root under hip lateral velocity
  assert.ok(Math.abs(p1.ops.get(51)[2] - p0.ops.get(51)[2]) > Math.abs(p1.ops.get(48)[2] - p0.ops.get(48)[2]))
  // Seated (sit = 1) leaves skirt joints untouched
  const pSit = rec()
  layeredSecondaryMotion(pSit, 0.25, 1, 1, 0.04, chains)
  assert.equal(pSit.ops.has(40), false)
  assert.equal(pSit.ops.has(48), false)
  // Loop closure at u = 0 and u = 1
  const a = rec(), b = rec()
  layeredSecondaryMotion(a, 0, 1, 0, 0, chains)
  layeredSecondaryMotion(b, 1, 1, 0, 0, chains)
  for (const [k, v] of a.ops) {
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(v[i] - b.ops.get(k)[i]) < 1e-6)
  }
})
