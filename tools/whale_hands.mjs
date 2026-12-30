import { rot } from "./portrait_rig.mjs"

// Coordinates are thousandths of standing height, in a mirrored wrist frame.
// d runs down the palm, u across the knuckles, v out of the palm.
const digits = [
  ["Thumb", 14, -11, 5, 28, -21, 8, 40, -24, 11, 4.9],
  ["Index", 31, -10, 0, 48, -12, 1, 62, -13, 3, 4.15],
  ["Middle", 32, -3, 0, 51, -3, 1, 66, -3, 4, 4.3],
  ["Ring", 31, 4.4, 0, 49, 6, 1, 62, 7, 5, 4],
  ["Pinky", 28, 11, 0, 43, 14, 2, 54, 16, 6, 3.5],
]
const clamp = (x) => Math.max(0, Math.min(1, x))
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const wrist = (s) => [-0.025 + s * 0.17, 0.515, 0.06]
function world(s, d, u, v) {
  const [x, y, z] = wrist(s)
  return [x + s * (0.6 * d - 0.8 * u) * 0.001, y + (-0.8 * d - 0.6 * u) * 0.001, z + v * 0.001]
}
function segment(d, u, v, a, b, c, x, y, z, r, t) {
  x -= a
  y -= b
  z -= c
  d -= a
  u -= b
  v -= c
  const f = clamp((d * x + u * y + v * z) / (x * x + y * y + z * z))
  return Math.hypot(d - f * x, u - f * y, v - f * z) - r - f * (t - r)
}
function union(a, b, k) {
  const h = Math.max(0, k - Math.abs(a - b))
  return Math.min(a, b) - (h * h) / (4 * k)
}
function field(d, u, v) {
  const palm = (Math.hypot((d - 20) / 18, u / 15.7, v / 7.7) - 1) * 8
  const base = segment(d, u, v, -9, -2, 0, 12, 0, 0, 13, 9.6)
  let fingers = Infinity
  for (const [, a, b, c, x, y, z, l, m, n, r] of digits) {
    const f = segment(d, u, v, a, b, c, x, y, z, r, r * 0.88)
    const tip = segment(d, u, v, x, y, z, l, m, n, r * 0.88, r * 0.72)
    fingers = Math.min(fingers, union(f, tip, 0.45))
  }
  return union(union(palm, base, 4), fingers, 3.5)
}

// Surface nets keep the webbing continuous. One vertex per sign-changing
// cell, then a quad around each crossing edge. Mirror after simplification.
function surface(opt, limit) {
  const nx = 100,
    ny = 60,
    nz = 40,
    step = [1, nx, nx * ny]
  const values = new Float32Array(nx * ny * nz),
    cells = new Int32Array(values.length).fill(-1)
  const vertices = [],
    faces = []
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const i = x + y * nx + z * nx * ny
        values[i] = field(x - 24.17, y - 33.13, z - 17.31)
      }
  const corners = Array.from({ length: 8 }, (_, i) => (i & 1) + ((i >> 1) & 1) * nx + (i >> 2) * nx * ny)
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const i = x + y * nx + z * nx * ny,
          inside = values[i] < 0
        if (!corners.some((c) => values[i + c] < 0 !== inside)) continue
        const sum = [0, 0, 0]
        let count = 0
        for (let c = 0; c < 8; c++)
          for (let k = 0; k < 3; k++) {
            if (c & (1 << k)) continue
            const a = values[i + corners[c]],
              b = values[i + corners[c] + step[k]]
            if (a < 0 === b < 0) continue
            for (let j = 0; j < 3; j++) sum[j] += j === k ? a / (a - b) : (c >> j) & 1
            count++
          }
        const id = (cells[i] = vertices.length / 3)
        vertices.push(x - 24.17 + sum[0] / count, y - 33.13 + sum[1] / count, z - 17.31 + sum[2] / count)
        for (let k = 0; k < 3; k++) {
          if (values[i + step[k]] < 0 === inside) continue
          const a = step[(k + 1) % 3],
            b = step[(k + 2) % 3]
          const l = cells[i - a],
            r = cells[i - b],
            m = cells[i - a - b]
          if (Math.min(l, r, m) < 0) throw Error("Unclosed hand grid")
          if (inside) faces.push(id, l, m, id, m, r)
          else faces.push(id, r, m, id, m, l)
        }
      }
  const pos = Float32Array.from(vertices)
  const [idx] = opt.simplify(Uint32Array.from(faces), pos, 3, limit * 3, 0.05, ["RegularizeLight"])
  return { pos, idx }
}

