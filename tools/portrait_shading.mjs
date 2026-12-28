// Object-space ambient visibility for the stationary, unit-height dragon.
// Sample a Fibonacci sphere with orthographic depth maps. Only the diffuse
// layer is tinted, leaving the painted fill and the source texture intact.
export function portraitShading(positions, normals, indices) {
  const count = positions.length / 3
  const size = 768, samples = 48, scale = size / 1.25
  const depth = new Float32Array(size * size)
  const x = new Float32Array(count), y = new Float32Array(count), z = new Float32Array(count)
  const hidden = new Float32Array(count), total = new Float32Array(count)
  for (let s = 0; s < samples; s++) {
    const angle = s * Math.PI * (3 - Math.sqrt(5))
    const h = (2 * s + 1) / samples - 1, r = Math.sqrt(1 - h * h)
    const u = Math.cos(angle), v = Math.sin(angle)
    depth.fill(-Infinity)
    for (let i = 0; i < count; i++) {
      const a = positions[3*i], b = positions[3*i+1] - .5, c = positions[3*i+2]
      const radial = a*u + c*v
      x[i] = size/2 + (a*v - c*u)*scale
      y[i] = size/2 + (b*r - radial*h)*scale
      z[i] = radial*r + b*h
    }
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t], b = indices[t+1], c = indices[t+2]
      const bx = x[b]-x[a], by = y[b]-y[a], cx = x[c]-x[a], cy = y[c]-y[a]
      const det = bx*cy - by*cx
      if (Math.abs(det) < 1e-6) continue
      const left = Math.ceil(Math.min(x[a],x[b],x[c])), right = Math.max(x[a],x[b],x[c])
      const top = Math.ceil(Math.min(y[a],y[b],y[c])), bottom = Math.max(y[a],y[b],y[c])
      for (let j = top; j <= bottom; j++) {
        for (let i = left; i <= right; i++) {
          const p = ((i-x[a])*cy - (j-y[a])*cx)/det
          const q = ((j-y[a])*bx - (i-x[a])*by)/det
          if (p < 0 || q < 0 || p+q > 1) continue
          const index = j*size + i
          depth[index] = Math.max(depth[index], z[a] + p*(z[b]-z[a]) + q*(z[c]-z[a]))
        }
      }
    }
    for (let i = 0; i < count; i++) {
      const weight = (normals[i*3]*u + normals[i*3+2]*v)*r + normals[i*3+1]*h
      if (weight <= 0) continue
      total[i] += weight
      // Slope bias prevents shallow angles from shadowing their own surface.
      const distance = depth[Math.round(y[i])*size + Math.round(x[i])] - z[i]
      if (distance*weight > .0018) hidden[i] += weight
    }
  }
  const rgba = new Uint8Array(count*4)
  function smooth(t) {
    const v = Math.max(0, Math.min(1, t))
    return v*v*(3 - 2*v)
  }
  for (let i = 0; i < count; i++) {
    // Keep the eyes readable under the fringe.
    const face = smooth((positions[3*i+1] - .76)/.06)
      * smooth((.1 - Math.abs(positions[3*i]))/.04)
      * smooth((positions[3*i+2] - .02)/.04)
    const occlusion = hidden[i] / (total[i] || 1)
    const value = Math.round(255 * (1 - (.92 - .82*face)*occlusion))
    rgba.fill(value, i*4, i*4+3)
    rgba[i*4+3] = 255
  }
  return rgba
}
