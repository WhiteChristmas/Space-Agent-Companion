// Procedural complete full-length legs + closed pelvis/undershort dome for the
// whale portrait. Replaces the coarse, truncated dark-baked leg stubs while
// keeping 100% of the original Mary Jane shoes and gold ankle straps (y <= 0.066).
// Includes collar capping and non-manifold fin pruning for clean watertight topology.

const CX = -0.025
const CUT_Y = 0.066

// Measured anatomical profile for the left leg (dx relative to CX; right leg mirrors +dx).
// [y, dx, z, rx, rz]
const LEG_KEYS = [
  [0.052, -0.028, 0.060, 0.0125, 0.0135], // inside shoe collar
  [0.075, -0.028, 0.059, 0.0138, 0.0148], // ankle collar
  [0.115, -0.029, 0.057, 0.0168, 0.0178], // lower shin
  [0.175, -0.032, 0.055, 0.0228, 0.0245], // full calf
  [0.220, -0.033, 0.060, 0.0215, 0.0230], // below knee
  [0.255, -0.034, 0.067, 0.0218, 0.0242], // knee (slight patella contour)
  [0.315, -0.035, 0.071, 0.0265, 0.0285], // lower thigh
  [0.385, -0.036, 0.069, 0.0315, 0.0335], // mid-upper thigh
  [0.455, -0.031, 0.058, 0.0305, 0.0320], // hip top tucked into pelvis dome
]

// Catmull-Rom interpolation across anatomical key rings for smooth organic curves.
function sampleProfile(y) {
  if (y <= LEG_KEYS[0][0]) return LEG_KEYS[0].slice(1)
  const last = LEG_KEYS.length - 1
  if (y >= LEG_KEYS[last][0]) return LEG_KEYS[last].slice(1)
  let i = 0
  while (i < last - 1 && y > LEG_KEYS[i + 1][0]) i++
  const p0 = LEG_KEYS[Math.max(0, i - 1)]
  const p1 = LEG_KEYS[i]
  const p2 = LEG_KEYS[i + 1]
  const p3 = LEG_KEYS[Math.min(last, i + 2)]
  const t = (y - p1[0]) / (p2[0] - p1[0])
  const t2 = t * t, t3 = t2 * t
  const out = [0, 0, 0, 0]
  for (let k = 0; k < 4; k++) {
    const a = p0[k + 1], b = p1[k + 1], c = p2[k + 1], d = p3[k + 1]
    out[k] = 0.5 * (
      (2 * b) +
      (-a + c) * t +
      (2 * a - 5 * b + 4 * c - d) * t2 +
      (-a + 3 * b - 3 * c + d) * t3
    )
  }
  return out
}

// 46 vertical rings from 0.052 to 0.460 with extra dense subdivision across the knee (0.20..0.31).
function buildRingYs() {
  const ys = []
  const pushRange = (y0, y1, steps, includeStart) => {
    for (let s = includeStart ? 0 : 1; s <= steps; s++) ys.push(y0 + (y1 - y0) * s / steps)
  }
  pushRange(0.052, 0.200, 14, true)   // 15 rings (shin/calf)
  pushRange(0.200, 0.310, 16, false)  // 16 rings (dense knee bend ~0.007 spacing)
  pushRange(0.310, 0.460, 15, false)  // 15 rings (thigh/hip)
  return ys
}

function accumulateFaceNormal(pos, nrm, a, b, c) {
  const ax = pos[3 * a], ay = pos[3 * a + 1], az = pos[3 * a + 2]
  const bx = pos[3 * b] - ax, by = pos[3 * b + 1] - ay, bz = pos[3 * b + 2] - az
  const cx = pos[3 * c] - ax, cy = pos[3 * c + 1] - ay, cz = pos[3 * c + 2] - az
  const nx = by * cz - bz * cy
  const ny = bz * cx - bx * cz
  const nz = bx * cy - by * cx
  for (const idx of [a, b, c]) {
    nrm[3 * idx] += nx
    nrm[3 * idx + 1] += ny
    nrm[3 * idx + 2] += nz
  }
}

