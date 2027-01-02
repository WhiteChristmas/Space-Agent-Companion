import assert from "node:assert/strict"
import test from "node:test"
import {pack} from "./whale_mobile.mjs"
import {reviewGlb, restorePicoChannels, splitPicoChannels} from "./whale_pico_channels.mjs"

function fixture(version = 51, profile = "headset") {
  const nodes = ["Head", "upper_arm.R", "ContactShadow", "Spring_59_skirt", "eye.L"].map(name => ({name}))
  const clip = (name, paths) => ({
    name,
    samplers: paths.map((_,i) => ({input:0,output:1+i,interpolation:"LINEAR"})),
    channels: paths.map(([node,path],sampler) => ({sampler,target:{node,path}})),
  })
  return {
    asset:{version:"2.0",extras:{remaster:"Whale portrait study "+version,profile}},
    nodes, buffers:[{}], bufferViews:[{buffer:0}],
    animations:[
      clip("tailGreeting",[[0,"weights"],[1,"rotation"],[3,"weights"]]),
      {...clip("sitSeiza",[[1,"rotation"],[2,"scale"],[2,"translation"],[0,"weights"]]),
        extras:{annotation:"keep"}},
      clip("gazeLevel",[[4,"translation"]]),
    ],
  }
}

test("PICO keeps skeleton channels, sampler indices and authored payloads unchanged", () => {
  const doc = fixture(), original = structuredClone(doc)
  splitPicoChannels(doc)
  const [greeting, seat, gaze] = doc.animations
  assert.deepEqual(greeting.channels,[original.animations[0].channels[1]])
  assert.deepEqual(greeting.extras.picoIndices,[0,2])
  assert.deepEqual(greeting.extras.picoChannels.map(c=>c.sampler),[0,2])
  assert.deepEqual(seat.extras.picoIndices,[1,2,3])
  assert.deepEqual(gaze,original.animations[2])
  assert.equal(restorePicoChannels(doc),5)
  assert.deepEqual(doc,original)
})

test("review buffers restore standard GLB channels in memory without changing packaged bytes", () => {
  const doc=fixture(), chunk=Buffer.from("test")
  splitPicoChannels(doc)
  const glb=pack(doc,[chunk]), old=Buffer.from(glb), restored=reviewGlb(glb)
  const end=20+glb.readUInt32LE(12)
  assert.deepEqual(JSON.parse(restored.toString("utf8",20,end)).animations,fixture().animations)
  assert.deepEqual(restored.subarray(end),glb.subarray(end))
  assert.deepEqual(glb,old)
  for (const legacy of [fixture(50),fixture(51,"desktop")]) {
    const bytes=pack(legacy,[chunk])
    assert.equal(reviewGlb(bytes),bytes)
  }
})

test("unexpected or corrupt PICO channel tables fail the profile check", () => {
  assert.throws(()=>splitPicoChannels(fixture(51,"desktop")))
  assert.throws(()=>restorePicoChannels(fixture()))
  for (const corrupt of [
    c => c.extras.picoIndices.pop(),
    c => c.extras.picoIndices[1] = 0,
    c => c.extras.picoIndices[1] = 99,
    c => c.extras.picoChannels[0].sampler = 99,
    c => c.extras.picoChannels[0].target.path = "rotation",
    c => c.channels.push(c.extras.picoChannels[0]),
  ]) {
    const doc = fixture()
    splitPicoChannels(doc)
    corrupt(doc.animations[0])
    assert.throws(()=>restorePicoChannels(doc))
  }
})
