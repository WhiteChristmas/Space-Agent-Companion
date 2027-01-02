// Mobile geometry for the Blender whale. Keep the face, body, dress, fringe
// outline, fluke and every mesh with animated shape keys at source resolution.
import assert from "node:assert/strict"

const widths = {SCALAR:1, VEC2:2, VEC3:3, VEC4:4}
const types = {5121:Uint8Array, 5123:Uint16Array, 5125:Uint32Array, 5126:Float32Array}
const limits = new Map([
  ["Hair", 27500],
  ["Spring_63_ribbon_left_tail", 650],
  ["Spring_64_ribbon_right_tail", 650],
  ["ContactShadow", 310],
])

// Collapse to existing vertices only. Use the same remap for all streams,
// including the exact four JOINTS and WEIGHTS values on each retained point.
export function compactWhalePart(attributes, keptIndices, locks) {
  const count = attributes.POSITION.length / 3
  assert.equal(locks.length, count)
  assert.ok(keptIndices.length && keptIndices.length % 3 === 0)
  const used = new Map()
  const indices = Uint16Array.from(keptIndices, i => {
    assert.ok(Number.isInteger(i) && i >= 0 && i < count)
    if (!used.has(i)) used.set(i, used.size)
    return used.get(i)
  })
  assert.ok(used.size < 65536)
  for (let i = 0; i < count; i++) {
    if (locks[i]) assert.ok(used.has(i), "Protected vertex removed: " + i)
  }
  const output = {}
  for (const [name, stream] of Object.entries(attributes)) {
    const width = stream.length / count
    assert.ok(Number.isInteger(width) && width >= 1 && width <= 4, name)
    const result = new stream.constructor(used.size * width)
    for (const [src, dest] of used) {
      result.set(stream.subarray(src * width, (src + 1) * width), dest * width)
    }
    output[name] = result
  }
  return {attributes:output, indices}
}

export function hairLocks(pos) {
  const locks = new Uint8Array(pos.length / 3)
  for (let i = 0; i < locks.length; i++) {
    const x = Math.abs(pos[i * 3]), y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    // Keep the bangs over the eyes, the crown curl and outermost locks.
    if (x > .26 || y > 1.695 || (x < .17 && y > 1.405 && z > .265)) locks[i] = 1
  }
  // Open boundaries alone miss the silhouette of closed strands. Protect
  // the outer points of each 1 mm band, seen from 16 directions in yaw.
  for (let d = 0; d < 16; d++) {
    const angle = Math.PI * d / 8, c = Math.cos(angle), s = Math.sin(angle)
    const outside = new Map()
    for (let i = 0; i < locks.length; i++) {
      const band = Math.floor(pos[3*i+1] * 1000)
      const x = c * pos[3*i] + s * pos[3*i+2]
      const old = outside.get(band)
      if (!old || x > old.x) outside.set(band, {i, x})
    }
    for (const {i} of outside.values()) locks[i] = 1
  }
  return locks
}

function reduce(opt, name, attrs, indices) {
  const pos = attrs.POSITION
  const count = pos.length / 3
  const locks = name === "Hair" ? hairLocks(pos) : new Uint8Array(count)
  // Normals, UVs, byte RGBA and the first two skin weights guide the
  // simplifier. Preserve all four influences when copying retained rows.
  const weights = [.02, .02, .02, .10, .10, .0001, .0001, .0001, .00015, .004, .004]
  const features = new Float32Array(count * weights.length)
  for (let i = 0; i < count; i++) {
    const k = i * weights.length
    if (attrs.NORMAL) features.set(attrs.NORMAL.subarray(3*i, 3*i+3), k)
    if (attrs.TEXCOORD_0) features.set(attrs.TEXCOORD_0.subarray(2*i, 2*i+2), k+3)
    if (attrs.COLOR_0) features.set(attrs.COLOR_0.subarray(4*i, 4*i+4), k+5)
    if (attrs.WEIGHTS_0) features.set(attrs.WEIGHTS_0.subarray(4*i, 4*i+2), k+9)
  }
  const [simplified] = opt.simplifyWithAttributes(
    Uint32Array.from(indices), pos, 3, features, weights.length, weights, locks,
    limits.get(name) * 3, .01, ["LockBorder", "PreserveFolds", "RegularizeLight"]
  )
  return compactWhalePart(attrs, simplified, locks)
}

