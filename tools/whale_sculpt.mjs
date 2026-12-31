import {createPaint} from "./whale_face_paint.mjs"
import {jawLine} from "./whale_ink.mjs"
import {installTrim} from "./whale_trim.mjs"
import {installArmSkinning} from "./whale_arm_skin.mjs"

// Bind-space sculpt for the local Nike VRM. Coordinates are metres, +Z forward.
const fade=(a,b,x)=>{
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}
const bell=(x,width)=>Math.exp(-((x/width)**2))

// The art has a darker upper iris and a pale lower crescent, with only
// a fine rim at the bottom. Two painted glints travel with the iris.
export function irisPalette(x,y){
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)
  const r=Math.hypot(x,y),lower=fade(-.47,.62,y)
  let rgb=mix([51,40,76],[128,184,235],lower)
  const arc=bell(r-.68,.165)*fade(.02,.62,y)
  rgb=mix(rgb,[218,244,255],.90*arc)
  rgb=mix(rgb,[48,44,96],fade(.79,1,r)*(1-.64*lower))
  const pupil=Math.hypot(x/.207,(y+.09)/.34)
  rgb=mix([35,25,61],rgb,fade(.81,1.1,pupil))
  const reflection=bell(x-.38*y,.18)*bell(y-.47,.32)
  rgb=mix(rgb,[246,255,255],.65*reflection)
  rgb=mix(rgb,[168,172,252],.25*bell(y+.39+x*x*.29,.065))
  rgb=mix(rgb,[253,254,255],1-fade(.099,.124,Math.hypot(x+.38,y+.23)))
  rgb=mix(rgb,[251,253,255],1-fade(.024,.048,Math.hypot(x-.32,y-.44)))
  return rgb.map(Math.round)
}

export function face([x,y,z]){
  const u=Math.abs(x), side=Math.sign(x)
  const mask=fade(.237,.298,z)*fade(.099,.076,u)
  // The silhouette changes slope below the cheekbones. Keep the mouth
  // centre and bridge fixed while moving the sides of the lower face.
  const cheek=bell(y-1.464,.028)*bell(u-.052,.034)
  const jaw=fade(1.458,1.436,y)*fade(1.418,1.432,y)*bell(u-.034,.027)
  const chin=fade(1.449,1.417,y)*bell(x,.017)
  // Taper below the cheek, leaving the lip seam and eye sockets fixed.
  const taper=fade(1.481,1.418,y)*fade(.007,.029,u)
  const orbit=fade(.003,.019,u)*fade(.094,.074,u)*bell(y-1.502,.032)
  const brow=bell(y-1.544,.014)*fade(.005,.024,u)
  const lips=fade(.046,.019,u)*bell(y-1.454,.027)
  const nose=bell(x,.012)*bell(y-1.48,.017)
  // Bring the lash ends inward without scaling the eye spacing.
  const wing=fade(.055,.080,u)
  return [
    x+mask*(side*((.008*cheek+.003*jaw)*fade(.012,.039,u)-.007*wing*orbit)-.16*x*taper
      +(.047+.13*bell(y-1.448,.005))*x*lips),
    y+mask*(-.00115*chin+.003*fade(1.45,1.418,y)-.002*cheek+.0003*jaw+(.004+.002*wing-.070*(y-1.501))*orbit
      +.003*brow+lips*(-.001+.48*(y-1.454)-.0007*fade(.004,.016,u))),
    z+mask*(.003*cheek-.008*nose-.002*chin),
  ]
}

