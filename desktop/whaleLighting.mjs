// The V29 export shares the same paint between albedo and emission. Keep the
// fill from the GLB and shape only the responsive part in linear view space.
const surfaces = new Map([
  ["WhaleFace","skin"],["Material_skin_unified","skin"],
  ["Material_hair","hair"],["Material_head.001","hair"],
  ["Material_upper_body","cloth"],["Material_lower_body","cloth"],
  ["Material_accessories","cloth"]
])

const finishSurfaces = new Map([
  ["Material_hair","locks"],["Material_upper_body","weave"],
  ["Material_lower_body","weave"],["Material_accessories","weave"],
  ["WhalePearlTrim","jewel"],["Whale satin lining","lining"]
])

const finishBands = {
  locks: `
    // V30.5 packs the distance to each curl edge in the left half of the
    // atlas. Leave the original band on the crown and fine framing strands.
    float curl = 0.0, streak = 0.0;
    #ifdef USE_MAP
      curl = (1.0 - smoothstep(0.40,0.48,vMapUv.x)) * smoothstep(0.48,0.59,vMapUv.y);
      float span = fwidth(vMapUv.x);
      float center = 0.12 + 0.024 * sin(17.0 * vMapUv.y);
      streak = (1.0 - smoothstep(0.018,0.068 + span,abs(vMapUv.x - center)))
              * (1.0 - smoothstep(0.028,0.13,span));
    #endif
    float glint = 1.0 - smoothstep(0.025,0.18,abs(normal.y - 0.31));
    float sweep = mix(glint,0.25 * glint + streak * (0.65 + 0.85 * glint),curl);
    outgoingLight += diffuseColor.rgb * (vec3(0.32,0.40,0.50) * sweep * lightBand * facing
      + vec3(0.38,0.48,0.60) * rim * (1.0 - 0.45 * curl));
    outgoingLight += min(totalSpecular,diffuseColor.rgb * (0.28 - 0.15 * curl)) - totalSpecular;
    outgoingLight += diffuseColor.rgb * vec3(0.16,0.31,0.39) * streak * curl * (0.4 + 0.6 * facing);
  `,
  weave: `
    // Apron, blue cloth and embroidery share one atlas. A soft hue mask
    // lets the gold follow the folds without making white lace metallic.
    float gold = smoothstep(0.028,0.12,diffuseColor.r - diffuseColor.b);
    float lace = smoothstep(0.08,0.30,min(diffuseColor.r,diffuseColor.b)) * (1.0 - gold);
    vec3 edge = mix(vec3(0.026,0.032,0.065),vec3(0.008),lace);
    outgoingLight += edge * rim + vec3(0.008,0.009,0.022) * (1.0 - lace) * (1.0 - lightBand);
    outgoingLight -= diffuseColor.rgb * lace * 0.18 * (1.0 - lightBand);
    outgoingLight += diffuseColor.rgb * vec3(0.32,0.23,0.13) * gold * (0.35 + 0.65 * lightBand);
    outgoingLight += min(totalSpecular,vec3(0.004 + 0.018 * gold)) - totalSpecular;
  `,
  jewel: `
    float gem = smoothstep(0.03,0.17,diffuseColor.b - diffuseColor.r);
    float reflection = smoothstep(0.83,0.995,dot(normal,normalize(vec3(0.3,0.6,1.0))));
    outgoingLight += mix(vec3(0.12,0.068,0.024),vec3(0.05,0.18,0.21),gem)
                     * (reflection + 0.45 * rim);
    outgoingLight += min(totalSpecular,vec3(0.14)) - totalSpecular;
  `,
  lining: `
    outgoingLight += vec3(0.013,0.014,0.027) * rim;
    outgoingLight -= 0.65 * totalSpecular;
  `
}

export function applyWhaleLighting(material, version) {
  const finish = material.userData?.whaleFinish === 34 && finishSurfaces.get(material.name)
  const surface = finish || surfaces.get(material.name)
  if (version !== 1 || !surface || !material.isMeshStandardMaterial) return false
  const band = finish ? finishBands[finish] : surface === "hair" ? `
    float glint = 1.0 - smoothstep(0.025,0.18,abs(normal.y - 0.31));
    outgoingLight += diffuseColor.rgb * (vec3(0.32,0.40,0.50) * glint * lightBand * facing
      + vec3(0.38,0.48,0.60) * rim);
    outgoingLight += min(totalSpecular, diffuseColor.rgb * 0.28) - totalSpecular;
  ` : surface === "skin" ? `
    outgoingLight += vec3(0.035,0.008,0.006) * (1.0 - lightBand);
  ` : `
    outgoingLight += vec3(0.032,0.028,0.056) * rim;
  `
  material.customProgramCacheKey = () => (finish ? "whale-light-34-" : "whale-light-1-") + surface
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
