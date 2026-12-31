// Independent, phase-lagged finger articulation and thumb opposition
// for DeepSeek-chan.vrm study clips (V17).
// World axes (+X = left, +Y = up, +Z = forward):
// - curl around Z: -side * deg
// - proximal splay around Y: ±deg
// - thumb opposition uses forward X curl, Y palm opposition, and gentle Z flex.
const TAU = Math.PI * 2
const FINGERS = ["index", "middle", "ring", "little"]
const PARTS = ["proximal", "intermediate", "distal"]

function makeHand() {
  return {}
}

function addBone(hand, name, rx, ry, rz) {
  hand[name] = [rx, ry, rz]
}

function applyCascade(hand, side, curls, splays, phase, waveAmp, waveFreq = 1) {
  for (let i = 0; i < 4; i++) {
    const f = FINGERS[i]
    const lag = i * 0.08
    const s = Math.sin((phase - lag) * TAU * waveFreq)
    const c = curls[i]
    const amp = waveAmp[i] ?? waveAmp[0]
    addBone(hand, `${f}_proximal`, 0, side * splays[i], -side * (c[0] + amp * s))
    addBone(hand, `${f}_intermediate`, 0, 0, -side * (c[1] + amp * 0.85 * s))
    addBone(hand, `${f}_distal`, 0, 0, -side * (c[2] + amp * 0.65 * s))
  }
}

function applyThumb(hand, side, prox, inter, dist) {
  addBone(hand, "thumb_proximal", prox[0], -side * prox[1], -side * prox[2])
  addBone(hand, "thumb_intermediate", inter[0], -side * inter[1], -side * inter[2])
  addBone(hand, "thumb_distal", dist[0], -side * dist[1], -side * dist[2])
}

/**
 * Compute per-bone degree deltas [rx, ry, rz] for all 15 finger bones on one hand.
 * Returns null for sitSeiza so the calibrated --digits lap pose stays exact.
 */
