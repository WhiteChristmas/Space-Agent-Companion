// Authored eye-lead / neck-follow micro-expression curves for study clips (V18).
// Never sets EA_blink on talk so live blink/vowel overlays stay independent.
const TAU = Math.PI * 2
const pulse = (u, peak, width) => {
  const t = Math.abs(u - peak) / width
  return t >= 1 ? 0 : 0.5 * (1 + Math.cos(Math.PI * t))
}

export function expressionOffsets(name, u) {
  const s1 = Math.sin(u * TAU)
  const sLead = Math.sin((u + 0.05) * TAU)
  switch (name) {
    case "idle":
      return {
        bones: {
          neck: [0.6 * sLead, 1.0 * sLead, 0.4 * s1],
        },
        morphs: {
          EA_brow_relaxed: 0.12 * pulse(u, 0.50, 0.42),
          EA_happy_mouth: 0.06 * pulse(u, 0.52, 0.40),
        },
      }
    case "listen":
      return {
        bones: {
          neck: [1.4 * sLead, 1.2 * sLead, 0.8 * s1],
        },
        morphs: {
          EA_brow_surprised: 0.18 * pulse(u, 0.24, 0.22),
          EA_brow_happy: 0.16 * pulse(u, 0.62, 0.30),
          EA_relaxed_eye: 0.14 * pulse(u, 0.68, 0.28),
          EA_happy_mouth: 0.08 * pulse(u, 0.55, 0.38),
        },
      }
    case "talk":
      return {
        bones: {
          neck: [1.1 * sLead, 1.4 * sLead, 0.6 * s1],
        },
        morphs: {
          EA_brow_happy: 0.18 * pulse(u, 0.22, 0.20) + 0.12 * pulse(u, 0.72, 0.22),
          EA_happy_eye: 0.10 * pulse(u, 0.35, 0.26),
        },
      }
    case "curiousLean": {
      const e = Math.sin(Math.PI * u) ** 2
      return {
        bones: { neck: [-1.5 * e, -2.5 * e, 2.2 * e] },
        morphs: { EA_brow_surprised: 0.22 * e, EA_happy_mouth: 0.12 * e },
      }
    }
    case "bashfulTurn": {
      const e = Math.sin(Math.PI * u) ** 2
      return {
        bones: { neck: [1.6 * e, -2.4 * e, 1.8 * e] },
        morphs: { EA_brow_relaxed: 0.24 * e, EA_happy_eye: 0.22 * e },
      }
    }
    case "shiftWeight": {
      const e = Math.sin(Math.PI * u) ** 2
      return {
        bones: { neck: [0.8 * e, 1.8 * s1 * e, -1.2 * s1 * e] },
        morphs: { EA_brow_relaxed: 0.18 * e, EA_happy_mouth: 0.16 * e },
      }
    }
    default:
      return null
  }
}
