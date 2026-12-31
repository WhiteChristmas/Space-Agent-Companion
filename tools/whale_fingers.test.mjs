import test from "node:test"
import assert from "node:assert/strict"
import { fingerOffsets } from "./whale_fingers.mjs"

test("sitSeiza returns null to preserve calibrated lap clearances", () => {
  assert.equal(fingerOffsets("sitSeiza", 1, 0.5, 1), null)
  assert.equal(fingerOffsets("sitSeiza", -1, 0.5, 1), null)
})

test("idle, talk, wave, wink, shy, and offerHands produce independent thumb & finger splay/cascade", () => {
  for (const name of ["idle", "talk", "wave", "wink", "shy", "offerHands"]) {
    const h = fingerOffsets(name, name === "wave" ? -1 : 1, 0.4, 1)
    assert.ok(h, `missing hand pose for ${name}`)
    assert.ok(h.thumb_proximal && (Math.abs(h.thumb_proximal[0]) + Math.abs(h.thumb_proximal[1]) > 5), `${name}: weak thumb`)
    assert.ok(h.index_proximal[1] * h.little_proximal[1] < 0, `${name}: index/little splay should oppose`)
    const curls = ["index", "middle", "ring", "little"].map(f => h[`${f}_proximal`][2])
    const spread = Math.max(...curls) - Math.min(...curls)
    assert.ok(spread > 2, `${name}: finger curls too uniform (${spread.toFixed(2)} deg)`)
  }
})

test("looping clips match identically at u=0 and u=1", () => {
  for (const name of ["idle", "listen", "talk", "chat", "explain"]) {
    const a = fingerOffsets(name, 1, 0, 0)
    const b = fingerOffsets(name, 1, 1, 0)
    for (const key of Object.keys(a)) {
      for (let k = 0; k < 3; k++) {
        assert.ok(Math.abs(a[key][k] - b[key][k]) < 1e-6, `${name}.${key}[${k}] loop mismatch`)
      }
    }
  }
})