// Weld vertices by 0.01 mm key to match manifold topology checks accurately.
function buildWeldMap(positions, count) {
  const map = new Map()
  const vMap = new Int32Array(count)
  let next = 0
  for (let i = 0; i < count; i++) {
    const k = `${Math.round(positions[3 * i] * 1e5)},${Math.round(positions[3 * i + 1] * 1e5)},${Math.round(positions[3 * i + 2] * 1e5)}`
    let id = map.get(k)
    if (id === undefined) { id = next++; map.set(k, id) }
    vMap[i] = id
  }
  return vMap
}

// Remove degenerate and non-manifold fin triangles produced by mesh simplification.
function pruneNonManifold(kept, origPos, vMap) {
  const edgeCount = new Map()
  const out = []
  let dropped = 0
  const key = (p, q) => (p < q ? p * 1e7 + q : q * 1e7 + p)
  for (let i = 0; i < kept.length; i += 3) {
    const a = kept[i], b = kept[i + 1], c = kept[i + 2]
    const wa = vMap[a], wb = vMap[b], wc = vMap[c]
    if (wa === wb || wb === wc || wc === wa) { dropped++; continue }
    // Drop near-zero area slivers
    const ux = origPos[3 * b] - origPos[3 * a], uy = origPos[3 * b + 1] - origPos[3 * a + 1], uz = origPos[3 * b + 2] - origPos[3 * a + 2]
    const vx = origPos[3 * c] - origPos[3 * a], vy = origPos[3 * c + 1] - origPos[3 * a + 1], vz = origPos[3 * c + 2] - origPos[3 * a + 2]
    const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
    if (area2 < 1e-10) { dropped++; continue }
    const e0 = key(wa, wb), e1 = key(wb, wc), e2 = key(wc, wa)
    if ((edgeCount.get(e0) || 0) >= 2 || (edgeCount.get(e1) || 0) >= 2 || (edgeCount.get(e2) || 0) >= 2) {
      dropped++
      continue
    }
    edgeCount.set(e0, (edgeCount.get(e0) || 0) + 1)
    edgeCount.set(e1, (edgeCount.get(e1) || 0) + 1)
    edgeCount.set(e2, (edgeCount.get(e2) || 0) + 1)
    out.push(a, b, c)
  }
  return { out, dropped }
}

// Cap any open boundary edges left on the kept mesh (e.g. shoe collars) by fanning
// each closed boundary loop to its centroid so the combined character stays watertight.
function collectBoundaryCaps(kept, origPos, vMap) {
  const edgeMap = new Map()
  const key = (p, q) => (p < q ? p * 1e7 + q : q * 1e7 + p)
  for (let i = 0; i < kept.length; i += 3) {
    const tri = [kept[i], kept[i + 1], kept[i + 2]]
    const wtri = [vMap[tri[0]], vMap[tri[1]], vMap[tri[2]]]
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3]
      const wa = wtri[e], wb = wtri[(e + 1) % 3]
      const ek = key(wa, wb)
      let entry = edgeMap.get(ek)
      if (!entry) { entry = { count: 0, a, b, wa, wb }; edgeMap.set(ek, entry) }
      entry.count++
    }
  }
  // Build directed adjacency for boundary edges (count === 1), reversed so cap winds outward.
  const outEdges = new Map()
  for (const entry of edgeMap.values()) {
    if (entry.count !== 1) continue
    const list = outEdges.get(entry.wb) || []
    list.push(entry)
    outEdges.set(entry.wb, list)
  }
  const visited = new Set()
  const loops = []
  for (const entry of edgeMap.values()) {
    if (entry.count !== 1 || visited.has(entry)) continue
    const loop = []
    let cur = entry
    while (cur && !visited.has(cur)) {
      visited.add(cur)
      loop.push(cur)
      const nexts = (outEdges.get(cur.wa) || []).filter(x => !visited.has(x))
      cur = nexts[0] || null
    }
    if (loop.length >= 2) loops.push(loop)
  }
  return loops
}

