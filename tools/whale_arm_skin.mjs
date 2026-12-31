// Shoulder/elbow weight-seam repair, leaf forearm twist bones, and automatic
// clavicle linkage for DeepSeek-chan.vrm study builds (V16).
import { qNorm, qConj, qMul } from "./whale_stance.mjs"

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x)
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const normVec = v => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

// Swing-twist decomposition: isolate rotation around unit `axis` in shortest hemisphere.
export function decomposeTwist(qDelta, axis) {
  let [x, y, z, w] = qNorm(qDelta)
  if (w < 0) { x = -x; y = -y; z = -z; w = -w }
  const a = normVec(axis)
  const p = x * a[0] + y * a[1] + z * a[2]
  const qt = qNorm([a[0] * p, a[1] * p, a[2] * p, w])
  return qt[3] < 0 ? [-qt[0], -qt[1], -qt[2], -qt[3]] : qt
}

export function scaleTwist(qTwist, fraction) {
  const q = qNorm(qTwist)
  const w = clamp(q[3] < 0 ? -q[3] : q[3], -1, 1)
  const s = q[3] < 0 ? -1 : 1
  const half = Math.acos(w)
  const sinHalf = Math.hypot(q[0], q[1], q[2])
  if (sinHalf < 1e-7) return [0, 0, 0, 1]
  const fHalf = half * fraction
  const fSin = Math.sin(fHalf) / sinHalf
  return qNorm([s * q[0] * fSin, s * q[1] * fSin, s * q[2] * fSin, Math.cos(fHalf)])
}

// Automatic scapulohumeral clavicle lift/protraction from upper_arm EulerXYZ (degrees).
// side = +1 (left), -1 (right). Zero in relaxed hanging A-pose (-54° L / +54° R).
export function clavicleOffset(side, uArmEulerDeg = [0, 0, 0]) {
  const [rx, , rz] = uArmEulerDeg
  const elev = Math.max(0, side * rz + 50)
  const protr = Math.max(0, -rx - 28)
  const shRoll = (side * Math.min(12, 0.14 * elev)) || 0
  const shYaw = (-side * Math.min(5, 0.07 * protr)) || 0
  return {
    shoulder: [0, shYaw, shRoll],
    upperArmCounter: [0, (-0.5 * shYaw) || 0, (-0.55 * shRoll) || 0],
  }
}

function readSparseMap(joints, weights, base) {
  const map = new Map()
  for (let s = 0; s < 4; s++) {
    const wt = weights[base + s]
    if (wt > 0) map.set(joints[base + s], (map.get(joints[base + s]) || 0) + wt)
  }
  return map
}

function onlyAllowed(map, allowedJoints) {
  let bad = 0
  for (const [j, wt] of map.entries()) if (!allowedJoints.has(j)) bad += wt
  return map.size > 0 && bad < 0.02
}

function writeTop4(map, joints, weights, base) {
  const top = [...map.entries()]
    .filter(([, wt]) => wt > 1e-6)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 4)
  const sum = top.reduce((s, [, wt]) => s + wt, 0) || 1
  for (let s = 0; s < 4; s++) {
    joints[base + s] = top[s]?.[0] ?? 0
    weights[base + s] = top[s] ? top[s][1] / sum : 0
  }
}

