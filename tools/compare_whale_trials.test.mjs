import test from "node:test"
import assert from "node:assert/strict"
import {compareTrials} from "./compare_whale_trials.mjs"

function run(version, overrides={}) {
  const report = {
    version, intervals:720, spanMs:12000,
    loadObservedMs:901, idleObservedMs:1113, seatToWaveObservedMs:402, waveToListenObservedMs:130,
    uiCallbackP50Ms:16.6, uiCallbackP95Ms:18.2,
    pssBeforeKiB:110000, pssReadyKiB:301221, pssSeatedKiB:341002, pssAfterKiB:291820,
    ...overrides
  }
  return [
    "INSTRUMENTATION_STATUS_CODE: 1", "INSTRUMENTATION_STATUS_CODE: 0",
    "INSTRUMENTATION_RESULT: whaleMeasurement=" + JSON.stringify(report),
    "INSTRUMENTATION_CODE: -1"
  ].join("\r\n")
}

test("paired trials report signed deltas with original units and only known fields", () => {
  const rows = compareTrials(run(19), run(30, {uiCallbackP95Ms:17.1, pssReadyKiB:323000, extra:"ignored"}))
  assert.equal(rows.length,10)
  assert.equal(rows.find(r=>r.metric==="uiCallbackP95Ms").delta,-1.1)
  assert.equal(rows.find(r=>r.metric==="pssReadyKiB").delta,21779)
  assert.ok(!JSON.stringify(rows).includes("ignored"))
})

test("V30.2 must be explicitly requested and cannot be confused with V30", () => {
  assert.throws(()=>compareTrials(run(19),run(30.2)))
  assert.throws(()=>compareTrials(run(19),run(30),30.2))
  const [load] = compareTrials(run(19),run(30.2),30.2)
  assert.equal(load["V30.2"],901)
  assert.equal(load.V30,undefined)
})

test("source geometry has separate measurements from the reduced bow candidate", () => {
  assert.throws(()=>compareTrials(run(19),run(30.3),30.31))
  assert.throws(()=>compareTrials(run(19),run(30.31),30.3))
  assert.equal(compareTrials(run(19),run(30.31),30.31)[0]["V30.31"],901)
})

test("tail clearance trials distinguish V30.4 from its full geometry reference", () => {
  assert.throws(()=>compareTrials(run(19),run(30.31),30.4))
  assert.throws(()=>compareTrials(run(19),run(30.4),30.31))
  assert.equal(compareTrials(run(19),run(30.4),30.4)[0]["V30.4"],901)
})

test("portrait changes require their own V30.41 trial", () => {
  assert.throws(()=>compareTrials(run(19),run(30.4),30.41))
  assert.throws(()=>compareTrials(run(19),run(30.41),30.4))
  assert.equal(compareTrials(run(19),run(30.41),30.41)[0]["V30.41"],901)
})

test("silhouette trials must measure V31 itself", () => {
  assert.throws(()=>compareTrials(run(19),run(30.6),31))
  assert.throws(()=>compareTrials(run(19),run(31),30.6))
  assert.equal(compareTrials(run(19),run(31),31)[0]["V31"],901)
})

test("arm and hair trials distinguish V31.1 from the silhouette study", () => {
  assert.throws(()=>compareTrials(run(19),run(31),31.1))
  assert.throws(()=>compareTrials(run(19),run(31.1),31))
  assert.equal(compareTrials(run(19),run(31.1),31.1)[0]["V31.1"],901)
})

test("turn clearance trials reject the previous hair model", () => {
  assert.throws(()=>compareTrials(run(19),run(31.1),31.2))
  assert.equal(compareTrials(run(19),run(31.2),31.2)[0]["V31.2"],901)
})

test("kneeling measurements cannot be attributed to the V30.5 candidate", () => {
  assert.throws(()=>compareTrials(run(19),run(30.5),30.6))
  assert.throws(()=>compareTrials(run(19),run(30.6),30.5))
  assert.equal(compareTrials(run(19),run(30.6),30.6)[0]["V30.6"],901)
})

test("daily motion and hair tests require the V30.5 portrait", () => {
  assert.throws(()=>compareTrials(run(19),run(30.41),30.5))
  assert.throws(()=>compareTrials(run(19),run(30.5),30.41))
  assert.equal(compareTrials(run(19),run(30.5),30.5)[0]["V30.5"],901)
})

test("bow candidate measurements must not be paired with the rear hem candidate", () => {
  assert.throws(()=>compareTrials(run(19),run(30.2),30.3))
  assert.throws(()=>compareTrials(run(19),run(30.3),30.2))
  assert.equal(compareTrials(run(19),run(30.3),30.3)[0]["V30.3"],901)
})

test("reversed, skipped, failed, partial and concatenated trials cannot look like a valid pair", () => {
  const b = run(30)
  for (const invalid of [run(19), b.replace("CODE: 0","CODE: -3"), b.replace("CODE: 0","CODE: -2"),
    b.replace("whaleMeasurement","other"), b.slice(0,-4), b+"\n"+b]) {
    assert.throws(()=>compareTrials(run(19),invalid))
  }
  assert.throws(()=>compareTrials(run(30),run(19)))
})

test("reject missing timing, short coverage, inverted percentiles and absent memory", () => {
  for (const bad of [{uiCallbackP95Ms:"unavailable"}, {spanMs:9999}, {intervals:59},
    {uiCallbackP50Ms:25}, {pssBeforeKiB:0}, {idleObservedMs:203}, {loadObservedMs:null}]) {
    assert.throws(()=>compareTrials(run(19,bad),run(30)))
  }
})
