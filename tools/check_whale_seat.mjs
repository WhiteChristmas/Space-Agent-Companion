// Offline regression for the two private whale exports (Japanese Seiza / 正座).
// Only compare complete triangles on the selected shells. Exclude mixed seams and the shoulder.
import assert from "node:assert/strict"
import fs from "node:fs"
import * as T from "../build/seatqa/node_modules/three/build/three.module.js"
import { MeshBVH } from "../build/seatqa/node_modules/three-mesh-bvh/src/index.js"

function pose(j, a, arr, xyz, clipName, frame, transition, hem) {
  let objects = j.nodes.map((n) => {
    let o = new T.Object3D()
    o.position.fromArray(n.translation || [0, 0, 0])
    return o
  })
  j.nodes.forEach((n, i) => n.children?.forEach((k) => objects[i].add(objects[k])))
  // glTF LINEAR uses spherical interpolation for rotations. Sample the
  // incoming clip separately so its initial pose is not assumed to be neutral.
  function sample(name, at, mix) {
    const anim = j.animations.find(x => x.name === name)
    for (const { target, sampler } of anim.channels) {
      const track = anim.samplers[sampler]
      assert.equal(track.interpolation, "LINEAR")
      const out = arr(track.output)
      const rotation = target.path === "rotation"
      const key = rotation ? "quaternion" : target.path === "translation" ? "position" : "scale"
      const joint = objects[target.node][key]
      const width = rotation ? 4 : 3
      const blend = rotation ? "slerp" : "lerp"
      const i = Math.floor(at)
      const value = joint.clone().fromArray(out, i * width)
      if (at !== i) value[blend](joint.clone().fromArray(out, (i + 1) * width), at - i)
      joint[blend](value, mix)
    }
  }
  sample(clipName, frame, 1)
  if (transition) sample(transition.name, transition.weight * 4, transition.weight)
  if(hem){
    const spec=[
      ["SkirtFront",58,0,0,8],
      ["HemFront",85,0,0,14],
      ["SkirtRight",16,8,1,4],
      ["HemRight",16,12,1,6],
      ["SkirtLeft",16,8,-1,4],
      ["HemLeft",16,12,-1,6],
    ]
    for(const [name,pitch,liftRoll,sideDir,sideRoll] of spec){
      const joint=objects[j.nodes.findIndex(node=>node.name===name)]
      const roll=sideDir===0?sideRoll*hem.side:sideDir*(liftRoll*hem.lift+sideRoll*Math.max(0,sideDir*hem.side))
      joint.quaternion.multiply(new T.Quaternion().setFromEuler(new T.Euler(
        -pitch*hem.lift*Math.PI/180,0,roll*Math.PI/180)))
    }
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
  let groups = { Left: [], Right: [], LeftKnee: [], RightKnee: [], Dress: [], Hand: [], PalmL: [], PalmR: [], CuffL: [], CuffR: [], Upper: [] }
  const upper = /^(Head|BackHair|Chest|Spine|Ahoge|Lip|pupil|Eyelid)/
  function group(i) {
    let best = 0
    for (let k = 1; k < 4; k++) if (W[i * 4 + k] > W[i * 4 + best]) best = k
    let n = bones[J[i * 4 + best]],
      w = W[i * 4 + best],
      y = xyz[3 * i + 1]
    if (/^(Left|Right)(Shin|Foot)$/.test(n)) return n.startsWith("Left") ? "Left" : "Right"
    if (/^(Left|Right)Thigh$/.test(n)) return n.startsWith("Left") ? "LeftKnee" : "RightKnee"
    if (upper.test(n)) return "Upper"
    if (/^(Skirt|Hem)/.test(n)) return "Dress"
    if (/^(Left|Right)(Elbow|Hand|(?:Thumb|Index|Middle|Ring|Pinky)(?:Tip|Distal)?)$/.test(n) && w > 0.4 && y < 0.56) return "Hand"
  }
  for (let i = 0; i < ids.length; i += 3) {
    let g = group(ids[i])
    if (g && group(ids[i + 1]) === g && group(ids[i + 2]) === g) groups[g].push(...ids.subarray(i, i + 3))
  }
  for(const k of [0,4]){
    const part=idParts[k]
    for(let i=0;i<part.length;i+=3){
      const tri=part.subarray(i,i+3)
      if(k===0&&!tri.every(j=>group(j)==="Hand"))continue
      const side=xyz[3*tri[0]]<-.025?"L":"R"
      groups[(k===0?"Cuff":"Palm")+side].push(...tri)
    }
  }
  // Exclude the common interdigital web, where neighbours share edges.
  const fingers=[]
  for(const side of ["Left","Right"]){
    const names=["Thumb","Index","Middle","Ring","Pinky"].map(k=>side+k)
    fingers.push(names)
    for(const name of names)groups[name]=[]
  }
  for(let i=0;i<idParts[4].length;i+=3){
    const tri=idParts[4].subarray(i,i+3)
    const name=bones[J[4*tri[0]+1]]
    if(fingers.some(hand=>hand.includes(name))&&tri.every(j=>bones[J[4*j+1]]===name&&W[4*j]<.1)){
      groups[name].push(...tri)
    }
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
  function checkFingers(label){
    for(const hand of fingers){
      for(const name of hand)geoms[name].boundsTree.refit()
      for(const l of hand)for(const r of hand)if(l<r){
        if(geoms[l].boundsTree.bvhcast(geoms[r].boundsTree,mat,{
          intersectsTriangles:(a,b)=>a.intersectsTriangle(b)
        }))issues.push(file+" "+label+" "+l+"/"+r+" overlap")
      }
    }
  }
  const restDressSize = geoms.Dress.boundingBox.getSize(new T.Vector3())
  const clip = j.animations.find((x) => x.name === "sitSeiza")
  assert.ok(clip, file + " missing sitSeiza clip")
  const count = j.accessors[clip.samplers[0].input].count
  assert.equal(count, 241)
  let floorMin = Infinity
  let issues = []
  const samples = Array.from({length: 2 * count - 1}, (_, i) => ({frame: i / 2}))
  // The accelerated exit traverses the same samples in reverse or forward.
  // Crossfade only from standing endpoints, never directly from bent knees.
  for (const frame of [0, 240]) {
    for (const name of ["listen", "talk", "wave"]) {
      for (let step = 1; step < 10; step++) samples.push({frame, transition: {name, weight: step / 10}})
    }
  }
  for (const {frame, transition} of samples) {
    const label = transition ? `f${frame}->${transition.name}@${transition.weight}` : "f" + frame
    xyz.set(rest)
    pose(j, a, arr, xyz, "sitSeiza", frame, transition)
    checkFingers(label)
    for (let geo of [geoms.Left,geoms.Right,geoms.LeftKnee,geoms.RightKnee,geoms.Hand,geoms.Dress]) {
      geo.boundsTree.refit()
      geo.boundsTree.getBoundingBox((geo.boundingBox = new T.Box3()))
    }
    for (const name of ["Left","Right","LeftKnee","RightKnee","Hand","Dress"]) {
      const geo=geoms[name]
      assert.ok(!geo.boundingBox.isEmpty(), name)
      floorMin = Math.min(floorMin, geo.boundingBox.min.y)
      if (geo.boundingBox.min.y < -0.005) {
        issues.push(`${file} ${label} floor ${name}=${geo.boundingBox.min.y.toFixed(4)}`)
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
    if (!transition && frame === 120) {
      const gap = geoms.Hand.boundsTree.closestPointToGeometry(geoms.Dress, mat).distance
      assert.ok(gap > 0 && gap < .018, file + " seated hand/cloth gap " + gap)
      console.log(file, "hand/cloth gap", gap.toFixed(4))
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
      ["Left", "Dress"],
      ["Right", "Dress"],
      ["LeftKnee", "Dress"],
      ["RightKnee", "Dress"],
      ["Hand", "Dress"],
      ["Left", "Hand"],
      ["Right", "Hand"],
    ]) {
      const overlap = geoms[x].boundsTree.bvhcast(geoms[y].boundsTree, mat, {
        intersectsTriangles: (a, b) => a.intersectsTriangle(b),
      })
      if (overlap) issues.push(`${file} ${label} overlap ${x}/${y}`)
    }
  }
  // Reproduce the post-animation hem offsets on standing poses.
  let hemSamples=0,maxZ=0
  for(const clip of ["idle","listen","talk","think"]){
    const last=j.accessors[j.animations.find(a=>a.name===clip).samplers[0].input].count-1
    for(const side of [-1,0,1])for(let i=0;i<=10;i++){
      xyz.set(rest)
      pose(j,a,arr,xyz,clip,last/2,null,{lift:i/10,side})
      hemSamples++
      geoms.Dress.boundsTree.refit()
      const bounds=geoms.Dress.boundsTree.getBoundingBox(new T.Box3())
      maxZ=Math.max(maxZ,bounds.max.z)
      for(const name of ["Left","Right","LeftKnee","RightKnee","Hand"]){
        geoms[name].boundsTree.refit()
        if(geoms.Dress.boundsTree.bvhcast(geoms[name].boundsTree,mat,{
          intersectsTriangles:(a,b)=>a.intersectsTriangle(b)
        }))issues.push(file+" "+clip+" lift "+i+" side "+side+" overlap "+name)
      }
    }
  }
  assert.ok(maxZ>.34 && maxZ<.47, "lifted hem depth outside stage")
  console.log(file,hemSamples,"hem samples",maxZ)
  // Include the full hand surface, not just joints. Wave at a normal viewing
  // height, maintain a distinct finger fan, and clear the apron on the way up.
  const tipIds = ["Thumb","Index","Middle","Ring","Pinky"].map(name=>{
    const id=bones.indexOf("Right"+name+(name==="Thumb"?"Tip":"Distal"))
    const selected=[...new Set(idParts[4])].filter(i=>[2,3].some(k=>J[4*i+k]===id&&W[4*i+k]>.75))
    assert.ok(id>=0&&selected.length>=3, name+" has no skinned fingertip")
    return selected
  })
  let armSamples=0
  for(const anim of j.animations){
    if(anim.name==="sitSeiza"||anim.channels.length<10)continue
    const last=j.accessors[anim.samplers[0].input].count-1
    const greeting=["wave","hello"].includes(anim.name)
    const steps=greeting||["think","clap","hug","proud","shy","work"].includes(anim.name)?last:8
    for(let i=0;i<=steps;i++){
      const f=i*last/steps
      xyz.set(rest)
      pose(j,a,arr,xyz,anim.name,f)
      armSamples++
      checkFingers(anim.name+" f"+f)
      for(const name of ["Hand","Dress","PalmL","PalmR","CuffL","CuffR","Upper"])geoms[name].boundsTree.refit()
      for(const [l,r] of [["Hand","Dress"],["PalmL","PalmR"],["CuffL","CuffR"],
         ["PalmL","CuffR"],["PalmR","CuffL"],["PalmL","Upper"],["PalmR","Upper"],
         ["CuffL","Upper"],["CuffR","Upper"]]){
        if(geoms[l].boundsTree.bvhcast(geoms[r].boundsTree,mat,{
          intersectsTriangles:(a,b)=>a.intersectsTriangle(b)
        }))issues.push(file+" "+anim.name+" f"+f+" "+l+"/"+r+" overlap")
      }
      if(greeting&&i===Math.floor(steps/2)){
        const tips=tipIds.map(ids=>{
          const v=new T.Vector3()
          for(const id of ids)v.add(new T.Vector3().fromArray(xyz,3*id))
          return v.divideScalar(ids.length)
        })
        assert.ok(tips[2].y>.72&&tips[0].x<tips[4].x,"wave must raise and turn the palm")
        for(let k=1;k<tips.length;k++)assert.ok(tips[k].distanceTo(tips[k-1])>.006,"collapsed fingers")
      }
    }
  }
  console.log(file,"standing arm samples",armSamples)
  console.log(file, samples.length, "samples", "floorMin=", floorMin.toFixed(4), "issues=", issues.length)

  // --- W-P0-4 Regression Gate 1: Topology check (body/cloth/stocking primitives) ---
  const vCount = rest.length / 3
  const weldMap = new Map()
  const vWeld = new Int32Array(vCount)
  let uniqV = 0
  for (let i = 0; i < vCount; i++) {
    const k = `${Math.round(rest[3 * i] * 1e5)},${Math.round(rest[3 * i + 1] * 1e5)},${Math.round(rest[3 * i + 2] * 1e5)}`
    let id = weldMap.get(k)
    if (id === undefined) { id = uniqV++; weldMap.set(k, id) }
    vWeld[i] = id
  }
  const edgeCnt = new Map()
  const bodyStockIds = [...idParts.slice(0, 3), idParts[4]] // exclude open eyelid crescent shells
  for (const part of bodyStockIds) {
    for (let i = 0; i < part.length; i += 3) {
      const w0 = vWeld[part[i]], w1 = vWeld[part[i + 1]], w2 = vWeld[part[i + 2]]
      for (const [p, q] of [[w0, w1], [w1, w2], [w2, w0]]) {
        if (p === q) continue
        const ek = p < q ? p * 1e7 + q : q * 1e7 + p
        edgeCnt.set(ek, (edgeCnt.get(ek) || 0) + 1)
      }
    }
  }
  let boundaryEdges = 0, nonManifoldEdges = 0
  for (const c of edgeCnt.values()) {
    if (c === 1) boundaryEdges++
    else if (c > 2) nonManifoldEdges++
  }
  console.log(file, "topology:", { boundaryEdges, nonManifoldEdges })
  // Original source has 0 open/non-manifold edges; after simplification fin pruning
  // and shoe/pinhole capping, keep non-manifold <= 6 and residual boundary <= 150.
  if (nonManifoldEdges > 6 || boundaryEdges > 150) {
    issues.push(`${file} topology boundary=${boundaryEdges} nonManifold=${nonManifoldEdges}`)
  }

  // --- W-P0-4 Regression Gate 2: Static weight continuity across Spine/Chest/Root/Skirt/Fluke ---
  const domBone = i => {
    let best = 0
    for (let k = 1; k < 4; k++) if (W[4 * i + k] > W[4 * i + best]) best = k
    return bones[J[4 * i + best]]
  }
  const weightL1 = (u, v) => {
    const m = new Map()
    for (let k = 0; k < 4; k++) {
      if (W[4 * u + k] > 0) m.set(J[4 * u + k], (m.get(J[4 * u + k]) || 0) + W[4 * u + k])
      if (W[4 * v + k] > 0) m.set(J[4 * v + k], (m.get(J[4 * v + k]) || 0) - W[4 * v + k])
    }
    let s = 0; for (const d of m.values()) s += Math.abs(d)
    return s * 0.5
  }
  const torsoRe = /^(Root|Spine|Chest|Skirt|Hem|Fluke)/
  const skipStaticRe = /^(pupil|UpperLip|LowerLip|LeftCorner|RightCorner|LipWidth|Eyelid|Ahoge)/
  let jumpCount = 0, maxTorsoJump = 0
  for (const part of bodyStockIds) {
    for (let i = 0; i < part.length; i += 3) {
      for (const [u, v] of [[part[i], part[i + 1]], [part[i + 1], part[i + 2]], [part[i + 2], part[i]]]) {
        const bu = domBone(u), bv = domBone(v)
        if (skipStaticRe.test(bu) || skipStaticRe.test(bv)) continue
        if (!torsoRe.test(bu) || !torsoRe.test(bv)) continue
        const len = Math.hypot(rest[3 * u] - rest[3 * v], rest[3 * u + 1] - rest[3 * v + 1], rest[3 * u + 2] - rest[3 * v + 2])
        if (len >= 0.03) continue
        const d = weightL1(u, v)
        if (d > maxTorsoJump) maxTorsoJump = d
        if (d > 0.60) jumpCount++
      }
    }
  }
  console.log(file, "torso weight jump:", { maxTorsoJump: +maxTorsoJump.toFixed(3), jumpCount })
  if (jumpCount > 0 || maxTorsoJump > 0.55) {
    issues.push(`${file} static torso weight jump > 0.60: ${jumpCount} edges (max=${maxTorsoJump.toFixed(3)})`)
  }

  // --- W-P0-4 Regression Gate 3: Dynamic edge stretch check (shake/bow/dance/wave/sitSeiza) ---
  const skipStretchRe = /^(UpperLip|LowerLip|LeftCorner|RightCorner|LipWidth|Eyelid|pupil)/
  const stretchReport = {}
  for (const [cName, frac] of [["shake", 0.125], ["bow", 0.5], ["dance", 0.25], ["wave", 0.5], ["sitSeiza", 0.5]]) {
    const anim = j.animations.find(x => x.name === cName)
    const fCount = j.accessors[anim.samplers[0].input].count
    const fr = Math.min(fCount - 1, Math.round(frac * (fCount - 1)))
    xyz.set(rest)
    pose(j, a, arr, xyz, cName, fr)
    let worst = 1, worstInfo = ""
    for (const part of bodyStockIds) {
      for (let i = 0; i < part.length; i += 3) {
        for (const [u, v] of [[part[i], part[i + 1]], [part[i + 1], part[i + 2]], [part[i + 2], part[i]]]) {
          const bu = domBone(u), bv = domBone(v)
          if (skipStretchRe.test(bu) || skipStretchRe.test(bv)) continue
          const rLen = Math.hypot(rest[3 * u] - rest[3 * v], rest[3 * u + 1] - rest[3 * v + 1], rest[3 * u + 2] - rest[3 * v + 2])
          if (rLen < 0.0015) continue
          const pLen = Math.hypot(xyz[3 * u] - xyz[3 * v], xyz[3 * u + 1] - xyz[3 * v + 1], xyz[3 * u + 2] - xyz[3 * v + 2])
          const ratio = pLen / rLen
          if (ratio > worst) { worst = ratio; worstInfo = `${bu}<->${bv} y=${((rest[3*u+1]+rest[3*v+1])*0.5).toFixed(3)}` }
        }
      }
    }
    stretchReport[cName] = +worst.toFixed(2)
    const maxAllowed = cName === "sitSeiza" ? 3.5 : 2.5
    if (worst > maxAllowed) issues.push(`${file} stretch ${cName}@${frac} = ${worst.toFixed(2)}x > ${maxAllowed}x (${worstInfo})`)
  }
  console.log(file, "max edge stretch:", stretchReport)

  if (issues.length) {
    for (const s of issues.slice(0, 12)) console.error("  ", s)
    process.exitCode = 1
  }
}