// Position-welded topological Laplacian smoothing over vertices whose weights
// stay strictly inside `allowedJoints`, keeping UV seams crack-free and leaving
// unrelated islands (neck, collar, ribbon, skirt) untouched.
export function smoothArmWeights(pos, indices, joints, weights, allowedJoints, inBandFn, iterations = 20, alpha = 0.55) {
  const nV = pos.length / 3
  const keyToNode = new Map()
  const vertNode = new Int32Array(nV)
  const nodePos = []
  const nodeVerts = []

  for (let i = 0; i < nV; i++) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2]
    const key = `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`
    let c = keyToNode.get(key)
    if (c === undefined) {
      c = nodePos.length
      keyToNode.set(key, c)
      nodePos.push([x, y, z])
      nodeVerts.push([])
    }
    vertNode[i] = c
    nodeVerts[c].push(i)
  }

  const nC = nodePos.length
  let cur = new Array(nC)
  const allowed = new Uint8Array(nC)
  const mutable = new Uint8Array(nC)

  for (let c = 0; c < nC; c++) {
    const verts = nodeVerts[c]
    const merged = new Map()
    for (const v of verts) {
      for (const [j, wt] of readSparseMap(joints, weights, 4 * v)) {
        merged.set(j, (merged.get(j) || 0) + wt / verts.length)
      }
    }
    cur[c] = merged
    if (onlyAllowed(merged, allowedJoints)) {
      allowed[c] = 1
      const [x, y, z] = nodePos[c]
      if (inBandFn(x, y, z)) mutable[c] = 1
    }
  }

  // Inverse-distance weighted undirected adjacency between allowed canonical nodes.
  const adj = Array.from({ length: nC }, () => new Map())
  const addEdge = (a, b) => {
    if (a === b || !allowed[a] || !allowed[b]) return
    const pa = nodePos[a], pb = nodePos[b]
    const edgeLen = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2])
    const w = 1 / Math.max(0.002, edgeLen)
    if (!adj[a].has(b)) { adj[a].set(b, w); adj[b].set(a, w) }
  }
  for (let t = 0; t < indices.length; t += 3) {
    const a = vertNode[indices[t]], b = vertNode[indices[t + 1]], c = vertNode[indices[t + 2]]
    addEdge(a, b); addEdge(b, c); addEdge(c, a)
  }

  let next = cur.map(m => new Map(m))
  for (let iter = 0; iter < iterations; iter++) {
    for (let c = 0; c < nC; c++) {
      if (!mutable[c] || adj[c].size === 0) {
        next[c] = cur[c]
        continue
      }
      const avg = new Map()
      let wSum = 0
      for (const [nb, ew] of adj[c]) {
        wSum += ew
        for (const [j, wt] of cur[nb]) avg.set(j, (avg.get(j) || 0) + ew * wt)
      }
      const blended = new Map()
      for (const [j, wt] of cur[c]) blended.set(j, (1 - alpha) * wt)
      for (const [j, wt] of avg) blended.set(j, (blended.get(j) || 0) + alpha * (wt / wSum))
      const top = [...blended.entries()]
        .filter(([, wt]) => wt > 1e-5)
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .slice(0, 4)
      const total = top.reduce((s, [, wt]) => s + wt, 0) || 1
      next[c] = new Map(top.map(([j, wt]) => [j, wt / total]))
    }
    const tmp = cur; cur = next; next = tmp
  }

  let touchedVerts = 0
  for (let c = 0; c < nC; c++) {
    if (!mutable[c]) continue
    for (const v of nodeVerts[c]) {
      writeTop4(cur[c], joints, weights, 4 * v)
      touchedVerts++
    }
  }
  return { touchedVerts }
}

// Smoothly transfer lower_arm weight onto lower_arm_twist along the distal forearm.
export function splitForearmTwistWeights(pos, joints, weights, twistMap, mode) {
  const nV = pos.length / 3
  let touched = 0
  for (let i = 0; i < nV; i++) {
    const u = Math.abs(pos[3 * i]), y = pos[3 * i + 1]
    if (y <= 1.18) continue
    let t = 0
    if (mode === "sleeve") {
      if (u <= 0.37) continue
      t = smoothstep(0.38, 0.555, u)
    } else if (mode === "skin") {
      if (u <= 0.42) continue
      t = smoothstep(0.42, 0.56, u)
    } else if (mode === "cuff") {
      if (u <= 0.53) continue
      t = 0.35 + 0.55 * smoothstep(0.535, 0.585, u)
    }
    if (t <= 0) continue

    const base = 4 * i
    const map = readSparseMap(joints, weights, base)
    let changed = false
    for (const [lArmJ, twistJ] of twistMap) {
      const wl = map.get(lArmJ) || 0
      if (wl <= 0) continue
      const move = wl * t
      const rem = wl - move
      if (rem < 1e-6) map.delete(lArmJ)
      else map.set(lArmJ, rem)
      map.set(twistJ, (map.get(twistJ) || 0) + move)
      changed = true
    }
    if (changed) {
      writeTop4(map, joints, weights, base)
      touched++
    }
  }
  return touched
}

