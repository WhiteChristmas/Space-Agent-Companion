// Layered root-to-tip secondary motion with hip-velocity skirt coupling (V19).
const TAU = Math.PI * 2

export function layeredSecondaryMotion(p, u, amp, sit, hipVelX = 0, chains) {
  const {
    tailBones = [],
    ahogeBones = [],
    ribbonBones = [],
    skirtFront = [],
    skirtBack = [],
    skirtLeft = [],
    skirtRight = [],
  } = chains
  const s1 = Math.sin(u * TAU), c1 = Math.cos(u * TAU), s2 = Math.sin(u * TAU * 2)

  // Progressive phase lag and amplitude taper along tail, ahoge, and ribbons.
  tailBones.forEach((b, k) => {
    const ph = u * TAU - k * 0.55
    const gain = 0.72 + k * 0.14
    p.addR(b, 2.4 * gain * Math.sin(ph) * amp, (7.8 * Math.sin(ph) * amp) / (1 + k * 0.1), 0)
  })
  ahogeBones.forEach((b, k) => {
    const ph = u * TAU - k * 0.62
    const gain = 0.85 + k * 0.2
    p.addR(b, 3.2 * gain * Math.sin(ph) * amp, 0, 2.4 * gain * Math.cos(ph) * amp)
  })
  ribbonBones.forEach((b, k) => {
    const side = k < 2 ? -1 : 1
    const seg = k % 2
    const ph = u * TAU - seg * 0.55
    p.addR(b, (2.4 + 0.9 * seg) * Math.sin(ph) * amp, 0, side * (2.8 + 1.0 * seg) * Math.cos(ph) * amp)
  })

  if (sit === 0) {
    // Couple hem lateral swing gently to hip lateral velocity from V15 weight shift.
    const trail = Math.max(-1, Math.min(1, hipVelX * 18))
    const taper = [0.55, 0.85, 1.15, 1.35]
    const applyChain = (list, fn) => list.forEach((b, i) => {
      const k = i % 4
      const ph = u * TAU - k * 0.55
      fn(b, taper[k], ph)
    })
    applyChain(skirtFront, (b, g, ph) => p.addR(b, -1.7 * g * Math.sin(ph) * amp, 0, -1.1 * g * trail * amp))
    applyChain(skirtBack,  (b, g, ph) => p.addR(b,  1.7 * g * Math.sin(ph) * amp, 0, -1.0 * g * trail * amp))
    applyChain(skirtLeft,  (b, g, ph) => p.addR(b, 0, 0, ( 1.4 * Math.cos(ph) - 1.3 * trail) * g * amp))
    applyChain(skirtRight, (b, g, ph) => p.addR(b, 0, 0, (-1.4 * Math.cos(ph) - 1.3 * trail) * g * amp))
    p.addR(chains.spine, 0.8 * s1 * amp, 0, 0)
    p.addR(chains.chest, 0.9 * s2 * 0.35 * amp, 0, 0)
  }
}
