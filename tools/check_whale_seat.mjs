// Offline regression for the two private whale exports (Japanese Seiza / 正座).
// Only compare complete triangles on the selected shells. Exclude mixed seams and the shoulder.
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
    prims = j.meshes[0].primitives,
    a = prims[0].attributes
  function bytes(i) {
    let v = j.bufferViews[i],
      k = e + 8 + (v.byteOffset || 0)
    return b.subarray(k, k + v.byteLength)
  }
  function arr(i, T = Float32Array) {
    let f = bytes(j.accessors[i].bufferView)
    return new T(f.buffer, f.byteOffset, f.length / T.BYTES_PER_ELEMENT)
  }
  let xyz = arr(a.POSITION)
  const idParts = prims.map((p) => arr(p.indices, Uint32Array))
  const totalIds = idParts.reduce((s, x) => s + x.length, 0)
  const ids = new Uint32Array(totalIds)
  for (let off = 0, k = 0; k < idParts.length; k++) {
    ids.set(idParts[k], off)
    off += idParts[k].length
  }

  let J = arr(a.JOINTS_0, Uint16Array),
    W = arr(a.WEIGHTS_0),
    bones = j.skins[0].joints.map((i) => j.nodes[i].name)
  let groups = { Left: [], Right: [], LeftKnee: [], RightKnee: [], Dress: [], Hand: [] }
  function group(i) {
    let best = 0
    for (let k = 1; k < 4; k++) if (W[i * 4 + k] > W[i * 4 + best]) best = k
    let n = bones[J[i * 4 + best]],
      w = W[i * 4 + best],
      y = xyz[3 * i + 1]
    if (/^(Left|Right)(Shin|Foot)$/.test(n)) return n.startsWith("Left") ? "Left" : "Right"
    if (/^(Left|Right)Thigh$/.test(n)) return n.startsWith("Left") ? "LeftKnee" : "RightKnee"
    if (/^(Skirt|Hem)/.test(n)) return "Dress"
    if (/^(Left|Right)(Elbow|Hand)$/.test(n) && w > 0.4 && y < 0.56) return "Hand"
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
    geo.boundsTree.getBoundingBox((geo.boundingBox = new T.Box3()))
  }
  const restDressSize = geoms.Dress.boundingBox.getSize(new T.Vector3())
  const clip = j.animations.find((x) => x.name === "sitSeiza")
  assert.ok(clip, file + " missing sitSeiza clip")
  const count = j.accessors[clip.samplers[0].input].count
  assert.equal(count, 241)
  let floorMin = Infinity
  let issues = []
  for (let frame = 0; frame < count; frame += 2) {
    xyz.set(rest)
    pose(j, a, arr, xyz, "sitSeiza", frame)
    for (let geo of Object.values(geoms)) {
      geo.boundsTree.refit()
      geo.boundsTree.getBoundingBox((geo.boundingBox = new T.Box3()))
    }
    for (const [name, geo] of Object.entries(geoms)) {
      assert.ok(!geo.boundingBox.isEmpty(), name)
      floorMin = Math.min(floorMin, geo.boundingBox.min.y)
      if (geo.boundingBox.min.y < -0.005) {
        issues.push(`${file} f${frame} floor ${name}=${geo.boundingBox.min.y.toFixed(4)}`)
      }
    }
    if (frame === 224) {
      assert.ok(geoms.Left.boundingBox.min.y <= 0.008 && geoms.Left.boundingBox.min.z >= 0.02,
        `left leg must stand upright by f224 (y=${geoms.Left.boundingBox.min.y.toFixed(4)}, z=${geoms.Left.boundingBox.min.z.toFixed(4)})`)
      assert.ok(geoms.Right.boundingBox.min.y <= 0.008 && geoms.Right.boundingBox.min.z >= 0.02,
        `right leg must stand upright by f224 (y=${geoms.Right.boundingBox.min.y.toFixed(4)}, z=${geoms.Right.boundingBox.min.z.toFixed(4)})`)
      console.log(file, "f224 stand-up:", {
        LeftMinY: +geoms.Left.boundingBox.min.y.toFixed(4),
        LeftMinZ: +geoms.Left.boundingBox.min.z.toFixed(4),
        RightMinY: +geoms.Right.boundingBox.min.y.toFixed(4),
        RightMinZ: +geoms.Right.boundingBox.min.z.toFixed(4),
        DressMinY: +geoms.Dress.boundingBox.min.y.toFixed(4),
      })
    }
    if (frame === 120) {
      assert.ok(geoms.Left.boundingBox.min.z < geoms.LeftKnee.boundingBox.max.z, "left calf must tuck backward")
      assert.ok(geoms.Right.boundingBox.min.z < geoms.RightKnee.boundingBox.max.z, "right calf must tuck backward")
      const dressSize = geoms.Dress.boundingBox.getSize(new T.Vector3())
      assert.ok(dressSize.x > restDressSize.x + 0.04, `skirt must flare laterally (${dressSize.x.toFixed(3)} vs ${restDressSize.x.toFixed(3)})`)
      assert.ok(dressSize.z > restDressSize.z + 0.04, `skirt must flare fore-aft (${dressSize.z.toFixed(3)} vs ${restDressSize.z.toFixed(3)})`)
      console.log(file, "f120 bounds:", {
        LeftMinY: +geoms.Left.boundingBox.min.y.toFixed(3),
        LeftZ: [ +geoms.Left.boundingBox.min.z.toFixed(3), +geoms.Left.boundingBox.max.z.toFixed(3) ],
        RightZ: [ +geoms.Right.boundingBox.min.z.toFixed(3), +geoms.Right.boundingBox.max.z.toFixed(3) ],
        KneeZ: [ +geoms.LeftKnee.boundingBox.min.z.toFixed(3), +geoms.LeftKnee.boundingBox.max.z.toFixed(3) ],
        DressY: [ +geoms.Dress.boundingBox.min.y.toFixed(3), +geoms.Dress.boundingBox.max.y.toFixed(3) ],
        DressXZ: [ +dressSize.x.toFixed(3), +dressSize.z.toFixed(3) ],
        RestDressXZ: [ +restDressSize.x.toFixed(3), +restDressSize.z.toFixed(3) ],
        HandY: [ +geoms.Hand.boundingBox.min.y.toFixed(3), +geoms.Hand.boundingBox.max.y.toFixed(3) ],
        HandZ: [ +geoms.Hand.boundingBox.min.z.toFixed(3), +geoms.Hand.boundingBox.max.z.toFixed(3) ],
      })
    }
    for (let [x, y] of [
      ["Left", "Right"],
      ["Hand", "Dress"],
      ["Left", "Hand"],
      ["Right", "Hand"],
    ]) {
      const overlap = geoms[x].boundsTree.bvhcast(geoms[y].boundsTree, mat, {
        intersectsTriangles: (a, b) => a.intersectsTriangle(b),
      })
      if (overlap) issues.push(`${file} f${frame} overlap ${x}/${y}`)
    }
  }
  console.log(file, "floorMin=", floorMin.toFixed(4), "issues=", issues.length)
  if (issues.length) {
    for (const s of issues.slice(0, 8)) console.error("  ", s)
    process.exitCode = 1
  }
}