function readTyped(doc, bin, accId) {
  const a = doc.accessors[accId]
  const v = doc.bufferViews[a.bufferView]
  const Ctor = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType]
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type]
  return {
    acc: a,
    data: new Ctor(bin.buffer, bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0), a.count * comps),
  }
}

const FACIAL_CLIPS = new Set(["jawLevel", "blinkLevel", "gazeLevel", "gazePitch"])

// Install V16 arm skinning improvements on a sculpted VRM GLTF document:
// 1) Weld-aware Laplacian smoothing on shoulder/armpit & elbow seams.
// 2) Add leaf forearm twist bones (lower_arm_twist.L/R) + 55% twist channels.
// 3) Split forearm sleeve, wrist skin, and cuff weights onto the twist bones.
export function installArmSkinning(doc, bin, append) {
  const bodyNode = doc.nodes.find(n => n.name === "Body")
  if (!bodyNode || bodyNode.mesh == null) return
  const skin = doc.skins[bodyNode.skin ?? 0]
  const skinIdx = name => skin.joints.findIndex(ni => doc.nodes[ni].name === name)

  const spine = skinIdx("spine")
  const chest = skinIdx("chest")
  const shL = skinIdx("shoulder.L"), shR = skinIdx("shoulder.R")
  const uArmL = skinIdx("upper_arm.L"), uArmR = skinIdx("upper_arm.R")
  const lArmL = skinIdx("lower_arm.L"), lArmR = skinIdx("lower_arm.R")

  const shoulderAllowed = new Set([spine, chest, shL, shR, uArmL, uArmR].filter(i => i >= 0))
  const elbowAllowed = new Set([uArmL, uArmR, lArmL, lArmR].filter(i => i >= 0))
  const inShoulder = (x, y) => Math.abs(x) >= 0.068 && Math.abs(x) <= 0.215 && y >= 1.18 && y <= 1.44
  const inElbow = (x, y) => Math.abs(x) >= 0.275 && Math.abs(x) <= 0.405 && y >= 1.20 && y <= 1.40

  const bodyMesh = doc.meshes[bodyNode.mesh]
  const primCache = []

  // Phase 1: smooth shoulder & elbow seams before splitting lower_arm weights.
  for (const p of bodyMesh.primitives) {
    const mat = doc.materials[p.material].name
    if (!["Material_upper_body", "Material_skin_unified", "WhalePearlTrim"].includes(mat)) continue
    const pos = readTyped(doc, bin, p.attributes.POSITION).data
    const idx = readTyped(doc, bin, p.indices).data
    const jInfo = readTyped(doc, bin, p.attributes.JOINTS_0)
    const wInfo = readTyped(doc, bin, p.attributes.WEIGHTS_0)
    const joints = jInfo.data.slice()
    const weights = wInfo.data.slice()
    let dirty = false
    if (mat === "Material_upper_body" || mat === "Material_skin_unified") {
      const s = smoothArmWeights(pos, idx, joints, weights, shoulderAllowed, inShoulder, 22, 0.55)
      const e = smoothArmWeights(pos, idx, joints, weights, elbowAllowed, inElbow, 12, 0.50)
      dirty = s.touchedVerts > 0 || e.touchedVerts > 0
    }
    primCache.push({ p, mat, pos, joints, weights, jType: jInfo.acc.componentType, dirty })
  }

  // Phase 2: add leaf forearm twist bones and drive 55% of hand axial twist.
  const ibmSrc = readTyped(doc, bin, skin.inverseBindMatrices).data
  const oldJointCount = skin.joints.length
  const newIbmList = [ibmSrc]
  const twistMap = []
  const twistAnimSpecs = []

  for (const side of ["L", "R"]) {
    const lArmNode = doc.nodes.findIndex(n => n.name === "lower_arm." + side)
    const handNode = doc.nodes.findIndex(n => n.name === "hand." + side)
    if (lArmNode < 0 || handNode < 0) continue
    const lArmSkinIdx = skin.joints.indexOf(lArmNode)
    if (lArmSkinIdx < 0) continue

    const handT = doc.nodes[handNode].translation || [0, 0, 0]
    const handRestQ = qNorm(doc.nodes[handNode].rotation || [0, 0, 0, 1])
    const twistT = [handT[0] * 0.5, handT[1] * 0.5, handT[2] * 0.5]
    const twistNode = doc.nodes.push({
      name: "lower_arm_twist." + side,
      translation: twistT,
      rotation: [0, 0, 0, 1],
    }) - 1
    doc.nodes[lArmNode].children = [...(doc.nodes[lArmNode].children || []), twistNode]
    const twistSkinIdx = skin.joints.push(twistNode) - 1

    const ibm = ibmSrc.slice(16 * lArmSkinIdx, 16 * lArmSkinIdx + 16)
    ibm[12] -= twistT[0]
    ibm[13] -= twistT[1]
    ibm[14] -= twistT[2]
    newIbmList.push(ibm)

    twistMap.push([lArmSkinIdx, twistSkinIdx])
    twistAnimSpecs.push({ handNode, twistNode, handRestQ, axis: normVec(handT) })
  }

  const totalIbm = new Float32Array(skin.joints.length * 16)
  let ibmOff = 0
  for (const arr of newIbmList) { totalIbm.set(arr, ibmOff); ibmOff += arr.length }
  skin.inverseBindMatrices = append(totalIbm, "MAT4", 5126)

  for (const anim of doc.animations || []) {
    if (FACIAL_CLIPS.has(anim.name)) continue
    for (const { handNode, twistNode, handRestQ, axis } of twistAnimSpecs) {
      const ch = anim.channels.find(c => c.target.node === handNode && c.target.path === "rotation")
      if (!ch) continue
      const handSampler = anim.samplers[ch.sampler]
      const qData = readTyped(doc, bin, handSampler.output).data
      const frames = qData.length / 4
      const out = new Float32Array(frames * 4)
      let prevQ = null
      for (let i = 0; i < frames; i++) {
        const qHand = qNorm([qData[4 * i], qData[4 * i + 1], qData[4 * i + 2], qData[4 * i + 3]])
        // Hand delta in lower_arm's local frame (where twist bone rest rotation is identity).
        const qLocal = qMul(qHand, qConj(handRestQ))
        let qOut = scaleTwist(decomposeTwist(qLocal, axis), 0.55)
        if (prevQ && (prevQ[0] * qOut[0] + prevQ[1] * qOut[1] + prevQ[2] * qOut[2] + prevQ[3] * qOut[3]) < 0) {
          qOut = [-qOut[0], -qOut[1], -qOut[2], -qOut[3]]
        }
        prevQ = qOut
        out.set(qOut, 4 * i)
      }
      const outAcc = append(out, "VEC4", 5126)
      const sampler = anim.samplers.push({ input: handSampler.input, interpolation: "LINEAR", output: outAcc }) - 1
      anim.channels.push({ sampler, target: { node: twistNode, path: "rotation" } })
    }
  }

  // Phase 3: split forearm sleeve, wrist skin, and cuff weights onto twist bones.
  const promoteToU16 = skin.joints.length > 255
  for (const item of primCache) {
    const mode = item.mat === "Material_upper_body" ? "sleeve"
      : item.mat === "Material_skin_unified" ? "skin"
      : "cuff"
    const splitTouched = splitForearmTwistWeights(item.pos, item.joints, item.weights, twistMap, mode)
    if (item.dirty || splitTouched > 0 || promoteToU16) {
      const jType = promoteToU16 && item.jType === 5121 ? 5123 : item.jType
      const outJoints = jType === 5123 && !(item.joints instanceof Uint16Array)
        ? new Uint16Array(item.joints)
        : item.joints
      item.p.attributes.JOINTS_0 = append(outJoints, "VEC4", jType)
      item.p.attributes.WEIGHTS_0 = append(item.weights, "VEC4", 5126)
    }
  }

  return { oldJointCount, newJointCount: skin.joints.length }
}