export function rebuildWhaleLegs(origPos, origNorm, origUv, origIndices) {
  const origCount = origPos.length / 3
  const parents = Uint32Array.from({ length: origCount }, (_, i) => i)
  const find = i => {
    while (i !== parents[i]) { parents[i] = parents[parents[i]]; i = parents[i] }
    return i
  }
  const seen = new Map()
  for (let i = 0; i < origCount; i++) {
    if (origPos[3 * i + 1] > 0.45) continue
    const key = origPos.subarray(3 * i, 3 * i + 3).join(",")
    if (seen.has(key)) parents[i] = seen.get(key)
    else seen.set(key, i)
  }
  for (let i = 0; i < origIndices.length; i += 3) {
    const a = origIndices[i], b = origIndices[i + 1], c = origIndices[i + 2]
    if (Math.max(origPos[3 * a + 1], origPos[3 * b + 1], origPos[3 * c + 1]) > 0.45) continue
    parents[find(a)] = find(b)
    parents[find(b)] = find(c)
  }
  const legComps = new Set()
  for (let i = 0; i < origCount; i++) {
    if (origPos[3 * i + 1] < 0.09) legComps.add(find(i))
  }

  // Keep every non-leg triangle, and keep shoe triangles (maxY <= CUT_Y) on leg components.
  // Also drop dark torn inner leg-socket rim triangles inside the pelvis cavity.
  const isSocketInner = i => {
    const y = origPos[3 * i + 1]
    if (y < 0.38 || y > 0.485) return false
    return Math.hypot(origPos[3 * i] - CX, origPos[3 * i + 2] - 0.056) < 0.072
  }
  const rawKept = []
  let removed = 0
  let socketRemoved = 0
  for (let i = 0; i < origIndices.length; i += 3) {
    const a = origIndices[i], b = origIndices[i + 1], c = origIndices[i + 2]
    const isLeg = legComps.has(find(a)) && legComps.has(find(b)) && legComps.has(find(c))
    if (isLeg && Math.max(origPos[3 * a + 1], origPos[3 * b + 1], origPos[3 * c + 1]) > CUT_Y) {
      removed++
      continue
    }
    if (isSocketInner(a) && isSocketInner(b) && isSocketInner(c)) {
      socketRemoved++
      continue
    }
    rawKept.push(a, b, c)
  }

  // Clean non-manifold fin triangles produced by meshoptimizer simplification.
  const vMap = buildWeldMap(origPos, origCount)
  const { out: kept, dropped: nonManifoldDropped } = pruneNonManifold(rawKept, origPos, vMap)

  // Detect any open boundary loops (e.g. cut shoe collars) so we can cap them inside the ankle.
  const boundaryLoops = collectBoundaryCaps(kept, origPos, vMap)

  const newPos = []
  const newUv = []
  const newTags = []
  const stockTris = []
  let nextIdx = origCount

  const pushVert = (x, y, z, u, v, tag) => {
    newPos.push(x, y, z)
    newUv.push(u, v)
    newTags.push(tag)
    return nextIdx++
  }

  // Cap open loops on the kept mesh (shoe collars -> white stocking, cut leg sockets / pinholes -> body).
  let cappedEdges = 0
  for (const loop of boundaryLoops) {
    let sx = 0, sy = 0, sz = 0, su = 0, sv = 0
    for (const e of loop) {
      sx += origPos[3 * e.a]; sy += origPos[3 * e.a + 1]; sz += origPos[3 * e.a + 2]
      su += origUv[2 * e.a]; sv += origUv[2 * e.a + 1]
    }
    const cxL = sx / loop.length, cyL = sy / loop.length, czL = sz / loop.length
    const isShoe = cyL < 0.12
    const tag = isShoe ? (cxL < CX ? -1 : 1) : 0
    if (isShoe) {
      const centerIdx = pushVert(cxL, cyL, czL, 0.5, 0.02, tag)
      for (const e of loop) {
        stockTris.push(centerIdx, e.b, e.a)
        cappedEdges++
      }
    } else if (
      cyL >= 0.36 && cyL < 0.50 &&
      loop.every(e => {
        const y = origPos[3 * e.a + 1]
        return y >= 0.36 && y <= 0.50 && Math.hypot(origPos[3 * e.a] - CX, origPos[3 * e.a + 2] - 0.056) < 0.095
      })
    ) {
      const capY = Math.max(cyL + 0.02, 0.495)
      const centerIdx = pushVert(cxL, capY, czL, su / loop.length, sv / loop.length, 0)
      for (const e of loop) {
        kept.push(centerIdx, e.b, e.a)
        cappedEdges++
      }
    } else if (loop.length <= 24) {
      const centerIdx = pushVert(cxL, cyL, czL, su / loop.length, sv / loop.length, 0)
      for (const e of loop) {
        kept.push(centerIdx, e.b, e.a)
        cappedEdges++
      }
    }
  }

  const RAD = 28
  const ringYs = buildRingYs()
  for (const side of [-1, 1]) {
    const rings = []
    for (let r = 0; r < ringYs.length; r++) {
      const y = ringYs[r]
      const [dxAbs, czBase, rx, rz] = sampleProfile(y)
      const cxLeg = CX + side * Math.abs(dxAbs)
      const v = .04 + .91 * (y - .052) / (.460 - .052)
      const ring = []
      for (let j = 0; j < RAD; j++) {
        const theta = (j / RAD) * Math.PI * 2
        // Subtle front patella fullness around the knee (y ~ 0.255, +Z).
        const kneeBump = Math.exp(-Math.pow((y - 0.255) / 0.028, 2))
        const frontSin = Math.max(0, Math.sin(theta))
        const rFront = 0.0022 * kneeBump * frontSin * frontSin
        // Raised knit cuff above the patella; the same leg chain bends
        // both sides of the texture boundary, including the kneeling pose.
        const cuff = .0011 * Math.exp(-Math.pow((y - .310) / .007, 2))
        const x = cxLeg + (rx + cuff) * Math.cos(theta)
        const z = czBase + (rz + cuff + rFront) * Math.sin(theta)
        // Seamless cyclic horizontal UV wrapping; mirror by side so u=0.05 is always inner thigh.
        const u = 0.5 + 0.45 * side * Math.cos(theta)
        ring.push(pushVert(x, y, z, u, v, side))
      }
      rings.push(ring)
    }
    for (let r = 0; r < rings.length - 1; r++) {
      const lo = rings[r], hi = rings[r + 1]
      for (let j = 0; j < RAD; j++) {
        const j1 = (j + 1) % RAD
        // Outward winding: (a, c, d) and (a, d, b)
        stockTris.push(lo[j], hi[j], hi[j1], lo[j], hi[j1], lo[j1])
      }
    }
    // Close bottom cap inside the shoe (outward normal -Y).
    const [, czBot] = sampleProfile(ringYs[0])
    const botCenter = pushVert(CX + side * Math.abs(LEG_KEYS[0][1]), ringYs[0], czBot, 0.5, .04, side)
    const botRing = rings[0]
    for (let j = 0; j < RAD; j++) {
      const j1 = (j + 1) % RAD
      stockTris.push(botCenter, botRing[j1], botRing[j])
    }
    // Close top cap tucked inside the pelvis dome (outward normal +Y).
    const lastR = ringYs.length - 1
    const [dxTop, czTop] = sampleProfile(ringYs[lastR])
    const topCenter = pushVert(CX + side * Math.abs(dxTop), ringYs[lastR], czTop, 0.5, .95, side)
    const topRing = rings[lastR]
    for (let j = 0; j < RAD; j++) {
      const j1 = (j + 1) % RAD
      stockTris.push(topCenter, topRing[j], topRing[j1])
    }
  }

  // Continuous watertight Pelvis + Hips + Bare Waist/Tummy Body Core (y = 0.396..0.605)
  // extending upward into the bodice so lifting the skirt never shows empty sky above the briefs.
  const CORE_KEYS = [
    [0.396, 0.056, 0.024, 0.020, 0.865], // lower crotch curve
    [0.412, 0.056, 0.056, 0.041, 0.882], // crotch-to-hip flare
    [0.432, 0.056, 0.068, 0.049, 0.905], // lower briefs hip
    [0.454, 0.056, 0.069, 0.050, 0.928], // mid briefs hip
    [0.474, 0.055, 0.064, 0.046, 0.945], // briefs waistband
    [0.496, 0.054, 0.055, 0.040, 0.960], // bare lower abdomen/tummy
    [0.530, 0.053, 0.047, 0.035, 0.975], // slender waist tucked inside corset
    [0.568, 0.052, 0.049, 0.037, 0.988], // upper waist inside bodice
    [0.605, 0.051, 0.046, 0.035, 0.996], // closed top cap tucked inside bodice
  ]
  const sampleCore = y => {
    if (y <= CORE_KEYS[0][0]) return CORE_KEYS[0].slice(1)
    const last = CORE_KEYS.length - 1
    if (y >= CORE_KEYS[last][0]) return CORE_KEYS[last].slice(1)
    let i = 0
    while (i < last - 1 && y > CORE_KEYS[i + 1][0]) i++
    const p0 = CORE_KEYS[Math.max(0, i - 1)]
    const p1 = CORE_KEYS[i]
    const p2 = CORE_KEYS[i + 1]
    const p3 = CORE_KEYS[Math.min(last, i + 2)]
    const t = (y - p1[0]) / (p2[0] - p1[0])
    const t2 = t * t, t3 = t2 * t
    const out = [0, 0, 0, 0]
    for (let k = 0; k < 4; k++) {
      const a = p0[k + 1], b = p1[k + 1], c = p2[k + 1], d = p3[k + 1]
      out[k] = 0.5 * (
        (2 * b) +
        (-a + c) * t +
        (2 * a - 5 * b + 4 * c - d) * t2 +
        (-a + 3 * b - 3 * c + d) * t3
      )
    }
    return out
  }
  const CORE_SEG = 20, CORE_RINGS = 14
  const botPole = pushVert(CX, 0.392, 0.056, 0.5, 0.860, 2)
  const coreGrid = []
  for (let r = 0; r <= CORE_RINGS; r++) {
    const y = 0.396 + (0.605 - 0.396) * (r / CORE_RINGS)
    const [cz, rx, rz, v] = sampleCore(y)
    const ring = []
    for (let j = 0; j < CORE_SEG; j++) {
      const theta = (j / CORE_SEG) * Math.PI * 2
      const x = CX + Math.max(0.01, rx) * Math.cos(theta)
      const z = cz + Math.max(0.01, rz) * Math.sin(theta)
      ring.push(pushVert(x, y, z, 0.5 + 0.45 * Math.cos(theta), Math.max(0.86, Math.min(0.999, v)), 2))
    }
    coreGrid.push(ring)
  }
  const topPole = pushVert(CX, 0.605, 0.051, 0.5, 0.996, 2)
  // Bottom pole cap (normal -Y)
  for (let j = 0; j < CORE_SEG; j++) {
    const j1 = (j + 1) % CORE_SEG
    stockTris.push(botPole, coreGrid[0][j1], coreGrid[0][j])
  }
  for (let r = 0; r < coreGrid.length - 1; r++) {
    const lo = coreGrid[r], hi = coreGrid[r + 1]
    for (let j = 0; j < CORE_SEG; j++) {
      const j1 = (j + 1) % CORE_SEG
      stockTris.push(lo[j], hi[j], hi[j1], lo[j], hi[j1], lo[j1])
    }
  }
  // Top pole cap (normal +Y)
  const lastCore = coreGrid[coreGrid.length - 1]
  for (let j = 0; j < CORE_SEG; j++) {
    const j1 = (j + 1) % CORE_SEG
    stockTris.push(topPole, lastCore[j], lastCore[j1])
  }

  const totalCount = nextIdx
  const positions = new Float32Array(totalCount * 3)
  positions.set(origPos, 0)
  positions.set(newPos, origCount * 3)

  const normals = new Float32Array(totalCount * 3)
  normals.set(origNorm, 0)
  for (let t = 0; t < stockTris.length; t += 3) {
    accumulateFaceNormal(positions, normals, stockTris[t], stockTris[t + 1], stockTris[t + 2])
  }
  for (let i = origCount; i < totalCount; i++) {
    const k = 3 * i
    const len = Math.hypot(normals[k], normals[k + 1], normals[k + 2])
    if (len > 1e-8) {
      normals[k] /= len
      normals[k + 1] /= len
      normals[k + 2] /= len
    } else {
      normals[k] = 0; normals[k + 1] = 1; normals[k + 2] = 0
    }
  }

  const uv = new Float32Array(totalCount * 2)
  uv.set(origUv, 0)
  uv.set(newUv, origCount * 2)

  const legTags = new Int8Array(totalCount)
  legTags.set(newTags, origCount)

  const stockingIndices = Uint32Array.from(stockTris)
  const keptIndices = Uint32Array.from(kept)
  console.log(
    "whale legs rebuilt: removed", removed, "stub tris,", socketRemoved, "socket tris, pruned",
    nonManifoldDropped, "non-manifold tris, capped", cappedEdges, "collar edges, added",
    totalCount - origCount, "verts /", stockingIndices.length / 3, "leg atlas tris",
  )
  return { positions, normals, uv, indices: keptIndices, stockingIndices, legTags }
}
