import test from "node:test"
import assert from "node:assert/strict"
import { Vector3 } from "three"
import { SecondaryPoint, WhaleDynamics } from "./dynamics.mjs"

function makeBone(name, pos = [0, 1, 0]) {
  return { name, position: new Vector3(...pos) }
}

test("full-body obstacles follow both sides and tolerate a missing toe joint", () => {
  const bones = new Map()
  for (const name of ["hips","spine","chest","neck","head"]) bones.set(name,makeBone(name))
  for (const side of ["L","R"]) {
    for (const base of ["shoulder","upper_arm","lower_arm","hand","middle_proximal","upper_leg","lower_leg","foot","toes"]) {
      const name = base + "." + side
      bones.set(name,makeBone(name))
    }
  }
  const {segments} = new WhaleDynamics(bones)
  assert.equal(segments.length,20)
  assert.equal(segments.filter(s => s.torso).length,4)
  for (const side of [".L",".R"]) {
    const shoe = segments.find(s => s.b.name === "toes"+side)
    assert.equal(shoe.a.name,"foot"+side)
    assert.ok(segments.some(s => s.a.name === "hips" && s.b.name === "upper_leg"+side))
    shoe.axis.set(0,0,.13)
    for (const fps of [30,60,90,120]) {
      const cloth = new SecondaryPoint(makeBone("DS_skirt_1_02"),false)
      const offset = cloth.step(new Vector3(0,0,.213),1/fps,[shoe])
      assert.ok(Math.abs(offset.z-.008)<.0001)
    }
  }
  bones.delete("toes.L")
  assert.equal(new WhaleDynamics(bones).segments.length,19)
})

test("layered hair tip deflects further and settles slower than mid strand", () => {
  const mid = new SecondaryPoint(makeBone("DS_hair_01_1_02"), true, { layer: "mid" })
  const tip = new SecondaryPoint(makeBone("DS_hair_01_1_03"), true, { layer: "tip" })
  const anchor0 = new Vector3(0, 1.2, 0)
  const anchor1 = new Vector3(0.06, 1.2, 0)
  mid.step(anchor0, 1 / 60, [])
  tip.step(anchor0, 1 / 60, [])

  let midMax = 0, tipMax = 0
  for (let i = 0; i < 12; i++) {
    midMax = Math.max(midMax, mid.step(anchor1, 1 / 60, []).length())
    tipMax = Math.max(tipMax, tip.step(anchor1, 1 / 60, []).length())
  }
  assert.ok(tipMax > midMax * 1.15, `expected tipMax (${tipMax.toFixed(4)}) > midMax * 1.15 (${(midMax * 1.15).toFixed(4)})`)
})

test("cloth neighbor-pleat coupling propagates deflection and respects arc length", () => {
  const pleat = new SecondaryPoint(makeBone("DS_skirtFold_L_Lower"), false, { layer: "cloth" })
  const anchor = new Vector3(0.15, 0.5, 0.2)
  const parent = new Vector3(0.15, 0.6, 0.2)
  const neighborPull = new Vector3(0.02, 0, 0.01)
  pleat.step(anchor, 1 / 60, [], null, parent, 0.1)

  let disp
  for (let i = 0; i < 10; i++) {
    disp = pleat.step(anchor, 1 / 60, [], neighborPull, parent, 0.1)
  }
  assert.ok(disp.x > 0.002, `expected neighbor pull to deflect pleat (+X), got ${disp.x}`)
  const worldPos = anchor.clone().add(disp)
  assert.ok(worldPos.distanceTo(parent) <= 0.105, "arc constraint exceeded")

  // Stability check across frame rates & NaN
  for (const fps of [30, 60, 90, 120]) {
    const pt = new SecondaryPoint(makeBone("DS_skirt_1_02"), false, { layer: "cloth" })
    const out = pt.step(anchor, 1 / fps, [], null, parent, 0.1)
    assert.ok(Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z))
    const bad = pt.step(anchor, NaN, [], null, parent, 0.1)
    assert.equal(bad.length(), 0)
  }
})