export function fringe([x,y,z],lock=""){
  const u=Math.abs(x), front=fade(.30,.35,z)
  const tip=front*fade(1.604,1.5,y)*fade(.052,.022,u)
  const temple=fade(.023,.048,u)*fade(.133,.06,u)*fade(1.535,1.469,y)*fade(.24,.31,z)
  // Keep the base of every flyaway inside the main fringe. The narrow
  // overlays only diverge over their last 15 mm, away from the UV splits.
  const thread=fade(1.519,1.503,y)
  const trace=lock==="sweep" ? -.007 : lock==="tuft" ? .003 : 0
  // Shorten the low temple point on the viewer's left and the smaller
  // centre lock above the other eye. Keep the cheek curls below the lid.
  const lift=fade(1.484,1.507,y)*fade(1.559,1.52,y)*fade(.272,.319,z)
    *(.008*bell(x+.055,.018)+.005*bell(x-.023,.012))
  // Tuck the projecting middle lock closer to the brow. Its base and
  // the curls beside the cheeks stay put during an oblique upward glance.
  const tuck=fade(.332,.387,z)*fade(1.577,1.524,y)*fade(.048,.021,u)
  const cheek=bell(y-1.456,.026)*fade(-.016,-.046,x)*fade(.282,.33,z)
  return [x+tip*(.001-.24*x)+thread*trace+Math.sign(x)*.011*temple+.005*tuck+.006*cheek,
    y+tip*(.014+.002*fade(0,-.009,x)+.004*Math.sin(135*x))+thread*trace*.45-.002*temple+lift+.002*tuck-.003*cheek,
    z-.007*tip-.013*temple-.012*tuck]
}

export function curl([x,y,z]){
  // Keep the roots behind the ears. Lift the curled ends clear of the bodice.
  const t=fade(1.492,1.292,y)*fade(.18,.113,Math.abs(x))
  const frame=fade(1.535,1.485,y)*fade(1.36,1.439,y)*fade(.26,.315,z)*fade(.121,.064,Math.abs(x))
  const height=y+t*(.065+.12*(1.32-y))-.003*frame
  // The nearest locks sweep across the jaw when seen in three-quarter
  // view. Route the bend underneath the chin before it curls away.
  const bend=fade(1.48,1.421,height)*fade(1.316,1.416,height)
    *fade(.15,.058,Math.abs(x))*fade(.26,.34,z)
  return [x+Math.sign(x)*(.012*t+.013*frame+.012*bend),
    height-.023*bend,z-.036*t-.017*frame-.014*bend]
}

// Sweep the back layers toward the viewer's left. Let the ends fall
// behind the sleeves and leave the parting above the ears undisturbed.
export function back([x,y,z]){
  const t=fade(1.335,1.06,y)*fade(.29,.16,z)
  return [x+t*(.29*x-.092),y-t*(.052-.07*x),z-.068*t]
}

// The flukes lie diagonally across XZ. Spread the tips along that axis
// and level the inner tip without changing the tail's attachment.
export function fluke([x,y,z]){
  const across=(x-.51+z+.37)*.707
  const fan=fade(.62,.88,y)*fade(.22,.43,x)*fade(-.10,-.21,z)
  return [x+fan*(.17*across+.006),y+fan*(.057+.37*across),z+fan*.12*across]
}

export function hand([x,y,z]){
  const u=Math.abs(x),t=fade(.666,.75,u)
  const thumb=fade(.258,.279,z)*fade(.605,.68,u)
  return [x-Math.sign(x)*.004*thumb,
    y+t*(.004*bell(z-.26,.012)-.006*bell(z-.22,.013))-.005*thumb,
    z+.23*t*(z-.233)+.005*thumb]
}

// Transform the original custom normals by the inverse transpose of the
// local deformation. Keep split normals on the lashes and stylised cheeks.
function normalAt(fn,p,q,n){
  const d=p.map((x,i)=>{
    const r=p.slice()
    r[i]+=.00001
    return fn(r).map((v,k)=>(v-q[k])*1e5)
  })
  const result=[0,1,2].map(i=>{
    const a=(i+1)%3,b=(i+2)%3
    return n.reduce((sum,w,k)=>{
      const u=d[(k+1)%3],v=d[(k+2)%3]
      return sum+w*(u[a]*v[b]-u[b]*v[a])
    },0)
  })
  const length=Math.hypot(...result)
  if(length<1e-8)return n
  return result.map(v=>v/length)
}

