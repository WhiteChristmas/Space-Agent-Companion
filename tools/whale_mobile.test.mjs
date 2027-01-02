import assert from "node:assert/strict"
import test from "node:test"
import {
  compactWhalePart, deliveryFlags, deliveryVersions, groundedStudies,
  hairLocks, legacyWhaleLod, mobileWhale, pack, whaleTriangles
} from "./whale_mobile.mjs"

test("trial flags select distinct candidates including the kneeling revision", () => {
  assert.equal(new Set(deliveryVersions).size,deliveryVersions.length)
  // Instrumentation reports numeric versions, so "30.60" and "30.6" would collide.
  assert.ok(deliveryVersions.every(version=>Number.isFinite(Number(version))&&String(Number(version))===version))
  assert.ok(deliveryFlags.includes("--v30.6"))
  assert.ok(deliveryFlags.includes("--v31"))
  assert.ok(deliveryFlags.includes("--v31.1"))
  for (const version of deliveryVersions.slice(deliveryVersions.indexOf("31.2"))) {
    assert.ok(deliveryFlags.includes("--v"+version))
    assert.ok(groundedStudies.has("Whale portrait study "+version))
    assert.equal(legacyWhaleLod(version),false)
  }
  assert.ok(groundedStudies.has("Whale portrait study 31.1"))
  assert.ok(groundedStudies.has("Whale portrait study 31"))
  assert.ok(groundedStudies.has("Whale portrait study 30.6"))
  assert.ok(!groundedStudies.has("Whale portrait study 30.5"))
})

test("only archived reduced candidates opt into the old LOD", () => {
  for (const version of ["30","30.2","30.3"]) assert.equal(legacyWhaleLod(version),true)
  for (const version of ["30.31","30.4","30.41","30.5","30.6","31","31.1"]) assert.equal(legacyWhaleLod(version),false)
})

function indexedMesh(count) {
  const indices = new Uint32Array(count)
  for (let i = 0; i < count; i++) indices[i] = i % 3
  const chunks = [Buffer.from(indices.buffer), Buffer.alloc(36)]
  const doc = {
    asset:{version:"2.0",extras:{vrm:true}}, buffers:[{}], bufferViews:[{buffer:0},{buffer:0}],
    meshes:[{primitives:[{attributes:{POSITION:1},indices:0}]}],
    accessors:[
      {bufferView:0,componentType:5125,count,type:"SCALAR"},
      {bufferView:1,componentType:5126,count:3,type:"VEC3"}
    ]
  }
  return {doc, chunks, indices}
}

test("headset geometry preserves the source above both former triangle ceilings", async () => {
  const {doc,chunks} = indexedMesh(320001 * 3)
  const source = pack(doc,chunks)
  const expected = Buffer.from(source)
  assert.deepEqual(await mobileWhale(source), expected)
  assert.equal(whaleTriangles(doc,i=>chunks[i]), 320001)
})

test("triangle reporting rejects truncated, incomplete or out-of-range indices", async () => {
  const {doc,chunks,indices} = indexedMesh(6)
  const check = () => whaleTriangles(doc,i=>chunks[i])
  assert.equal(check(), 2)
  doc.accessors[0].count = 5
  assert.throws(check, /triangle/)
  doc.accessors[0].count = 9
  assert.throws(check, /truncated/)
  doc.accessors[0].count = 6
  indices[4] = 3
  assert.throws(check, /vertex/)
  await assert.rejects(mobileWhale(pack(doc,chunks)), /vertex/)
})

test("front fringe and oblique silhouettes are protected independently in each height band", () => {
  const ring = y => [-.2,y,0, .2,y,0, 0,y,-.2, 0,y,.4, .18,y,.3, 0,y,0, 0,y,.28]
  const locks = hairLocks(new Float32Array([...ring(1.3), ...ring(1.5)]))
  // The final point lies inside both outlines but covers the eyes only on the upper ring.
  assert.deepEqual([...locks], [1,1,1,1,1,0,0, 1,1,1,1,1,0,1])
})

function square() {
  // A square with a removable central vertex, UVs and a two-bone binding.
  return {
    POSITION: new Float32Array([0,0,0, .5,.5,0, 1,0,0, 1,1,0, 0,1,0]),
    TEXCOORD_0: new Float32Array([0,0, .5,.5, 1,0, 1,1, 0,1]),
    JOINTS_0: new Uint8Array([1,2,0,0, 2,3,0,0, 3,4,0,0, 4,5,0,0, 5,6,0,0]),
    WEIGHTS_0: new Float32Array([1,0,0,0, .5,.5,0,0, .75,.25,0,0, .25,.75,0,0, 0,1,0,0]),
  }
}

test("mobile reduction keeps winding, shared corners and the exact original skin and UV rows", () => {
  const source = square()
  const kept = new Uint32Array([3,4,0, 0,2,3])
  const locks = new Uint8Array([1,0,1,1,1])
  const {attributes, indices} = compactWhalePart(source, kept, locks)
  assert.deepEqual(indices, new Uint16Array([0,1,2, 2,3,0]))
  for (const [name, stream] of Object.entries(source)) {
    const width = stream.length / locks.length
    const projected = attributes[name]
    assert.equal(projected.constructor, stream.constructor)
    assert.equal(projected.length, width * 4)
    kept.forEach((i, k) => {
      const j = indices[k]
      assert.deepEqual(projected.slice(j*width, (j+1)*width), stream.slice(i*width, (i+1)*width))
    })
  }
  assert.deepEqual(source, square())
})

test("lost fringe points, incomplete faces and broken vertex streams stop mobile export", () => {
  const attrs = square(), locks = new Uint8Array(5)
  assert.throws(() => compactWhalePart(attrs, [0,2,3], locks.fill(1)), /Protected vertex/)
  locks.fill(0)
  assert.throws(() => compactWhalePart(attrs, [0,2], locks))
  assert.throws(() => compactWhalePart(attrs, [0,2,5], locks))
  attrs.JOINTS_0 = attrs.JOINTS_0.slice(0, 16)
  assert.throws(() => compactWhalePart(attrs, [0,2,3], locks), /JOINTS_0/)
})
