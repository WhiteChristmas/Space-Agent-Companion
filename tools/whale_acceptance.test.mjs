import test from "node:test"
import assert from "node:assert/strict"
import {execFileSync, spawnSync} from "node:child_process"
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {dirname, join, resolve} from "node:path"
import {acceptanceForm, reviewWhale} from "./whale_acceptance.mjs"

// Fictional values for testing boundary conditions. No device or local portrait is used.
const pair = {
  19:{sha256:"1".repeat(64), portrait:"a".repeat(64), code:"e".repeat(64)},
  35:{sha256:"3".repeat(64), portrait:"b".repeat(64), code:"e".repeat(64)},
}

function fixture(packages = structuredClone(pair)) {
  const form = acceptanceForm()
  for (const item in form.review) form.review[item] = "pass"
  const logs = form.runs.map((run, i) => {
    const v = run.version
    Object.assign(run, {
      trialId:String(9007199254740993n + BigInt(i) * 30000000000n),
      apkSha256:packages[v].sha256, commit:"d".repeat(40), platform:"picoDevice",
      os:"6.3.4", refreshHz:90, targetFps:60, brightnessPct:55, heightM:1.65, startup:"cold",
      renderSource:"systemTrace", peakRssSource:"VmHWM", fallback:false,
      firstVisibleMs:1100 + i, renderWindowMs:12000,
      frameMs:Array(600).fill(10).fill(8, 0, 345).reverse(),
      droppedFrames:i, peakRssKiB:110000,
    })
    const measurement = {
      version:v, trialId:run.trialId, portraitSha256:packages[v].portrait, intervals:720, spanMs:12000,
      loadObservedMs:900+i, idleObservedMs:980+i, seatToWaveObservedMs:300, waveToListenObservedMs:120,
      uiCallbackP50Ms:16, uiCallbackP95Ms:v===19 ? 17 : 30, pssBeforeKiB:70000,
      pssReadyKiB:80000, pssSeatedKiB:90000, pssAfterKiB:80000, ignored:"do-not-log",
    }
    return [
      "INSTRUMENTATION_STATUS_CODE: 1", "INSTRUMENTATION_STATUS_CODE: 0",
      "INSTRUMENTATION_RESULT: whaleMeasurement=" + JSON.stringify(measurement),
      "INSTRUMENTATION_CODE: -1",
    ].join("\r\n")
  })
  return {form, packages, logs, report:() => reviewWhale(form, packages, logs)}
}

test("three ordered pairs separate true renderer percentiles from callback and PSS diagnostics", () => {
  const report = fixture().report()
  assert.equal(report.status, "readyForReview")
  assert.equal(report.rounds.length, 3)
  assert.equal(report.flaggedRounds, 0)
  for (const {diagnostics, render} of report.rounds) {
    assert.equal(diagnostics.length, 10)
    assert.equal(diagnostics.find(r => r.metric === "uiCallbackP95Ms").delta, 13)
    assert.equal(render.numbers.find(r => r.metric === "renderP50Ms").V35, 8)
    assert.equal(render.numbers.find(r => r.metric === "renderP95Ms").V35, 10)
    assert.equal(render.numbers.find(r => r.metric === "droppedFrames").delta, 1)
    assert.equal(render.budgetMs, 16.6667)
  }
  assert.ok(!JSON.stringify(report).includes("do-not-log"))
})

test("use target fps, compare unrounded P95 and count a failing pair only once", () => {
  const {form, report} = fixture()
  const frame = (i, ms) => form.runs[i].frameMs.fill(ms)
  frame(1, 11) // exactly 10% higher
  frame(2, 16)
  frame(3, 1000 / 60) // exactly the application budget
  assert.equal(report().flaggedRounds, 0)
  frame(5, 19) // fails both tests but counts once
  assert.equal(report().flaggedRounds, 1)
  assert.equal(report().status, "readyForReview")
  frame(3, 16.66667)
  assert.equal(report().status, "hold")
  assert.deepEqual(report().fail, ["p95"])
  frame(5, 11.000001)
  assert.equal(report().flaggedRounds, 2)
  assert.equal(report().rounds[2].render.overBudget, false)
  assert.equal(report().rounds[2].render.regressed, true)
})

test("sustained candidate peak growth and failed visual checks hold replacement", () => {
  const {form, report} = fixture()
  form.runs[3].peakRssKiB += 1
  form.runs[5].peakRssKiB += 2
  assert.deepEqual(report().fail, ["growingPeakRss"])
  form.runs[3].peakRssKiB += 1
  assert.equal(report().status, "readyForReview")
  form.review.stereo = "fail"
  assert.deepEqual(report().fail, ["review.stereo"])
})