export function pack(doc, chunks) {
  let length = 0
  const bin = []
  for (const [i, chunk] of chunks.entries()) {
    const padding = (-chunk.length) & 3
    Object.assign(doc.bufferViews[i], {byteOffset:length, byteLength:chunk.length})
    length += chunk.length + padding
    bin.push(chunk, Buffer.alloc(padding))
  }
  doc.buffers[0].byteLength = length
  const json = Buffer.from(JSON.stringify(doc))
  const padding = Buffer.alloc((-json.length) & 3, 32)
  const size = json.length + padding.length
  const header = Buffer.from(new Uint32Array([0x46546c67, 2, 28 + size + length, size, 0x4e4f534a]).buffer)
  const binHeader = Buffer.from(new Uint32Array([length, 0x004e4942]).buffer)
  return Buffer.concat([header, json, padding, binHeader, ...bin])
}

export async function mobileWhale(input) {
  assert.equal(input.readUInt32LE(0), 0x46546c67)
  assert.equal(input.readUInt32LE(4), 2)
  assert.equal(input.readUInt32LE(8), input.length)
  assert.equal(input.readUInt32LE(16), 0x4e4f534a)
  const end = 20 + input.readUInt32LE(12)
  const doc = JSON.parse(input.toString("utf8", 20, end))
  assert.equal(doc.asset.extras?.vrm, true)
  assert.equal(doc.buffers.length, 1)
  assert.equal(end + 8 + input.readUInt32LE(end), input.length)
  assert.equal(input.readUInt32LE(end + 4), 0x004e4942)
  const chunks = doc.bufferViews.map(view => {
    const start = end + 8 + (view.byteOffset ?? 0)
    assert.ok(view.buffer === 0 && start + view.byteLength <= input.length)
    return input.subarray(start, start + view.byteLength)
  })

  function read(index) {
    const a = doc.accessors[index], v = doc.bufferViews[a.bufferView]
    const Type = types[a.componentType], width = widths[a.type]
    assert.ok(Type && width && !a.byteOffset && !v.byteStride && !a.sparse)
    assert.equal(v.byteLength, a.count * width * Type.BYTES_PER_ELEMENT)
    assert.equal(doc.accessors.filter(b => b.bufferView === a.bufferView).length, 1)
    const chunk = chunks[a.bufferView]
    return new Type(chunk.buffer, chunk.byteOffset, a.count * width)
  }

  function replace(index, data) {
    const a = doc.accessors[index], width = widths[a.type]
    assert.equal(types[a.componentType], data.constructor)
    a.count = data.length / width
    if (a.min || a.max) {
      const min = Array(width).fill(Infinity), max = Array(width).fill(-Infinity)
      for (let i = 0; i < data.length; i++) {
        min[i%width] = Math.min(min[i%width], data[i])
        max[i%width] = Math.max(max[i%width], data[i])
      }
      Object.assign(a, {min, max})
    }
    chunks[a.bufferView] = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  }

  const {MeshoptSimplifier:opt} = await import("../build/portraits/node_modules/meshoptimizer/index.js")
  await opt.ready
  for (const name of limits.keys()) {
    const node = doc.nodes.find(n => n.name === name)
    assert.ok(node?.mesh != null, "Missing mobile source mesh: " + name)
    const parts = doc.meshes[node.mesh].primitives.filter(p =>
      name !== "Hair" || doc.materials[p.material].name === "Material_hair"
    )
    assert.equal(parts.length, 1, "Unexpected mobile mesh configuration: " + name)
    const [part] = parts
    assert.ok(!part.targets && (part.mode ?? 4) === 4)
    for (const id of Object.values(part.attributes)) {
      assert.equal(doc.accessors[id].count, doc.accessors[part.attributes.POSITION].count)
    }
    const attrs = Object.fromEntries(Object.entries(part.attributes).map(([k, i]) => [k, read(i)]))
    const result = reduce(opt, name, attrs, read(part.indices))
    if (name === "Hair") assert.ok(result.attributes.POSITION.length / 3 > 19206, "Hair LOD too low")
    for (const [key, data] of Object.entries(result.attributes)) replace(part.attributes[key], data)
    replace(part.indices, result.indices)
  }
  const total = doc.meshes.flatMap(m => m.primitives).reduce(
    (n, p) => n + doc.accessors[p.indices].count / 3, 0
  )
  assert.ok(total <= 120000, "Mobile triangle budget exceeded: " + total)
  return pack(doc, chunks)
}