// Split by connected triangles instead of vertex numbers. Bounds refer to
// the supplied Nike bind mesh before the portrait changes are applied.
function islandLabels(pos,indices){
  const parent=Array.from({length:pos.length/3},(_,i)=>i)
  const root=i=>{
    while(i!==parent[i]){
      parent[i]=parent[parent[i]]
      i=parent[i]
    }
    return i
  }
  for(let i=0;i<indices.length;i+=3){
    const r=root(indices[i])
    parent[root(indices[i+1])]=r
    parent[root(indices[i+2])]=r
  }
  const labels=[]
  for(const group of Map.groupBy(parent.keys(),root).values()){
    if(group.length<3)continue
    const extent=k=>group.map(i=>pos[3*i+k]*1000)
    const x=extent(0).map(Math.abs),y=extent(1),z=extent(2)
    const bottom=Math.min(...y),top=Math.max(...y),front=Math.max(...z)
    let label=""
    if(bottom<1425&&top>1580&&front>360)label="skin"
    if(bottom>1479&&bottom<1484&&front>320&&top>1515&&top<1519)label="white"
    if(bottom>1468&&top<1476&&front>358&&Math.max(...x)<8)label="glint"
    if(bottom>1490&&top<1527&&front<344&&front>312&&Math.min(...x)>17)label="liner"
    if(bottom>1513&&top<1527&&front>318&&Math.min(...x)>17)label="crease"
    if(bottom>1538&&top<1552&&front>330&&Math.max(...x)<70)label="brow"
    if(bottom>1486&&top<1515&&front>318&&group.length<34)label="spark"
    if(Math.min(...x)>100&&Math.max(...x)<155&&bottom>1524&&top<1563&&front<295)label="ribbon"
    if(Math.min(...x)>50&&Math.max(...x)>185&&bottom>1460&&top<1560&&front<284)label="ear"

    if(bottom>1500&&top<1527&&front>379)label="sweep"
    if(bottom>1500&&top<1537&&front>384&&Math.min(...x)>8)label="tuft"
    if(label)for(const i of group)labels[i]=label
  }
  return labels
}

function detail(p,part){
  const [x,y,z]=p
  if(part==="crease")return face([x,1.522+(y-1.524)*.7,z+.002])
  if(part==="brow")return face([x,1.541+(y-1.546)*.63,z+.001])
  if(part==="liner"){
    const wing=fade(.056,.079,Math.abs(x))
    return face([x-.004*wing*Math.sign(x),y+.0008*wing,z])
  }
  if(part==="ear")return [x,y-(x>0 ? .037 : .019)*fade(.15,.21,Math.abs(x)),z]
  return face(p)
}

function teeth(p){
  const [x,y,z]=face(p)
  return [x*1.83,y+.0006,z]
}

// The eye discs keep tracking during a blink. Bring the outer lid over
// the curved surface and close the seam even when seen from below.
export function closeLid(part,name,restY,[x,y,z]){
  if(name!=="EA_blink"&&name!==(x>0?"EA_blink_L":"EA_blink_R"))return [x,y,z]
  const u=Math.abs(x)
  if(part==="skin"){
    const front=fade(.280,.300,z)
    const travel=Math.max(-1,Math.min(1,(y-restY)*120))
    const overlap=.0011*bell(u-.062,.010)*bell(y-1.500,.004)
    const curve=.0025*bell(u-.056,.013)*bell(y-1.4995,.005)
    return [x,y+travel*front*overlap,z+front*curve]
  }
  if(part==="white")return [x-Math.sign(x)*.0025*bell(u-.066,.012),y,z]
  if(part==="liner"){
    const arc=y+.0014*bell(u-.042,.015)-.0016
    return [x,arc+.68*Math.max(0,1.502-arc)*fade(.05,.06,u),.343-.018*(u/.067)**2.65]
  }
  return [x,y,z]
}

// Lower the high lace collar and bring it forward along the neckline.
// Apply the same displacement to the bow and its separate pearl.
export function neckline([x,y,z]){
  const center=fade(.103,.045,Math.abs(x))
  const drop=center*(.016*fade(1.288,1.364,y)+.009*fade(1.405,1.431,y))
  return [x,y-drop,z+.48*drop*fade(.195,.28,z)]
}