export function fingerOffsets(name, side, u, armWeight = 0) {
  if (name === "sitSeiza") return null
  const env = Math.sin(Math.PI * u)
  const hand = makeHand()

  switch (name) {
    case "idle":
    case "listen": {
      const amp = name === "idle" ? 2.6 : 3.2
      applyCascade(
        hand, side,
        [[0, 0, 0], [1, 2, 1], [3, 4, 2], [5, 6, 3]],
        [2.6, 0.2, -1.6, -3.6],
        u, [amp * 0.7, amp, amp * 1.1, amp * 1.2], 1,
      )
      const breathe = 0.5 - 0.5 * Math.cos(TAU * u)
      applyThumb(hand, side, [8 + 2 * breathe, 14, 8 + 2 * breathe], [4, 0, 6], [0, 0, 4])
      return hand
    }
    case "talk":
    case "chat":
    case "explain": {
      const lead = name === "explain" ? -5 : -3
      const freq = name === "talk" ? 2 : 1
      applyCascade(
        hand, side,
        [[lead, -2, -1], [lead + 2, 1, 0], [6, 8, 4], [10, 11, 6]],
        [3.4, 0.6, -2.0, -4.2],
        u + (side < 0 ? 0.12 : 0),
        [4.5, 4.0, 3.2, 2.8], freq,
      )
      const p = Math.sin(TAU * u * freq)
      applyThumb(hand, side, [9 + 3 * p, 16, 7 - 2 * p], [4, 0, 5], [0, 0, 3])
      return hand
    }
    case "wave":
    case "hello":
    case "doubleWave": {
      const active = name === "doubleWave" || (name === "wave" && side < 0) || (name === "hello" && side > 0)
      if (active) {
        const wag = Math.sin(TAU * 3 * u) * env
        applyCascade(
          hand, side,
          [[-2 * env, -2 * env, -1 * env], [-2 * env, -2 * env, -1 * env], [-1 * env, -1 * env, 0], [0, -1 * env, 0]],
          [5.0 * env, 1.5 * env, -2.5 * env, -6.0 * env],
          u, [2.8 * env, 2.5 * env, 2.2 * env, 2.0 * env], 3,
        )
        applyThumb(hand, side, [2 * env, 10 * env, -4 * env + 2 * wag], [2 * env, 0, 2 * env], [0, 0, 1 * env])
      } else {
        applyCascade(
          hand, side,
          [[1, 2, 1], [2, 3, 2], [4, 5, 3], [6, 7, 4]],
          [2.4, 0.2, -1.6, -3.4],
          u, [1.5, 1.5, 1.5, 1.5], 1,
        )
        applyThumb(hand, side, [7, 12, 7], [3, 0, 5], [0, 0, 3])
      }
      return hand
    }
    case "wink":
    case "shy":
    case "bashfulTurn":
    case "pat":
    case "rub": {
      const liftPinky = (name === "wink" || name === "shy") ? -4 * env : 0
      applyCascade(
        hand, side,
        [[3 * env, 5 * env, 2 * env], [5 * env, 7 * env, 3 * env], [7 * env, 9 * env, 4 * env], [4 * env + liftPinky, 5 * env, 2 * env]],
        [2.8 * env, 0.4 * env, -1.5 * env, -3.8 * env],
        u, [2.2 * env, 2.4 * env, 2.6 * env, 2.2 * env], 1,
      )
      applyThumb(hand, side, [10 * env, 15 * env, 9 * env], [5 * env, 0, 6 * env], [0, 0, 4 * env])
      return hand
    }
    case "offerHands":
    case "hug": {
      applyCascade(
        hand, side,
        [[-4 * env, 2 * env, 1 * env], [-3 * env, 3 * env, 1 * env], [-1 * env, 5 * env, 2 * env], [1 * env, 6 * env, 3 * env]],
        [4.2 * env, 1.0 * env, -1.8 * env, -4.6 * env],
        u, [2.0 * env, 2.0 * env, 2.0 * env, 2.0 * env], 1,
      )
      applyThumb(hand, side, [5 * env, 16 * env, -3 * env], [2 * env, 0, 2 * env], [0, 0, 2 * env])
      return hand
    }
    case "cheer":
    case "proud":
    case "laugh": {
      applyCascade(
        hand, side,
        [[-3 * env, -2 * env, 0], [-2 * env, -1 * env, 0], [0, 1 * env, 0], [2 * env, 2 * env, 1 * env]],
        [5.2 * env, 1.6 * env, -2.4 * env, -5.8 * env],
        u, [3.0 * env, 3.0 * env, 2.6 * env, 2.4 * env], 2,
      )
      applyThumb(hand, side, [4 * env, 13 * env, -3 * env], [2 * env, 0, 2 * env], [0, 0, 2 * env])
      return hand
    }
    case "think":
    case "airHeart":
    case "tailGreeting": {
      const w = armWeight
      if (name === "tailGreeting" && side > 0) {
        applyCascade(
          hand, side,
          [[-1 * w, -1 * w, 0], [0, 0, 0], [2 * w, 2 * w, 1 * w], [4 * w, 4 * w, 2 * w]],
          [4.5 * w, 1.2 * w, -2.0 * w, -4.8 * w],
          u, [1.8 * w, 1.8 * w, 1.6 * w, 1.6 * w], 2,
        )
        applyThumb(hand, side, [6 * w, 13 * w, -2 * w], [2 * w, 0, 3 * w], [0, 0, 2 * w])
      } else {
        applyThumb(hand, side, [9 * w, 14 * w, 7 * w], [4 * w, 0, 5 * w], [0, 0, 3 * w])
        addBone(hand, "index_proximal", 0, side * 1.6 * w, 0)
        addBone(hand, "little_proximal", 0, -side * 2.2 * w, 0)
      }
      return hand
    }
    default: {
      applyCascade(
        hand, side,
        [[0, 0, 0], [1, 1, 0], [2, 2, 1], [3, 3, 2]],
        [2.2, 0.2, -1.2, -3.0],
        u, [1.4, 1.4, 1.4, 1.4], 1,
      )
      applyThumb(hand, side, [6, 11, 6], [3, 0, 4], [0, 0, 3])
      return hand
    }
  }
}
