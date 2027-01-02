import assert from "node:assert/strict"
import test from "node:test"
import {compactWhalePart, hairLocks} from "./whale_mobile.mjs"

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