// Keep the bodice, exposed shoulders, sash and top of the apron continuous.
// Fade out before the lap and elbows so seated contacts keep their anchors.
export function silhouette([x,y,z]){
  const u=Math.abs(x)
  const waist=bell(y-1.102,.099)*fade(.32,.15,u)*fade(.935,1.04,y)
  const shoulder=bell(y-1.272,.114)*fade(.27,.16,u)*fade(.065,.15,u)
  const sleeve=fade(.16,.211,u)*fade(.35,.29,u)*fade(1.10,1.18,y)
  return [x*(1-.145*waist-.06*shoulder),y+.019*waist-.21*sleeve*(y-1.30),z-.15*sleeve*(z-.235)]
}

const bodice=p=>silhouette(neckline(p))

// Transfer bleeding lower_leg skin weight on rigid shoe soles (y <= 0.055 m)
// to the corresponding foot bone, with a smooth C1 ramp up to y = 0.105 m so
// the ankle bend remains supple.
export function cleanShoeSoleWeights(pos, joints, weights, legPairs) {
  const count = pos.length / 3
  let touched = 0
  for (let i = 0; i < count; i++) {
    const y = pos[3 * i + 1]
    if (y >= 0.105) continue
    const keep = fade(0.055, 0.105, y)
    const base = 4 * i
    let changed = false
    for (const [legJ, footJ] of legPairs) {
      if (legJ < 0 || footJ < 0) continue
      let sLeg = -1
      for (let s = 0; s < 4; s++) {
        if (joints[base + s] === legJ && weights[base + s] > 0) { sLeg = s; break }
      }
      if (sLeg < 0) continue
      const transfer = weights[base + sLeg] * (1 - keep)
      if (transfer <= 0) continue
      weights[base + sLeg] -= transfer
      if (weights[base + sLeg] < 1e-6) weights[base + sLeg] = 0
      let sFoot = -1
      for (let s = 0; s < 4; s++) {
        if (joints[base + s] === footJ) { sFoot = s; break }
      }
      if (sFoot < 0) {
        for (let s = 0; s < 4; s++) {
          if (weights[base + s] === 0) { sFoot = s; break }
        }
      }
      if (sFoot < 0) {
        let minW = Infinity
        for (let s = 0; s < 4; s++) {
          if (s !== sLeg && weights[base + s] < minW) { minW = weights[base + s]; sFoot = s }
        }
      }
      joints[base + sFoot] = footJ
      weights[base + sFoot] += transfer
      changed = true
    }
    if (changed) {
      let sum = 0
      for (let s = 0; s < 4; s++) sum += weights[base + s]
      if (sum > 0) for (let s = 0; s < 4; s++) weights[base + s] /= sum
      touched++
    }
  }
  return touched
}

