// The V29 export shares the same paint between albedo and emission. Keep the
// fill from the GLB and shape only the responsive part in linear view space.
const surfaces = new Map([
  ["WhaleFace","skin"],["Material_skin_unified","skin"],
  ["Material_hair","hair"],["Material_head.001","hair"],
  ["Material_upper_body","cloth"],["Material_lower_body","cloth"],
  ["Material_accessories","cloth"]
])

export function applyWhaleLighting(material, version) {
  const surface = surfaces.get(material.name)
  if (version !== 1 || !surface || !material.isMeshStandardMaterial) return false
  const band = surface === "hair" ? `
    float glint = 1.0 - smoothstep(0.025,0.18,abs(normal.y - 0.31));
    outgoingLight += diffuseColor.rgb * (vec3(0.32,0.40,0.50) * glint * lightBand * facing
      + vec3(0.38,0.48,0.60) * rim);
    outgoingLight += min(totalSpecular, diffuseColor.rgb * 0.28) - totalSpecular;
  ` : surface === "skin" ? `
    outgoingLight += vec3(0.035,0.008,0.006) * (1.0 - lightBand);
  ` : `
    outgoingLight += vec3(0.032,0.028,0.056) * rim;
  `
  material.customProgramCacheKey = () => "whale-light-1-" + surface
  material.onBeforeCompile = shader => {
    const marker = "#include <opaque_fragment>"
    shader.fragmentShader = shader.fragmentShader.replace(marker,`
      {
        #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
          outgoingLight -= totalEmissiveRadiance * (1.0 - vColor.rgb);
        #endif
        float facing = clamp(normal.z,0.0,1.0);
        float rim = 1.0 - smoothstep(0.0,0.44,facing);
        float lightBand = smoothstep(0.04,0.34,dot(normal,normalize(vec3(3.,5.,5.))));
        vec3 ramp = mix(vec3(0.36,0.39,0.58),vec3(1.02,1.0,1.01),lightBand);
        outgoingLight += (diffuseColor.rgb * ramp - totalDiffuse) * 0.72;
        ${band}
      }
      ${marker}
    `)
  }
  return true
}