export function rebuildHands(mesh, opt, desktop) {
  const { positions, indices } = mesh
  const remove = new Set(),
    kept = [],
    boundary = []
  // Only cut the disconnected sleeve ends. The apron shares their Y range.
  const parents = Int32Array.from({ length: positions.length / 3 }, (_, i) => i)
  function find(i) {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]]
      i = parents[i]
    }
    return i
  }
  const weld = new Map()
  for (let i = 0; i < parents.length; i++) {
    if (positions[3 * i + 1] > 0.557) continue
    const key = positions.subarray(3 * i, 3 * i + 3).join()
    if (weld.has(key)) parents[i] = weld.get(key)
    else weld.set(key, i)
  }
  for (let k = 0; k < indices.length; k += 3) {
    const a = indices[k],
      b = indices[k + 1],
      c = indices[k + 2]
    if (Math.max(positions[a * 3 + 1], positions[b * 3 + 1], positions[c * 3 + 1]) > 0.557) continue
    parents[find(a)] = find(b)
    parents[find(b)] = find(c)
  }
  for (let i = 0; i < parents.length; i++) {
    const x = Math.abs(positions[3 * i] + 0.025),
      y = positions[3 * i + 1],
      z = positions[3 * i + 2]
    if (x > 0.188 && y > 0.455 && y < 0.49 && z > 0.028) remove.add(find(i))
  }
  const cut = (i) =>
    remove.has(find(i)) &&
    0.6 * (Math.abs(positions[3 * i] + 0.025) - 0.17) - 0.8 * (positions[3 * i + 1] - 0.515) > -0.006
  for (let k = 0; k < indices.length; k += 3) {
    const a = indices[k],
      b = indices[k + 1],
      c = indices[k + 2]
    if (!cut(a) && !cut(b) && !cut(c)) {
      kept.push(a, b, c)
      continue
    }
    for (const [i, j] of [
      [a, b],
      [b, c],
      [c, a],
    ])
      if (!cut(i) && !cut(j)) boundary.push([i, j])
  }
  if (remove.size !== 2 || !boundary.length) throw Error("Expected two isolated hands at the cuffs")
  const points = [],
    normals = [],
    uv = [],
    tags = [],
    handIndices = []
  const append = (p, n, t, tag) => {
    const id = (positions.length + points.length) / 3
    points.push(...p)
    normals.push(...n)
    uv.push(...t)
    tags.push(tag)
    return id
  }
  const { pos, idx } = surface(opt, desktop ? 5900 : 2200)
  for (const s of [-1, 1]) {
    const cap = append(world(s, -6, -2, 0), [s * 0.6, -0.8, 0], [0, 0], s * 5)
    for (const [i, j] of boundary) if (s * (positions[3 * i] + 0.025) > 0) handIndices.push(i, j, cap)
    const map = new Map()
    for (const i of idx) {
      if (map.has(i)) continue
      const [d, u, v] = pos.subarray(3 * i, 3 * i + 3)
      const a = field(d + 0.4, u, v) - field(d - 0.4, u, v)
      const b = field(d, u + 0.4, v) - field(d, u - 0.4, v)
      const c = field(d, u, v + 0.4) - field(d, u, v - 0.4)
      const len = Math.hypot(a, b, c)
      const n = [(s * (0.6 * a - 0.8 * b)) / len, (-0.8 * a - 0.6 * b) / len, c / len]
      const tone = 0.16 + 0.38 * smooth(d / 65) + 0.38 * (1 - Math.abs(n[2]))
      // Reserve the warm end of the skin palette for the dorsal nail beds.
      let nail = 0
      for (const [, , , , , , , l, m, z, r] of digits) {
        const radius = Math.hypot((d - l + 2) / 3.65, (u - m) / (r * 0.67))
        if (v < z) nail = Math.max(nail, smooth(1.6 - radius) * smooth(-n[2] * 1.6))
      }
      map.set(i, append(world(s, d, u, v), n, [0.5 + 0.46 * nail, tone], s * 5))
    }
    for (let k = 0; k < idx.length; k += 3) {
      handIndices.push(map.get(idx[k]), map.get(idx[k + (s < 0 ? 1 : 2)]), map.get(idx[k + (s < 0 ? 2 : 1)]))
    }
  }
  function extend(a, b) {
    const out = new a.constructor(a.length + b.length)
    out.set(a)
    out.set(b, a.length)
    return out
  }
  console.log(
    "Hand replacement",
    indices.length / 3 - kept.length / 3,
    "removed,",
    handIndices.length / 3,
    "new triangles",
  )
  return {
    ...mesh,
    positions: extend(positions, points),
    normals: extend(mesh.normals, normals),
    uv: extend(mesh.uv, uv),
    legTags: extend(mesh.legTags, tags),
    indices: Uint32Array.from(kept),
    handIndices: Uint32Array.from(handIndices),
  }
}
export function handRig(bone, parents) {
  const hands = parents.map((parent, i) => {
    const s = i ? 1 : -1
    return digits.map(([name, a, b, c, x, y, z, l, m, n]) => {
      const label = (i ? "Right" : "Left") + name
      const base = bone(label, parent, ...world(s, a, b, c))
      const mid = bone(label + "Tip", base, ...world(s, x, y, z))
      const distal =
        name === "Thumb" ? 0 : bone(label + "Distal", mid, ...world(s, (x + l) / 2, (y + m) / 2, (z + n) / 2))
      return [base, mid, distal]
    })
  })
  function skin(i, s, xyz, joints, weights) {
    const x = s * (xyz[3 * i] + 0.025) * 1000 - 170,
      y = xyz[3 * i + 1] * 1000 - 515,
      v = xyz[3 * i + 2] * 1000 - 60
    const d = 0.6 * x - 0.8 * y,
      u = -0.8 * x - 0.6 * y,
      side = Number(s > 0)
    let nearest = Infinity,
      best = 0
    for (const [k, [, a, b, c, x, y, z, l, m, n]] of digits.entries()) {
      const dist = Math.min(segment(d, u, v, a, b, c, x, y, z, 0, 0), segment(d, u, v, x, y, z, l, m, n, 0, 0))
      if (dist < nearest) {
        best = k
        nearest = dist
      }
    }
    const a = digits[best][1]
    const amount = smooth((d - a + 1) / 12) * (best === 0 ? smooth((-u - 9) / 9) : 1)
    const tip = smooth((d - digits[best][4] + 6) / 12)
    const distal = best === 0 ? 0 : smooth((d - (digits[best][4] + digits[best][7]) * 0.5 + 3) / 6)
    joints.set([parents[side], ...hands[side][best]], 4 * i)
    weights.set([1 - amount, amount * (1 - tip), amount * tip * (1 - distal), amount * tip * distal], 4 * i)
  }
  function tracks(name) {
    const seat = name === "sitSeiza",
      open = ["wave", "hello", "cheer", "stretch", "salute"].includes(name)
    return hands.flatMap((hand, i) =>
      hand.flatMap(([base, tip, distal], k) => {
        const s = i ? 1 : -1
        const hold = (u) => smooth(Math.min(u, 1 - u) / 0.32)
        const curl = (t, u) => {
          const phase = seat
            ? smooth(Math.min(u, 1 - u) / 0.23)
            : ["shy", "proud", "clap"].includes(name)
              ? hold(u)
              : Math.sin(t / 2) ** 2
          const relax = [6, 8, 12, 16, 20][k]
          const target =
            name === "proud"
              ? [26, 54, 57, 59, 61][k]
              : name === "shy"
                ? [7, 13, 24, 30, 35][k]
                : name === "clap"
                  ? 3
                  : open && (i || name === "cheer" || name === "stretch")
                    ? 2
                    : seat
                      ? relax * 0.64
                      : relax + 3
          return relax + (target - relax) * phase
        }
        // Flex towards the palm around the local transverse axis, not in the
        // screen plane. The distal joint follows the knuckle with less travel.
        return [
          [
            base,
            "rotation",
            (t, u) => {
              const a = curl(t, u)
              return rot(
                -0.8 * a,
                -s * 0.6 * a,
                (name === "shy" && k === 0
                  ? 34 * s * hold(u)
                  : name === "proud" && k === 0
                    ? 11 * s * hold(u)
                    : 0) -
                  s * [-4, 1.1, 0, -0.9, -1][k] * (-1.3 + (open && i ? 2.3 : 0.35) * Math.sin(t / 2) ** 2),
              )
            },
          ],
          [
            tip,
            "rotation",
            (t, u) => {
              const a = (name === "proud" ? 1.14 : 0.8) * curl(t, u)
              return rot(-0.8 * a, -s * 0.6 * a, name === "shy" && k === 1 ? 42 * s * hold(u) : 0)
            },
          ],
          ...(distal
            ? [
                [
                  distal,
                  "rotation",
                  (t, u) => {
                    const a = 0.54 * curl(t, u)
                    return rot(-0.8 * a, -s * 0.6 * a, name === "shy" && k === 1 ? 24 * s * hold(u) : 0)
                  },
                ],
              ]
            : []),
        ]
      }),
    )
  }
  return { skin, tracks }
}
