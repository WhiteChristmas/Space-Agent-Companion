// Local comparison of two isolated MotionSmokeTest#whaleCandidate runs.
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {resolve} from "node:path"
import {fileURLToPath} from "node:url"

const fields = [
  "loadObservedMs", "idleObservedMs", "seatToWaveObservedMs", "waveToListenObservedMs",
  "uiCallbackP50Ms", "uiCallbackP95Ms",
  "pssBeforeKiB", "pssReadyKiB", "pssSeatedKiB", "pssAfterKiB"
]

function measurement(output, version) {
  const lines = output.trim().split(/\r?\n/).map(s => s.trim())
  const end = lines.filter(s => s.startsWith("INSTRUMENTATION_CODE:"))
  assert.deepEqual(end, ["INSTRUMENTATION_CODE: -1"], "Expected one completed instrumentation run")
  const statuses = lines.filter(s => s.startsWith("INSTRUMENTATION_STATUS_CODE:"))
  assert.deepEqual(statuses, ["INSTRUMENTATION_STATUS_CODE: 1", "INSTRUMENTATION_STATUS_CODE: 0"],
    "Run whaleCandidate alone and check for failed or skipped tests")
  const prefix = "INSTRUMENTATION_RESULT: whaleMeasurement="
  const records = lines.filter(s => s.startsWith(prefix))
  assert.equal(records.length, 1, "Missing or duplicate whaleMeasurement. Use am instrument -w -r")
  let row
  try {
    row = JSON.parse(records[0].slice(prefix.length))
  } catch {
    throw Error("Invalid whaleMeasurement JSON")
  }
  assert.ok(row?.version === version, "Expected V" + version)
  for (const key of [...fields, "intervals", "spanMs"]) {
    assert.ok(Number.isFinite(row[key]) && row[key] >= 0, "Invalid or unavailable " + key)
    if (key.startsWith("pss")) assert.ok(row[key] > 0, "Missing PSS sample")
  }
  assert.ok(Number.isInteger(row.intervals) && row.intervals >= 60 && row.spanMs >= 10000,
    "Insufficient UI callback coverage")
  assert.ok(row.uiCallbackP50Ms > 0 && row.uiCallbackP50Ms <= row.uiCallbackP95Ms)
  assert.ok(row.idleObservedMs >= row.loadObservedMs)
  return row
}

export function compareTrials(stable, candidate, version=30) {
  assert.ok([30,30.2,30.3,30.31,30.4,30.41,30.5].includes(version), "Expected candidate 30, 30.2, 30.3, 30.31, 30.4, 30.41 or 30.5")
  const a = measurement(stable, 19), b = measurement(candidate, version)
  return fields.map(metric => ({
    metric, V19:a[metric], ["V"+version]:b[metric], delta:Number((b[metric] - a[metric]).toFixed(3))
  }))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const version = ["--v30.2","--v30.3","--v30.31","--v30.4","--v30.41","--v30.5"].includes(args[2]) ? Number(args[2].slice(3)) : 30
  assert.equal(args.length, version===30 ? 2 : 3, "Usage: node tools/compare_whale_trials.mjs V19.txt candidate.txt [--v30.2 | --v30.3 | --v30.31 | --v30.4 | --v30.41 | --v30.5]")
  console.table(compareTrials(readFileSync(args[0],"utf8"),readFileSync(args[1],"utf8"),version))
}
