// Bake the colour across the width of the long locks. The upper atlas keeps
// the original fringe coordinate system and painted crown highlights.
import {strandColor} from "./whale_ink.mjs"
import {rgbPng} from "./prepare_vrm_whale.mjs"

function smooth(a,b,x) {
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}

export function lockColor(u,v) {
  const h=1760-800*v
  const base=strandColor(320*(u-.5),h)
  if(h>=1440 || u>.48)return base
  const weight=smooth(1440,1370,h)*(1-smooth(.42,.48,u))
  // 0.02 UV units per millimetre from the edge. The first narrow band
  // supplies an ink line, the next a reflected strip inside the silhouette.
  const d=(u-.02)*50
  const tip=smooth(1390,1050,h)
  const rim=1-smooth(.38,1.06,d)
  const shade=1-smooth(1,4.4,d)
  const sheen=smooth(3.1,4.0,d)*(1-smooth(4.8,6.3,d))
  const pigment=[79+53*tip,95+80*tip,156+66*tip]
  const trace=.028*Math.sin(2.6*d+.009*h)+.016*Math.sin(6.2*d-.014*h)
  return pigment.map((c,k)=>{
    const ink=[43+13*tip,50+24*tip,101+20*tip][k]
    const paint=c*(1-.19*shade+.13*sheen+trace)
    // A reflection can exceed sRGB at the brightest tip. Saturate before
    // writing bytes to prevent a bright blue stroke wrapping to black.
    return Math.min(255, Math.round(base[k]*(1-weight)+(ink*rim+paint*(1-rim))*weight))
  })
}

export function lockAtlas() {
  const size=768, stride=1+3*size, raw=Buffer.alloc(stride*size)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    raw.set(lockColor((x+.5)/size,(y+.5)/size),stride*y+1+3*x)
  }
  return rgbPng(size,size,raw)
}
