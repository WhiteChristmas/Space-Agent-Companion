// Analytic contrapposto weight transfer and two-bone planted-foot leg IK
// for DeepSeek-chan.vrm study clips (+X = left, +Y = up, +Z = forward).
const DEG = Math.PI / 180
const TAU = Math.PI * 2
const WAVE_NORM = 1.0264 // Peak amplitude of sin(t) + 0.12 * sin(2t)

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const len = a => Math.hypot(a[0], a[1], a[2])
const norm = a => scale(a, 1 / (len(a) || 1))

export function qNorm([x, y, z, w]) {
  const l = Math.hypot(x, y, z, w) || 1
  return [x / l, y / l, z / l, w / l]
}
export function qConj([x, y, z, w]) { return [-x, -y, -z, w] }
export function qMul([ax, ay, az, aw], [bx, by, bz, bw]) {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}
export function rotVec(q, v) {
  return qMul(qMul(q, [v[0], v[1], v[2], 0]), qConj(q)).slice(0, 3)
}
// Intrinsic XYZ (Rx * Ry * Rz) matching tools/prepare_vrm_whale.mjs.
export function qFromEulerXYZ(rxDeg, ryDeg, rzDeg) {
  const hx = rxDeg * DEG * 0.5, hy = ryDeg * DEG * 0.5, hz = rzDeg * DEG * 0.5
  const cx = Math.cos(hx), sx = Math.sin(hx)
  const cy = Math.cos(hy), sy = Math.sin(hy)
  const cz = Math.cos(hz), sz = Math.sin(hz)
  return qNorm([
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ])
}

// Convert a 3x3 rotation matrix given as columns [c0, c1, c2] into a unit quaternion (w >= 0).
function matColsToQuat(c0, c1, c2) {
  const m00 = c0[0], m01 = c1[0], m02 = c2[0]
  const m10 = c0[1], m11 = c1[1], m12 = c2[1]
  const m20 = c0[2], m21 = c1[2], m22 = c2[2]
  const tr = m00 + m11 + m22
  let x, y, z, w
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2
    w = 0.25 * s
    x = (m21 - m12) / s
    y = (m02 - m20) / s
    z = (m10 - m01) / s
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2
    w = (m21 - m12) / s
    x = 0.25 * s
    y = (m01 + m10) / s
    z = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2
    w = (m02 - m20) / s
    x = (m01 + m10) / s
    y = 0.25 * s
    z = (m12 + m21) / s
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2
    w = (m10 - m01) / s
    x = (m02 + m20) / s
    y = (m12 + m21) / s
    z = 0.25 * s
  }
  const q = qNorm([x, y, z, w])
  return q[3] < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q
}

// Twist-free world-space delta quaternion rotating restVec -> posedVec while
// mapping the segment's rest medial-lateral axis onto the IK knee hinge axis.
function segmentDeltaQ(restVec, posedVec, hinge) {
  const rDir = norm(restVec)
  const h0 = norm(sub([1, 0, 0], scale(rDir, rDir[0])))
  const f0 = cross(rDir, h0)
  const b0 = [h0, scale(rDir, -1), f0]

  const pDir = norm(posedVec)
  const f1 = cross(pDir, hinge)
  const b1 = [hinge, scale(pDir, -1), f1]

  // R = B1 * B0^T; columns of R are sums b1[k] * b0[k][j]
  const col = j => [
    b1[0][0] * b0[0][j] + b1[1][0] * b0[1][j] + b1[2][0] * b0[2][j],
    b1[0][1] * b0[0][j] + b1[1][1] * b0[1][j] + b1[2][1] * b0[2][j],
    b1[0][2] * b0[0][j] + b1[1][2] * b0[1][j] + b1[2][2] * b0[2][j],
  ]
  return matColsToQuat(col(0), col(1), col(2))
}

const STANCE_PRESETS = {
  idle: {
    hipX: 0.0175,
    hipZ: 0.0025,
    hipDropBase: -0.0038,
    hipDropShift: -0.004,
    hips: [0.4, 1.4, 2.1],
    spine: [-0.25, -0.7, -1.4],
    chest: [-0.15, -0.8, -1.2],
    uArmRoll: 2.4,
  },
  listen: {
    hipX: 0.0135,
    hipZ: 0.002,
    hipDropBase: -0.0038,
    hipDropShift: -0.0035,
    hips: [0.3, 1.0, 1.6],
    spine: [-0.2, -0.5, -1.05],
    chest: [-0.1, -0.6, -0.95],
    uArmRoll: 1.8,
  },
  talk: {
    hipX: 0.0125,
    hipZ: 0.002,
    hipDropBase: -0.0038,
    hipDropShift: -0.0035,
    hips: [0.35, 1.1, 1.5],
    spine: [-0.2, -0.55, -1.0],
    chest: [-0.15, -0.65, -0.9],
    uArmRoll: 1.8,
  },
}

