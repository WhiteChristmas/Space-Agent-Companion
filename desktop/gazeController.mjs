// Three-stage Eyes -> Head -> Body gaze follow, reflex/double blink scheduler,
// and subtle micro-expression hints for DeepSeek-chan.vrm (V18).
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x)

const SUPPRESS_BLINK = new Set(["sleep", "wink", "slowBlink", "yawn", "laugh"])
const SUPPRESS_GAZE = new Set(["sleep", "bow", "peek", "shake", "shy", "yawn", "slowBlink"])
const NATURAL_CADENCE_SEC = [3.4, 4.7, 3.1, 5.2, 3.9]

function blinkCurve(ageSec) {
  // Fast close (48 ms), brief hold (36 ms), smooth open (110 ms).
  if (ageSec < 0) return 0
  if (ageSec < 0.048) return ageSec / 0.048
  if (ageSec < 0.084) return 1
  if (ageSec < 0.194) {
    const t = (ageSec - 0.084) / 0.110
    return 1 - t * t * (3 - 2 * t)
  }
  return 0
}

export class GazeExpressionController {
  constructor({anchorBody = false} = {}) {
    this.anchorBody = anchorBody
    this.reset()
  }

  reset() {
    this.eyeX = 0
    this.eyeY = 0
    this.headYaw = 0
    this.headPitch = 0
    this.bodyYaw = 0
    this.bodyPitch = 0
    this.lastTargetX = 0
    this.lastTargetY = 0
    this.timeSinceBlink = 0
    this.blinkAge = -1
    this.blinkIndex = 0
    this.nextBlink = NATURAL_CADENCE_SEC[0]
    this.pendingDouble = false
    this.contactSec = 0
    this.elapsed = 0
  }

  step(dtRaw, { x = 0, y = 0, pointing = false, clip = "idle", talking = false, attending = false } = {}) {
    const dt = Number.isFinite(dtRaw) ? clamp(dtRaw, 0, 0.12) : 0
    this.elapsed += dt
    const noGaze = SUPPRESS_GAZE.has(clip) && !(attending && clip === "slowBlink")
    const noBlink = SUPPRESS_BLINK.has(clip)

    // Smooth organic idle micro-fixation when viewer isn't actively pointing.
    let idleX = 0, idleY = 0
    if (!noGaze && !pointing && clip === "idle") {
      idleX = 0.14 * Math.sin(this.elapsed * 0.57) + 0.06 * Math.sin(this.elapsed * 1.43)
      idleY = -0.05 * Math.abs(Math.sin(this.elapsed * 0.57)) + 0.03 * Math.cos(this.elapsed * 0.89)
    }

    const tx = noGaze ? 0 : clamp((Number.isFinite(x) ? x : 0) + idleX, -1, 1)
    const ty = noGaze ? 0 : clamp((Number.isFinite(y) ? y : 0) + idleY, -1, 1)

    // Stage 1: Eyes lead (tau = 55 ms)
    const aEye = 1 - Math.exp(-dt / 0.055)
    this.eyeX += (tx - this.eyeX) * aEye
    this.eyeY += (ty - this.eyeY) * aEye

    // Stage 2: Head follows eyes (tau = 175 ms)
    const aHead = 1 - Math.exp(-dt / 0.175)
    const headYawGoal = noGaze ? 0 : clamp(this.eyeX * 0.16, -0.16, 0.16)
    const headPitchGoal = noGaze ? 0 : clamp(this.eyeY * 0.08, -0.08, 0.08)
    this.headYaw += (headYawGoal - this.headYaw) * aHead
    this.headPitch += (headPitchGoal - this.headPitch) * aHead

    // Let the torso settle as the palms land on the apron. Turning the
    // chest here sweeps both hands through the skirt. Keep eye/head targets.
    const aBody = 1 - Math.exp(-dt / 0.380)
    const holdTorso = this.anchorBody || noGaze || clip === "sitSeiza"
    const bodyYawGoal = holdTorso ? 0 : clamp(this.headYaw * 0.34, -0.055, 0.055)
    const bodyPitchGoal = holdTorso ? 0 : clamp(this.headPitch * 0.30, -0.025, 0.025)
    this.bodyYaw += (bodyYawGoal - this.bodyYaw) * aBody
    this.bodyPitch += (bodyPitchGoal - this.bodyPitch) * aBody

    // Reflex & double-blink scheduler
    let blink = 0
    if (noBlink) {
      this.blinkAge = -1
      this.pendingDouble = false
      this.timeSinceBlink += dt
    } else if (this.blinkAge >= 0) {
      this.blinkAge += dt
      blink = blinkCurve(this.blinkAge)
      if (this.blinkAge >= 0.194) {
        this.blinkAge = -1
        blink = 0
      }
    } else {
      this.timeSinceBlink += dt
      const shift = Math.hypot(tx - this.lastTargetX, ty - this.lastTargetY)
      const reflex = shift >= 0.42 && this.timeSinceBlink >= 0.65
      const doubleNow = this.pendingDouble && this.timeSinceBlink >= 0.24
      const scheduled = this.timeSinceBlink >= this.nextBlink
      if (scheduled || doubleNow || reflex) {
        this.blinkAge = 0
        this.timeSinceBlink = 0
        if (doubleNow) {
          this.pendingDouble = false
        } else {
          this.pendingDouble = (this.blinkIndex % 5 === 4)
          this.blinkIndex++
          this.nextBlink = NATURAL_CADENCE_SEC[this.blinkIndex % NATURAL_CADENCE_SEC.length]
        }
        blink = blinkCurve(0)
      }
    }

    // Micro-expression hints (additive only, zero lip motion from blinks).
    const eyeContact = !noGaze && Math.abs(this.eyeX) < 0.25 && Math.abs(this.eyeY) < 0.25
    this.contactSec = eyeContact ? Math.min(2.0, this.contactSec + dt) : Math.max(0, this.contactSec - dt * 2.5)
    const browLift = noGaze ? 0 : clamp((this.eyeY - 0.12) * 0.28, 0, 0.16)
    const browRelax = noBlink ? 0 : clamp(blink * 0.12, 0, 0.12)
    const microSmile = (noGaze || talking) ? 0 : clamp(this.contactSec * 0.04, 0, 0.08)

    this.lastTargetX = tx
    this.lastTargetY = ty

    return {
      eyeX: this.eyeX,
      eyeY: this.eyeY,
      headYaw: this.headYaw,
      headPitch: this.headPitch,
      headRoll: -0.03 * this.headYaw,
      bodyYaw: this.bodyYaw,
      bodyPitch: this.bodyPitch,
      blink,
      browLift,
      browRelax,
      microSmile,
    }
  }
}
