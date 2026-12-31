import assert from "node:assert/strict"
import test from "node:test"
import { gestureTracks, solveArm, solveLapArm, solveThinkingArm, solveGreetingArm } from "./whale_arms.mjs"

// Forward kinematics independent of the solver, without local character assets.
function rotate([x, y, z, w], [a, b, c]) {
  const i = 2 * (y * c - z * b),
    j = 2 * (z * a - x * c),
    k = 2 * (x * b - y * a)
  return [a + w * i + y * k - z * j, b + w * j + z * i - x * k, c + w * k + x * j - y * i]
}
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0)
test("both arms reach the wrist target with palms facing one another", () => {
  for (const s of [-1, 1]) {
    const target = [-0.025 + s * 0.03, 0.675, 0.208]
    const [shoulder, elbow, hand] = solveArm(s, target, [s, -1, 0], [0, 1, 0.48], [-s, 0, 0])
    const upper = rotate(shoulder, [s < 0 ? -0.021 : 0.025, -0.11, 0.01])
    const lower = rotate(shoulder, rotate(elbow, [s * 0.064, -0.09, -0.001]))
    const base = [s < 0 ? -0.11 : 0.056, 0.715, 0.05]
    base.forEach((x, i) => assert.ok(Math.abs(x + upper[i] + lower[i] - target[i]) < 1e-6))
    const palm = rotate(shoulder, rotate(elbow, rotate(hand, [0, 0, 1])))
    assert.ok(-s * palm[0] > 0.999)
  }
})
test("gesture tracks return to rest and have no sudden flips", () => {
  for (const name of ["wave", "hello", "hug", "clap", "shy", "think", "proud", "work"]) {
    for (const s of [-1, 1]) {
      const tracks = gestureTracks(name, s, [1, 2, 3])
      if (!tracks) {
        assert.ok(s < 0 && ["wave", "hello", "think"].includes(name))
        continue
      }
      for (const [id, , sample] of tracks) {
        let prev = sample(0, 0)
        for (let f = 1; f <= 60; f++) {
          const q = sample(0, f / 60)
          assert.ok(Math.abs(dot(q, q) - 1) < 1e-6)
          assert.ok(
            Math.abs(dot(prev, q)) > Math.cos((8 * Math.PI) / 180),
            name + " joint " + id + " frame " + f,
          )
          prev = q
        }
        assert.ok(dot(prev, sample(0, 0)) > 0.999999)
      }
    }
  }
})

test("VRM lap pose directs palms down and keeps elbows outside the wrists", () => {
  for (const s of [-1, 1]) {
    const upper = [s * .245, -.053, .007], lower = [s * .248, -.014, .004]
    const [a,b,c] = solveLapArm(s, upper, lower)
    const elbow = rotate(a, upper)
    const fore = rotate(a, rotate(b, lower))
    const wrist = fore.map((x,i) => x + elbow[i])
    assert.ok(s * elbow[0] > .10)
    assert.ok(Math.abs(wrist[0]) < .01 && wrist[1] < -.2 && wrist[2] > .35)
    const palm = rotate(a, rotate(b, rotate(c, [0,-1,0])))
    assert.ok(palm[1] < -.9)
    const tip = rotate(a, rotate(b, rotate(c, [s,0,0])))
    assert.ok(tip[1] < -.2 && tip[2] > .9 && s * tip[0] < 0)
  }
})

test("study lowers both wrists toward the lap without changing the stable reach",()=>{
  for(const side of [-1,1]){
    const upper=[side*.245,-.053,.007],lower=[side*.248,-.014,.004]
    for(const study of [false,true]){
      const [a,b,c]=solveLapArm(side,upper,lower,study)
      const elbow=rotate(a,upper)
      const wrist=rotate(a,rotate(b,lower)).map((v,k)=>v+elbow[k])
      const target=study?(side>0?-.2565:-.2515):-.222
      assert.ok(Math.abs(wrist[1]-target)<1e-6)
      assert.ok(Math.abs(wrist[2]-.362)<1e-6)
      assert.ok(side*elbow[0]>.10)
      const tip=rotate(a,rotate(b,rotate(c,[side,0,0])))
      assert.ok(tip[2]>.8)
      assert.ok(Math.abs(tip[1]/tip[2]-(study?-.70:-.34))<1e-6)
    }
  }
})

test("greeting keeps the palm open above the elbow throughout the wrist beat",()=>{
  const upper=[.245,-.053,.007],lower=[.248,-.014,.004]
  for(let step=-10;step<=10;step++){
    const [a,b,c]=solveGreetingArm(upper,lower,step/10)
    const fore=rotate(a,rotate(b,lower))
    const palm=rotate(a,rotate(b,rotate(c,[0,-1,0])))
    assert.ok(fore[1]>.1 && palm[1]>.7 && palm[2]>.1)
  }
})

test("thinking raises the index toward the chin with the elbow outside the wrist",()=>{
  const upper=[-.245,-.053,.007],lower=[-.248,-.014,.004]
  for(let step=-10;step<=10;step++){
    const [a,b,c]=solveThinkingArm(upper,lower,step/10)
    const elbow=rotate(a,upper)
    const fore=rotate(a,rotate(b,lower))
    const finger=rotate(a,rotate(b,rotate(c,[-1,0,0])))
    assert.ok(elbow[0]<-.08 && fore[1]>.07)
    assert.ok(elbow[2]+fore[2]>.32 && finger[1]>.6 && finger[2]<-.5)
  }
})