export function sculpt(doc,snapshot,append,images){
  let bin=snapshot()
  const paint=createPaint(doc,images,append)
  let accessory
  function read(id){
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
    if(a.type!=="VEC3"||a.componentType!==5126||v.byteStride||a.sparse)throw Error("Expected dense float triples")
    return new Float32Array(bin.buffer,bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),a.count*3)
  }
  // The second pair of waist-length ringlets obscures the bib and bow.
  // Remove the six complete islands, leaving their bones in the shared rig.
  const longLocks=doc.nodes.filter(n=>/^Spring_(03|04|46|49|50|52)_hair_/.test(n.name))
  if(longLocks.length!==6)throw Error("Unexpected ringlet groups")
  const omit=new Set(longLocks.map(n=>n.mesh))
  const ids=new Map()
  doc.meshes=doc.meshes.filter((m,i)=>{
    if(omit.has(i))return false
    ids.set(i,ids.size)
    return true
  })
  for(const n of doc.nodes){
    if(omit.has(n.mesh)){
      delete n.mesh
      delete n.skin
      n.name="Omitted_"+n.name
    }else if(n.mesh!=null)n.mesh=ids.get(n.mesh)
  }
  const done=new Set()
  for(const node of doc.nodes){
    if(node.mesh==null||done.has(node.mesh))continue
    done.add(node.mesh)
    for(const p of doc.meshes[node.mesh].primitives){
      const mat=doc.materials[p.material].name
      const fn=/^(Material_head|DeepSeek_Mouth_|WhaleIris)/.test(mat)?face:
        node.name==="Spring_60_whale_tail"?fluke:
        mat==="Material_skin_unified"?hand:
        /^Spring_(01|02|08|09|13|14|30|32|40|56|57|58)_hair_/.test(node.name)?back:
        /^Spring_(07|31|51)_hair_/.test(node.name)?curl:
        node.name==="Hair"||/^Spring_(15|18|29|53|54)_hair_/.test(node.name)?fringe:null
      if(!fn)continue
      const pos=read(p.attributes.POSITION),norm=read(p.attributes.NORMAL)
      let labels=[]
      const primary=mat.startsWith("Material_head")
      let indices
      if(primary||fn===fringe){
        const a=doc.accessors[p.indices],v=doc.bufferViews[a.bufferView]
        const Type={5123:Uint16Array,5125:Uint32Array}[a.componentType]
        indices=new Type(bin.buffer,bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),a.count)
        labels=islandLabels(pos,indices)
      }
      if(mat==="DeepSeek_Mouth_LipSkin")paint(p,pos)
      if(mat==="DeepSeek_Mouth_Inner"){
        const opened=read(p.targets[doc.meshes[node.mesh].extras.targetNames.indexOf("EA_aa")].POSITION)
        const tint=new Uint8Array(pos.length/3*4)
        for(let i=0;i<pos.length/3;i++){
          const upper=fade(1.454,1.458,pos[3*i+1]+opened[3*i+1])
          const rim=fade(.32,.34,pos[3*i+2])
          const shade=Math.max(.84*rim,.79*upper)
          tint.set([255-175*shade,255-207*shade,255-194*shade,255],4*i)
        }
        p.attributes.COLOR_0=append(tint,"VEC4",5121)
        doc.accessors[p.attributes.COLOR_0].normalized=true
      }
      const warp=i=>primary?q=>detail(q,labels[i]):fn===fringe?q=>fringe(q,labels[i]):
        mat==="DeepSeek_Mouth_Teeth"?teeth:fn
      const out=pos.slice(),normals=norm.slice()
      for(let i=0;i<pos.length;i+=3){
        const point=Array.from(pos.subarray(i,i+3)),deform=warp(i/3),q=deform(point)
        out.set(q,i)
        normals.set(normalAt(deform,point,q,norm.subarray(i,i+3)),i)
      }
      p.attributes.POSITION=append(out,"VEC3",5126,true)
      p.attributes.NORMAL=append(normals,"VEC3")
      // Rebase every existing expression, including the inner mouth and teeth.
      for(const [index,target] of (p.targets||[]).entries()){
        const name=doc.meshes[node.mesh].extras.targetNames[index]
        const opened=name==="EA_aa",blink=name.startsWith("EA_blink")
        const delta=read(target.POSITION).slice()
        for(let i=0;i<pos.length;i+=3){
          if(!delta[i]&&!delta[i+1]&&!delta[i+2])continue
          let q=warp(i/3)([pos[i]+delta[i],pos[i+1]+delta[i+1]*(opened?1.30:1),pos[i+2]+delta[i+2]])
          if(blink&&primary)q=closeLid(labels[i/3],name,out[i+1],q)
          for(let k=0;k<3;k++)delta[i+k]=q[k]-out[i+k]
        }
        target.POSITION=append(delta,"VEC3",5126,true)
      }
      if(primary)accessory=paint(p,pos,labels,indices,snapshot)
    }
  }
  doc.meshes[doc.nodes.find(n=>n.name==="Head").mesh].primitives.push(accessory)
  for(const mat of doc.materials){
    if(/^Material_(upper|lower)_body$/.test(mat.name)){
      const pbr=mat.pbrMetallicRoughness
      pbr.baseColorFactor=[.52,.54,.58,1]
      mat.emissiveTexture={...pbr.baseColorTexture}
      mat.emissiveFactor=[.27,.29,.34]
    }
    if(/^DeepSeek_Mouth_(Inner|Teeth|Tongue)$/.test(mat.name)){
      const color=mat.name.endsWith("Teeth")?[1,.94,.84,1]:
        mat.name.endsWith("Tongue")?[1,.42,.42,1]:[1,.405,.40,1]
      mat.pbrMetallicRoughness={baseColorFactor:color,metallicFactor:0}
      mat.extensions={KHR_materials_unlit:{}}
      delete mat.emissiveTexture
      delete mat.emissiveFactor
    }
  }
  const eyes=doc.materials.find(m=>m.name==="WhaleIris")
  eyes.pbrMetallicRoughness.baseColorFactor=[1,1,1,1]
  eyes.extensions={KHR_materials_unlit:{}}
  delete eyes.emissiveTexture
  delete eyes.emissiveFactor
  const shaped=snapshot()
  installTrim(doc,shaped,append)
  jawLine(doc,shaped,append)
  bin=snapshot()
  const body=doc.meshes[doc.nodes.find(n=>n.name==="Body").mesh]
  for(const p of body.primitives){
    if(doc.materials[p.material].name==="Material_skin_unified"){
      const pos=read(p.attributes.POSITION)
      const a=doc.accessors[p.attributes.TEXCOORD_0],v=doc.bufferViews[a.bufferView]
      const uv=new Float32Array(bin.buffer,bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),a.count*2).slice()
      const color=new Uint8Array(a.count*4).fill(255)
      for(let i=0;i<a.count;i++){
        const x=pos[3*i],y=pos[3*i+1]
        if(Math.abs(x)>.04||y<1.385||uv[2*i]>.2)continue
        uv.set([.095,.143],2*i)
        const shade=fade(1.39,1.43,y)
        color.set([255-12*shade,244-54*shade,240-55*shade,255],4*i)
      }
      p.attributes.TEXCOORD_0=append(uv,"VEC2")
      p.attributes.COLOR_0=append(color,"VEC4",5121)
      doc.accessors[p.attributes.COLOR_0].normalized=true
    }
    if(doc.materials[p.material].name==="Material_lower_body"){
      const skinIdx=name=>doc.skins[0].joints.findIndex(ni=>doc.nodes[ni].name===name)
      const legPairs=[[skinIdx("lower_leg.L"),skinIdx("foot.L")],[skinIdx("lower_leg.R"),skinIdx("foot.R")]]
      const pos=read(p.attributes.POSITION)
      const jAcc=doc.accessors[p.attributes.JOINTS_0],jView=doc.bufferViews[jAcc.bufferView]
      const JType=jAcc.componentType===5121?Uint8Array:Uint16Array
      const joints=new JType(bin.buffer,bin.byteOffset+(jView.byteOffset||0)+(jAcc.byteOffset||0),jAcc.count*4).slice()
      const wAcc=doc.accessors[p.attributes.WEIGHTS_0],wView=doc.bufferViews[wAcc.bufferView]
      const weights=new Float32Array(bin.buffer,bin.byteOffset+(wView.byteOffset||0)+(wAcc.byteOffset||0),wAcc.count*4).slice()
      if(cleanShoeSoleWeights(pos,joints,weights,legPairs)>0){
        p.attributes.JOINTS_0=append(joints,"VEC4",jAcc.componentType)
        p.attributes.WEIGHTS_0=append(weights,"VEC4",5126)
      }
    }
  }
  for(const node of doc.nodes){
    if(node.mesh==null||!/^Spring_(59|6[1-4])_|^Body$/.test(node.name))continue
    for(const p of doc.meshes[node.mesh].primitives){
      const shape=["Material_upper_body","WhalePearlTrim"].includes(doc.materials[p.material].name)?bodice:silhouette
      const pos=read(p.attributes.POSITION),norm=read(p.attributes.NORMAL)
      const out=pos.slice(),normals=norm.slice()
      for(let i=0;i<pos.length;i+=3){
        const point=Array.from(pos.subarray(i,i+3)),q=shape(point)
        out.set(q,i)
        normals.set(normalAt(shape,point,q,norm.subarray(i,i+3)),i)
      }
      p.attributes.POSITION=append(out,"VEC3",5126,true)
      p.attributes.NORMAL=append(normals,"VEC3")
    }
  }
  const armStats=installArmSkinning(doc,snapshot(),append)
  if(armStats)console.log(`VRM arm skinning: ${armStats.oldJointCount} -> ${armStats.newJointCount} joints`)
  doc.asset.extras.remaster="Whale portrait study 19"
}