test("missing measurements, invalid sources and unreviewed items cannot qualify", () => {
  for (const patch of [
    {frameMs:[]}, {frameMs:Array(59).fill(10)}, {frameMs:Array(60).fill(Infinity)},
    {firstVisibleMs:0}, {renderWindowMs:9999}, {droppedFrames:null}, {droppedFrames:-1},
    {peakRssKiB:null}, {peakRssSource:"pssAfterKiB"}, {renderSource:"uiCallback"},
    {fallback:null}, {platform:"emulator"}, {startup:"warm"}, {targetFps:0},
  ]) {
    const {form, report} = fixture()
    Object.assign(form.runs[3], patch)
    assert.notEqual(report().status, "readyForReview")
  }
  const {form, logs, report} = fixture()
  form.review.lipSync = null
  assert.equal(report().status, "incomplete")
  form.review.lipSync = "pass"
  logs.pop()
  assert.equal(report().status, "incomplete")
  form.runs.pop()
  assert.equal(report().status, "incomplete")
})

test("reject changed conditions, APK swaps, reused instrumentation, fallback and failed tests", () => {
  for (const patch of [
    {refreshHz:72}, {brightnessPct:60}, {heightM:1}, {commit:"4".repeat(40)}, {targetFps:120}, {renderWindowMs:11234},
    {apkSha256:pair[19].sha256}, {fallback:true}, {version:19}, {trialId:"2"}, {os:"7.0"},
  ]) {
    const {form, report} = fixture()
    Object.assign(form.runs[1], patch)
    assert.equal(report().status, "hold")
  }
  for (const action of [
    ({packages}) => { packages[35].portrait = "5".repeat(64) },
    ({packages}) => { packages[35].code = "6".repeat(64) },
    ({logs}) => { logs[0] = logs[1] },
    ({form,logs}) => { logs[4] = logs[2]; form.runs[4].trialId = form.runs[2].trialId },
    ({logs}) => { logs[0] = logs[0].replace("CODE: 0", "CODE: -3") },
    ({logs}) => { logs[2] += "\n" + logs[2] },
    ({logs}) => { logs[1] = "malformed do-not-log" },
  ]) {
    const data = fixture()
    action(data)
    const report = data.report()
    assert.equal(report.status, "hold")
    assert.ok(!JSON.stringify(report).includes("do-not-log"))
  }
})

test("isolated CLI checks both package contents and never overwrites an existing review", t => {
  const temp = resolve(tmpdir())
  const root = mkdtempSync(join(temp, "whale-review-"))
  t.after(() => {
    assert.equal(dirname(resolve(root)), temp)
    rmSync(root, {recursive:true, force:true})
  })
  const tools = join(root, "tools")
  mkdirSync(tools)
  for (const file of ["whale_acceptance.mjs","whale_apk_identity.py","compare_whale_trials.mjs",
    "whale_mobile.mjs","whale_versions.json"]) {
    copyFileSync(new URL(file, import.meta.url), join(tools, file))
  }
  const run = option => spawnSync(process.execPath, ["tools/whale_acceptance.mjs", option],
    {cwd:root, encoding:"utf8"})
  assert.equal(run("--init").status, 0)
  const folder = join(root, "build/portraits/v35/acceptance")
  assert.equal(run("--check").status, 1)
  // Tiny in-memory JSON and dummy bytecode, never production applications.
  const makePackages = `
from zipfile import ZipFile
import json, struct, sys
for version in (19, 35):
    extras = dict(vrm=True, remaster="Whale portrait study " + str(version))
    if version == 35:
        extras.update(profile=sys.argv[1], whaleDelivery=30)
    names = ["wave","idle","listen","sitSeiza"] + [str(i) for i in range(44)]
    data = json.dumps(dict(asset=dict(extras=extras), animations=[dict(name=n) for n in names])).encode()
    with ZipFile(f"v{version}.apk", "w") as z:
        z.writestr("AndroidManifest.xml", b"test")
        z.writestr("classes.dex", b"test")
        header = struct.pack("<4sIII4s", b"glTF", 2, 32+len(data), len(data), b"JSON")
        z.writestr("assets/whale-portrait.glb", header + data + struct.pack("<I4sI", 4, b"BIN\\0", 0))
`
  const build = profile => execFileSync("python", ["-I","-B","-c",makePackages,profile], {cwd:folder})
  build("desktop")
  assert.equal(run("--identity").status, 1)
  build("headset")
  const packages = JSON.parse(run("--identity").stdout)
  const {form, logs} = fixture(packages)
  const path = join(folder, "observations.json")
  writeFileSync(path, JSON.stringify(form))
  logs.forEach((log,i) => writeFileSync(join(folder, `0${i+1}-v${form.runs[i].version}.txt`), "\uFEFF" + log))
  assert.equal(run("--init").status, 2)
  assert.deepEqual(JSON.parse(readFileSync(path,"utf8")), form)
  const checked = run("--check")
  assert.equal(checked.status, 0, checked.stdout)
  assert.equal(JSON.parse(checked.stdout).status, "readyForReview")
})
