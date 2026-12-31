import { rot } from "./portrait_rig.mjs"

// Bake two-link IK into the GLB. Coordinates are in chest space before the
// torso's own rotation, so paired palms stay aligned as the character moves.
const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0)
const scale = (a, k) => a.map((x) => x * k)
const add = (a, b) => a.map((v, i) => v + b[i])
const sub = (a, b) => add(a, scale(b, -1))
const norm = (a) => Math.hypot(...a)
const unit = (a) => scale(a, 1 / norm(a))
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a]
const inverse = ([x, y, z, w]) => [-x, -y, -z, w]
const mul = (a, b) => [
  ...add(cross(a, b), add(scale(a.slice(0, 3), b[3]), scale(b.slice(0, 3), a[3]))),
  a[3] * b[3] - dot(a.slice(0, 3), b),
]
const turn = (q, v) => mul(mul(q, [...v, 0]), inverse(q)).slice(0, 3)
const mix = (a, b, t) => unit(add(scale(a, 1 - t), scale(b, dot(a, b) < 0 ? -t : t)))
const project = (v, n) => unit(sub(v, scale(n, dot(v, n))))
function align(a, b) {
  const u = unit(a),
    v = unit(b)
  return unit([...cross(u, v), 1 + dot(u, v)])
}
const smooth = (x) => {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}

export function solveArm(s, target, pole, direction, normal) {
  const shoulder = [s < 0 ? -0.11 : 0.056, 0.715, 0.05]
  const upper = sub([-0.025 + s * 0.106, 0.605, 0.06], shoulder)
  const lower = [s * 0.064, -0.09, -0.001]
  return solveChain(upper, lower, sub(target, shoulder), pole, direction, normal, [s * .6,-.8,0], [0,0,1])
}

export function solveLapArm(s, upper, lower, study=false) {
  // Relative to the shoulder in the VRM bind frame. Keep the wrists apart,
  // elbows outside the apron and fingertips pointing down its slope.
  const y=study?(s>0?-.2565:-.2515):-.222
  const slope=study?-.435:-.34
  return solveChain(upper, lower, [-.005*s,y,.362], [s,-.1,-.15],
    [-.22*s,slope,1], [0,-1,slope], [s,0,0], [0,-1,0])
}

// Right wrist just in front of the collar, index tilted toward the chin.
export function solveThinkingArm(upper, lower, beat) {
  return solveChain(upper,lower,[.018,-.014+.006*beat,.335],[-1.16,-1,.1],
    [.45,1,-.86],[.8,0,-.6],[-1,0,0],[0,-1,0])
}

// Open palm toward the viewer, elbow low and outside the long side locks.
export function solveGreetingArm(upper, lower, beat) {
  return solveChain(upper, lower, [.26,-.035+.023*beat,.225], [.35,-1,0],
    [1,.36+.15*beat,.25], [-.2,1,.45], [1,0,0], [0,-1,0])
}

// Trace two mirrored half-hearts in front of the chest. Leave room at
// the centre for the flared cuffs when both wrists come together.
export function solveHeartArm(s, upper, lower, phase) {
  const a = Math.PI * phase
  const x = .091 * Math.sin(a)**3
  const y = .006 * (13*Math.cos(a) - 5*Math.cos(2*a) - 2*Math.cos(3*a) - Math.cos(4*a))
  return solveChain(upper, lower, [s*(x-.006), y-.064, .438], [s,-.55,.3],
    [-.23*s,.5,1], [-s,-.45,0], [s,0,0], [0,-1,0])
}

function solveChain(upper, lower, delta, pole, direction, normal, palmAxis, palmNormal) {
  const axis = unit(delta)
  const a = norm(upper),
    b = norm(lower),
    r = Math.min(a + b - 0.001, Math.max(0.055, norm(delta)))
  const along = (r * r + a * a - b * b) / (2 * r)
  const elbow = add(
    scale(axis, along),
    scale(project(pole, axis), Math.sqrt(Math.max(0, a * a - along * along))),
  )
  const fore = sub(scale(axis, r), elbow)
  const q1 = align(upper, elbow)
  const aim = unit(direction)
  const palm = align(palmAxis, aim)
  const q3 = mul(align(turn(palm, palmNormal), project(normal, aim)), palm)
  // Split twist between the forearm and the wrist without changing reach.
  const quiet = mul(align(turn(q1, lower), fore), q1)
  const twisted = mul(align(turn(q3, lower), fore), q3)
  const q2 = mix(quiet, twisted, 0.55)
  return [q1, mul(inverse(q1), q2), mul(inverse(q2), q3)]
}

export function gestureTracks(name, s, ids) {
  const wave = name === "wave" || name === "hello"
  if ((wave || name === "think") && s < 0) return null
  if (!wave && !["clap", "hug", "think", "shy", "proud", "work"].includes(name)) return null
  const rest = [rot(-5, 0, -1 * s), rot(5, -15 * s, -4 * s), rot(21, -21 * s, -7 * s)]
  function pose(u) {
    const beat = Math.sin(Math.PI * Math.max(0, Math.min(1, (u - 0.3) / 0.4)) * 3) ** 2
    const pulse = Math.sin((u - 0.3) * Math.PI * 10) * smooth((u - 0.25) / 0.1) * smooth((0.75 - u) / 0.1)
    const solve = (x, y, z, pole, aim, palm) => solveArm(s, [-0.025 + s * x, y, z], pole, aim, palm)
    if (wave) return solve(0.187, 0.739, 0.132, [0.46, -1, -0.1], [0.11 + 0.23 * pulse, 1, 0.02], [0, 0, 1])
    if (name === "work")
      return solve(-0.034, 0.653 + 0.039 * s, 0.181, [s, -0.65, 0.55], [-s, 0.26, -0.6], [0, 0, -1])
    if (name === "clap")
      return solve(0.064 - 0.038 * beat, 0.675, 0.208, [s, -1, 0], [-0.235 * s, 1, 0.48], [-s, 0, 0])
    if (name === "think") return solve(0.048, 0.756, 0.143, [0.6, -1, 0], [-0.14, 1, -0.49], [-1, 0, -0.3])
    if (name === "shy")
      return solve(0.052, 0.69, 0.2, [s * 0.78, -1, 0], [-s * 0.5, 0.86, 0], [-s * 0.52, -0.32, 0.83])
    if (name === "proud") return solve(0.097, 0.625, 0.18, [s, -0.6, 0], [-s * 0.2, 0.85, 0.4], [-s, 0, 0])
    return solve(0.138, 0.659, 0.237, [s, -0.7, 0], [-s * 0.44, 0.16, 1], [-s, 0, 0])
  }
  return ids.map((id, k) => [
    id,
    "rotation",
    (_, u) => {
      const delay = k * 0.022
      const span = name === "work" ? 0.37 : 0.27
      const p = smooth((u - delay) / span) * smooth((1 - u - (0.044 - delay)) / span)
      if (name === "work") {
        const via = solveArm(
          s,
          [-0.025 + s * 0.107, 0.593 + 0.024 * s, 0.208],
          [s, -1, 0],
          [-s * 0.65, 0.22, 1],
          [-s, 0, -0.3],
        )
        return mix(mix(rest[k], via[k], p), mix(via[k], pose(u)[k], p), p)
      }
      return mix(rest[k], pose(u)[k], p)
    },
  ])
}
