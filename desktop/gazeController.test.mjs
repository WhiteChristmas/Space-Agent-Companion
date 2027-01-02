import test from "node:test"
import assert from "node:assert/strict"
import { GazeExpressionController } from "./gazeController.mjs"

test("gaze follows biological Eyes -> Head -> Body lag ordering and converges within bounds", () => {
  const ctl = new GazeExpressionController()
  // Warm up centered for 0.8s
  for (let i = 0; i < 48; i++) ctl.step(1 / 60, { x: 0, y: 0, pointing: true, clip: "idle" })

  // Step gaze target right (+0.9) and up (+0.8), inspect after 60 ms
  let s
  for (let i = 0; i < 4; i++) s = ctl.step(0.015, { x: 0.9, y: 0.8, pointing: true, clip: "idle" })
  const eyeFrac = Math.abs(s.eyeX) / 0.9
  const headFrac = Math.abs(s.headYaw) / (0.9 * 0.16)
  const bodyFrac = Math.abs(s.bodyYaw) / (0.9 * 0.16 * 0.34)
  assert.ok(eyeFrac > headFrac && headFrac > bodyFrac && bodyFrac > 0,
    `expected eyeFrac > headFrac > bodyFrac > 0, got ${eyeFrac.toFixed(3)}, ${headFrac.toFixed(3)}, ${bodyFrac.toFixed(3)}`)

  // Converge after 1.5s
  for (let i = 0; i < 90; i++) s = ctl.step(1 / 60, { x: 0.9, y: 0.8, pointing: true, clip: "idle" })
  assert.ok(s.eyeX > 0.85 && s.headYaw > 0.13 && s.bodyYaw > 0.04)
  assert.ok(s.headYaw <= 0.16 && s.bodyYaw <= 0.055)
  assert.ok(s.browLift > 0.08 && s.browLift <= 0.16)
})

test("kneeling lets the torso settle under the hands while eyes and head keep tracking", () => {
  for (const fps of [30, 60]) {
    const ctl = new GazeExpressionController()
    const look = (clip, x) => ctl.step(1 / fps, { clip, x, y: x, pointing: true })
    let s
    for (let i = 0; i < 2 * fps; i++) s = look("idle", 1)
    const standing = s.bodyYaw
    s = look("sitSeiza", -1)
    assert.ok(s.bodyYaw > 0 && s.bodyYaw < standing)
    for (let i = 0; i < 2 * fps; i++) s = look("sitSeiza", -1)
    assert.ok(s.eyeX < -.95 && s.headYaw < -.1 && s.headPitch < -.05)
    assert.ok(Math.abs(s.bodyYaw) < .0004 && Math.abs(s.bodyPitch) < .0002)
    for (let i = 0; i < fps; i++) s = look("listen", -1)
    assert.ok(s.bodyYaw < -.04 && s.bodyPitch < -.015)
  }
})

test("reflex blink fires on sharp saccade with cooldown protection and respects suppression", () => {
  const ctl = new GazeExpressionController()
  for (let i = 0; i < 60; i++) ctl.step(1 / 60, { x: 0, y: 0, pointing: true, clip: "idle" })
  const jump = ctl.step(0.03, { x: 0.8, y: 0, pointing: true, clip: "idle" })
  assert.equal(jump.blink, 0)
  const mid = ctl.step(0.05, { x: 0.8, y: 0, pointing: true, clip: "idle" })
  assert.ok(mid.blink > 0.6 && mid.browRelax > 0.05)

  // Rapid jitter inside 650 ms cooldown must not trigger another blink after current ends
  let extra = 0
  for (let i = 0; i < 20; i++) {
    const s = ctl.step(0.025, { x: i % 2 ? -0.9 : 0.9, y: 0, pointing: true, clip: "idle" })
    if (i >= 10 && s.blink > 0) extra++
  }
  assert.equal(extra, 0)

  // Suppressed clips zero blink, gaze, and micro-expressions
  const sleep = ctl.step(0.05, { x: 0.8, y: 0.8, pointing: true, clip: "sleep" })
  assert.equal(sleep.blink, 0)
  assert.equal(sleep.browLift, 0)
  assert.equal(sleep.microSmile, 0)
})

test("sustained eye contact gently warms microSmile when not speaking", () => {
  const ctl = new GazeExpressionController()
  let s
  for (let i = 0; i < 90; i++) s = ctl.step(1 / 60, { x: 0.05, y: 0.02, pointing: true, clip: "listen", talking: false })
  assert.ok(s.microSmile > 0.04 && s.microSmile <= 0.08)
  const talking = ctl.step(1 / 60, { x: 0.05, y: 0.02, pointing: true, clip: "talk", talking: true })
  assert.equal(talking.microSmile, 0)
})
