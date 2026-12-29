// Offline regression for the two private whale exports. Only compare complete
// triangles on the selected shells. Exclude mixed seams and the shoulder.
import assert from "node:assert/strict"
import fs from "node:fs"
import * as T from "../build/seatqa/node_modules/three/build/three.module.js"
import { MeshBVH } from "../build/seatqa/node_modules/three-mesh-bvh/src/index.js"
function pose(j, a, arr, xyz, clipName, frame) {
  let objects = j.nodes.map((n) => {
    let o = new T.Object3D()
    o.position.fromArray(n.translation || [0, 0, 0])
    return o
  })
  j.nodes.forEach((n, i) => n.children?.forEach((k) => objects[i].add(objects[k])))
  const anim = j.animations.find((x) => x.name === clipName)
  for (const { target, sampler } of anim.channels) {
    let out = arr(anim.samplers[sampler].output)
    let o = objects[target.node]
    o[
      target.path === "rotation" ? "quaternion" : target.path === "translation" ? "position" : "scale"
    ].fromArray(out, frame * (target.path === "rotation" ? 4 : 3))
  }
  objects.forEach((o) => {
    if (!o.parent) o.updateMatrixWorld(true)
  })
  let skin = j.skins[0],
    ib = arr(skin.inverseBindMatrices),
    mats = skin.joints.map((n, i) =>
      objects[n].matrixWorld.clone().multiply(new T.Matrix4().fromArray(ib, i * 16)),
    )
  let joints = arr(a.JOINTS_0, Uint16Array),
    weights = arr(a.WEIGHTS_0),
    v = new T.Vector3(),
    q = v.clone()
  for (let i = 0; i < xyz.length / 3; i++) {
    v.set(0, 0, 0)
    for (let k = 4 * i; k < 4 * i + 4; k++)
      if (weights[k]) v.addScaledVector(q.fromArray(xyz, i * 3).applyMatrix4(mats[joints[k]]), weights[k])
    v.toArray(xyz, i * 3)
  }
}
for (const file of ["app/src/main/assets/whale-portrait.glb", "build/portraits/whale-desktop.glb"]) {
  let b = fs.readFileSync(file),
    e = 20 + b.readUInt32LE(12),
    j = JSON.parse(b.toString("utf8", 20, e)),
    p = j.meshes[0].primitives[0],
    a = p.attributes
  function bytes(i) {
    let v = j.bufferViews[i],
      k = e + 8 + (v.byteOffset || 0)
    return b.subarray(k, k + v.byteLength)
  }
  function arr(i, T = Float32Array) {
    let f = bytes(j.accessors[i].bufferView)
    return new T(f.buffer, f.byteOffset, f.length / T.BYTES_PER_ELEMENT)
  }
  let xyz = arr(a.POSITION),
    ids = arr(p.indices, Uint32Array)

  let J = arr(a.JOINTS_0, Uint16Array),
    W = arr(a.WEIGHTS_0),
    bones = j.skins[0].joints.map((i) => j.nodes[i].name)
  let groups = { Left: [], Right: [], Dress: [], Hand: [] }
  function group(i) {
    let n = bones[J[i * 4]],
      y = xyz[3 * i + 1]
    if (/Shin/.test(n)) return n.slice(0, -4)
    if (/Seated/.test(n)) return "Dress"
    if (/Sleeve/.test(n) && W[i * 4] > 0.2 && y < 0.615) return "Hand"
  }
  for (let i = 0; i < ids.length; i += 3) {
    let g = group(ids[i])
    if (g && group(ids[i + 1]) === g && group(ids[i + 2]) === g) groups[g].push(...ids.subarray(i, i + 3))
  }
  const rest = xyz.slice(),
    geoms = {},
    mat = new T.Matrix4()
  for (let [name, g] of Object.entries(groups)) {
    let geo = (geoms[name] = new T.BufferGeometry())
    geo.setAttribute("position", new T.BufferAttribute(xyz, 3))
    geo.setIndex(g)
    geo.boundsTree = new MeshBVH(geo)
  }
  const clip = j.animations.find((x) => x.name === "sitCross")
  const count = j.accessors[clip.samplers[0].input].count
  assert.equal(count, 241)
  for (let frame = 0; frame < count; frame++) {
    xyz.set(rest)
    pose(j, a, arr, xyz, "sitCross", frame)
    for (let geo of Object.values(geoms)) {
      geo.boundsTree.refit()
      geo.boundsTree.getBoundingBox((geo.boundingBox = new T.Box3()))
    }
    for (const [name, geo] of Object.entries(geoms)) {
      assert.ok(!geo.boundingBox.isEmpty(), name)
      assert.ok(geo.boundingBox.min.y >= -0.001, file + " frame " + frame + " floor " + name)
    }
    if (frame === 120)
      assert.ok(
        geoms.Left.boundingBox.max.x > 0 && geoms.Right.boundingBox.min.x < -0.05,
        "ankles must cross",
      )
    for (let [x, y] of [
      ["Left", "Dress"],
      ["Right", "Dress"],
      ["Left", "Right"],
      ["Hand", "Dress"],
      ["Left", "Hand"],
      ["Right", "Hand"],
    ]) {
      const overlap = geoms[x].boundsTree.bvhcast(geoms[y].boundsTree, mat, {
        intersectsTriangles: (a, b) => a.intersectsTriangle(b),
      })
      assert.ok(!overlap, file + " frame " + frame + " " + x + " / " + y)
    }
  }
  console.log(file, count, "sampled poses passed")
}
