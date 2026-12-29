// Procedural curved 3D upper eyelid shells for the whale portrait, enabling
// true blinking (blinkLevel, blendLayer 2) without stretching the painted face.

export const EYELID_PIVOTS = {
  left: [-0.0508, 0.8718, 0.0808],
  right: [-0.0022, 0.8718, 0.0820],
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

export function addWhaleEyelids(origPos, origNorm, origUv, origTags) {
  const origCount = origPos.length / 3
  const newPos = []
  const newUv = []
  const newTags = []
  const tris = []
  let nextIdx = origCount

  const pushVert = (x, y, z, u, v, tag) => {
    newPos.push(x, y, z)
    newUv.push(u, v)
    newTags.push(tag)
    return nextIdx++
  }

  const COLS = 12
  const ROWS = 6
  const HALF_W = 0.0132
  const HEIGHT = 0.0175 // 0.8718 down to 0.8543 when scale.y = 1.0

  const specs = [
    { pivot: EYELID_PIVOTS.left, slope: 0.28, tag: 3 },
    { pivot: EYELID_PIVOTS.right, slope: -0.28, tag: 4 },
  ]

  for (const { pivot: [cx, yTop, cz], slope, tag } of specs) {
    const grid = []
    for (let r = 0; r <= ROWS; r++) {
      const ty = r / ROWS // 0 = top pivot, 1 = bottom eyelash rim
      const row = []
      for (let c = 0; c <= COLS; c++) {
        const u = c / COLS
        const tx = u * 2 - 1 // -1..+1
        const dx = tx * HALF_W
        // Gentle upward-curving anime lash arc at inner/outer eye corners.
        const rimDrop = HEIGHT - 0.0022 * tx * tx
        const y = yTop - ty * rimDrop
        const z = cz + slope * dx + 0.0014 * Math.cos(tx * Math.PI * 0.5) + 0.0006 * Math.sin(ty * Math.PI)
        row.push(pushVert(cx + dx, y, z, u, ty, tag))
      }
      grid.push(row)
    }
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const a = grid[r][c]
        const b = grid[r][c + 1]
        const d = grid[r + 1][c]
        const e = grid[r + 1][c + 1]
        // Outward (+Z) winding: (-Y) x (+X) = +Z
        tris.push(a, d, e, a, e, b)
      }
    }
  }

  const totalCount = nextIdx
  const positions = new Float32Array(totalCount * 3)
  positions.set(origPos, 0)
  positions.set(newPos, origCount * 3)

  const normals = new Float32Array(totalCount * 3)
  normals.set(origNorm, 0)
  for (let t = 0; t < tris.length; t += 3) {
    accumulateFaceNormal(positions, normals, tris[t], tris[t + 1], tris[t + 2])
  }
  for (let i = origCount; i < totalCount; i++) {
    const k = 3 * i
    const len = Math.hypot(normals[k], normals[k + 1], normals[k + 2])
    if (len > 1e-8) {
      normals[k] /= len
      normals[k + 1] /= len
      normals[k + 2] /= len
    } else {
      normals[k] = 0; normals[k + 1] = 0; normals[k + 2] = 1
    }
  }

  const uv = new Float32Array(totalCount * 2)
  uv.set(origUv, 0)
  uv.set(newUv, origCount * 2)

  const legTags = new Int8Array(totalCount)
  legTags.set(origTags, 0)
  legTags.set(newTags, origCount)

  const eyelidIndices = Uint32Array.from(tris)
  console.log("whale eyelids added:", totalCount - origCount, "verts /", eyelidIndices.length / 3, "tris")
  return { positions, normals, uv, eyelidIndices, legTags }
}