// Integer-harmonic periodic stance targets so loops are C1-continuous and
// u = 0 / u = 1 sit centred (w = 0) for pop-free clip crossfades.
export function stanceTargets(name, u, _duration = 0) {
  const preset = STANCE_PRESETS[name]
  if (!preset) return null
  const phase = TAU * u
  const w = (Math.sin(phase) + 0.12 * Math.sin(2 * phase)) / WAVE_NORM
  const w2 = w * w
  return {
    w,
    hipX: preset.hipX * w,
    hipZ: preset.hipZ * (1 - Math.cos(2 * phase)),
    hipDropBase: preset.hipDropBase + preset.hipDropShift * w2,
    hips: [preset.hips[0] * w2, preset.hips[1] * w, preset.hips[2] * w],
    spine: [preset.spine[0] * w2, preset.spine[1] * w, preset.spine[2] * w],
    chest: [preset.chest[0] * w2, preset.chest[1] * w, preset.chest[2] * w],
    uArmRoll: preset.uArmRoll * w,
  }
}

function solvePlantedLeg(side, hipOffset, thigh0, shin0, hipPos, rHips) {
  const hipWorld = add(hipPos, rotVec(rHips, hipOffset))
  const ankleTarget = add(add(hipOffset, thigh0), shin0)
  const target = sub(ankleTarget, hipWorld)
  const d = len(target)
  const L1 = len(thigh0)
  const L2 = len(shin0)
  const tDir = scale(target, 1 / (d || 1))

  // Subtle outward knee track (+X for left leg, -X for right leg), strictly forward (+Z).
  const pole = norm([0.06 * side, 0, 1])
  const bendDir = norm(sub(pole, scale(tDir, dot(pole, tDir))))
  const hinge = norm(cross(bendDir, tDir))

  const a = (L1 * L1 + d * d - L2 * L2) / (2 * (d || 1))
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a))
  const thighVec = add(scale(tDir, a), scale(bendDir, h))
  const shinVec = sub(target, thighVec)

  const qThigh = segmentDeltaQ(thigh0, thighVec, hinge)
  const qShin = segmentDeltaQ(shin0, shinVec, hinge)

  // Relative world deltas for bindRotation(node, relWorldDelta).
  const relUpper = qNorm(qMul(qConj(rHips), qThigh))
  const relLower = qNorm(qMul(qConj(qThigh), qShin))
  const relFoot = qNorm(qConj(qShin))

  const kneePos = add(hipWorld, thighVec)
  const anklePos = add(kneePos, shinVec)
  const cosBend = Math.max(-1, Math.min(1, dot(norm(thighVec), norm(shinVec))))
  const kneeAngleDeg = Math.acos(cosBend) / DEG

  return {
    relUpper,
    relLower,
    relFoot,
    hipWorld,
    kneePos,
    anklePos,
    ankleError: len(sub(anklePos, ankleTarget)),
    kneeAngleDeg,
  }
}

// Compute pelvis position + exact planted two-bone IK leg rotations with flat feet
// and >= 4.5 mm hyperextension slack on both legs.
export function solveStandingStance(rigLinks, targets) {
  const { hipL, thighL, shinL, hipR, thighR, shinR } = rigLinks
  const rHips = qFromEulerXYZ(...targets.hips)
  const dx = targets.hipX
  const dz = targets.hipZ
  const SLACK = 0.0045

  const safeDyFor = (hipOffset, thigh0, shin0) => {
    const ankle = add(add(hipOffset, thigh0), shin0)
    const hipRot = rotVec(rHips, hipOffset)
    const maxReach = Math.max(0.01, len(thigh0) + len(shin0) - SLACK)
    const rx = ankle[0] - (dx + hipRot[0])
    const rz = ankle[2] - (dz + hipRot[2])
    const horizSq = rx * rx + rz * rz
    const vertMax = Math.sqrt(Math.max(0, maxReach * maxReach - horizSq))
    return ankle[1] - hipRot[1] + vertMax
  }

  const dy = Math.min(
    targets.hipDropBase,
    safeDyFor(hipL, thighL, shinL),
    safeDyFor(hipR, thighR, shinR),
  )
  const hipPos = [dx, dy, dz]

  const L = solvePlantedLeg(1, hipL, thighL, shinL, hipPos, rHips)
  const R = solvePlantedLeg(-1, hipR, thighR, shinR, hipPos, rHips)

  return {
    hipPos,
    hips: targets.hips,
    spine: targets.spine,
    chest: targets.chest,
    uArmRoll: targets.uArmRoll,
    L,
    R,
  }
}
