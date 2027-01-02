// The headset skeleton player cannot resolve mesh weights or the independently
// rooted contact shadow. Keep the original time/value accessors in the GLB.
import assert from "node:assert/strict"

function separate(doc, channel) {
  return channel.target.path === "weights" || doc.nodes[channel.target.node].name === "ContactShadow"
}

export function splitPicoChannels(doc) {
  assert.equal(doc.asset.extras.profile, "headset")
  for (const clip of doc.animations) {
    assert.ok(!clip.extras?.picoChannels && !clip.extras?.picoIndices)
    const picoChannels = [], picoIndices = []
    clip.channels = clip.channels.filter((channel, i) => {
      if (!separate(doc, channel)) return true
      const sampler = clip.samplers[channel.sampler]
      assert.equal(sampler.interpolation ?? "LINEAR", "LINEAR")
      picoChannels.push(channel)
      picoIndices.push(i)
      return false
    })
    assert.ok(clip.channels.length > 0, "Missing skeleton channels for "+clip.name)
    if (picoChannels.length) clip.extras = {...clip.extras, picoChannels, picoIndices}
  }
}

// Restore the exact authored channel order in memory for cross-profile checks.
// A missing, duplicated or reordered channel must fail the desktop rig hash.
export function restorePicoChannels(doc) {
  const extras = doc.asset?.extras
  const expected = extras?.profile === "headset" &&
    Number(extras.remaster?.match(/^Whale portrait study (\d+(?:\.\d+)?)$/)?.[1]) >= 51
  let restored = 0
  for (const clip of doc.animations) {
    const {picoChannels, picoIndices} = clip.extras ?? {}
    if (expected) {
      assert.ok(clip.channels.length && !clip.channels.some(c => separate(doc,c)),
        "Unexpected native mesh track in "+clip.name)
    }
    if (picoChannels === undefined && picoIndices === undefined) continue
    assert.ok(expected, "Unexpected PICO tracks")
    assert.ok(Array.isArray(picoChannels) && Array.isArray(picoIndices) &&
      picoChannels.length && picoChannels.length === picoIndices.length)
    let last = -1
    for (const [i, channel] of picoChannels.entries()) {
      const index = picoIndices[i]
      assert.ok(Number.isSafeInteger(index) && index > last && index <= clip.channels.length)
      assert.ok(separate(doc,channel) && clip.samplers[channel.sampler])
      clip.channels.splice(index, 0, channel)
      last = index
      restored++
    }
    delete clip.extras.picoChannels
    delete clip.extras.picoIndices
    if (!Object.keys(clip.extras).length) delete clip.extras
  }
  if (expected) assert.ok(restored > 0, "Missing PICO mesh tracks")
  return restored
}

// Three.js and Blender read standard glTF only. Reconstruct a review copy
// without moving any bytes in the BIN chunk or editing the packaged model.
export function reviewGlb(glb) {
  const end = 20 + glb.readUInt32LE(12)
  const doc = JSON.parse(glb.toString("utf8",20,end))
  if (!restorePicoChannels(doc)) return glb
  const json = Buffer.from(JSON.stringify(doc))
  assert.ok(json.length <= end - 20)
  const standard = Buffer.from(glb)
  json.copy(standard,20)
  standard.fill(32,20 + json.length,end)
  return standard
}
