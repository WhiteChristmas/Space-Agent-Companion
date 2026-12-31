import {faceTint} from "./vrm_surface.mjs"
import {jawLine} from "./whale_ink.mjs"
import {installTrim} from "./whale_trim.mjs"

// Bind-space sculpt for the local Nike VRM. Coordinates are metres, +Z forward.
const fade=(a,b,x)=>{
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}
const bell=(x,width)=>Math.exp(-((x/width)**2))

// The art has a darker upper iris and a pale lower crescent, with only
// a fine rim at the bottom. The moving glints are separate skinned islands.
export function irisPalette(x,y){
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)
  const r=Math.hypot(x,y),lower=fade(-.48,.65,y)
  let rgb=mix([44,38,87],[111,183,250],lower)
  const arc=bell(r-.69,.19)*fade(.02,.62,y)
  rgb=mix(rgb,[202,233,255],.84*arc)
  rgb=mix(rgb,[43,37,88],fade(.86,1,r)*(1-.73*lower))
  const pupil=Math.hypot(x/.245,(y+.075)/.40)
  rgb=mix([37,36,84],rgb,fade(.81,1.1,pupil))
  rgb=mix(rgb,[168,172,252],.32*bell(y+.39+x*x*.29,.065))
  rgb=mix(rgb,[253,254,255],1-fade(.078,.111,Math.hypot(x+.38,y+.23)))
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
  const orbit=fade(.003,.019,u)*fade(.094,.074,u)*bell(y-1.502,.032)
  const brow=bell(y-1.544,.014)*fade(.005,.024,u)
  const lips=fade(.046,.019,u)*bell(y-1.454,.027)
  const nose=bell(x,.012)*bell(y-1.48,.017)
  // Bring the lash ends inward without scaling the eye spacing.
  const wing=fade(.055,.080,u)
  return [
    x+mask*(side*((.008*cheek+.003*jaw)*fade(.012,.039,u)-.007*wing*orbit)+.047*x*lips),
    y+mask*(-.0024*chin-.002*cheek+.0003*jaw+(.004+.004*wing-.070*(y-1.501))*orbit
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
  return [x+tip*(.001-.24*x)+thread*trace+Math.sign(x)*.011*temple+.005*tuck,
    y+tip*(.015+.004*Math.sin(135*x))+thread*trace*.45-.002*temple+lift+.002*tuck,
    z-.007*tip-.013*temple-.008*tuck]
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
    if(bottom>1468&&top<1476&&front>358&&Math.max(...x)<8)label="glint"
    if(bottom>1490&&top<1527&&front<344&&front>312&&Math.min(...x)>17)label="liner"
    if(bottom>1513&&top<1527&&front>318&&Math.min(...x)>17)label="crease"
    if(bottom>1538&&top<1552&&front>330&&Math.max(...x)<70)label="brow"

    if(bottom>1500&&top<1527&&front>379)label="sweep"
    if(bottom>1500&&top<1537&&front>384&&Math.min(...x)>8)label="tuft"
    if(label)for(const i of group)labels[i]=label
  }
  return labels
}

function detail(p,part){
  const [x,y,z]=p
  if(part==="crease")return face([x,1.515+(y-1.524)*.65,z-.003])
  if(part==="liner"){
    const wing=fade(.056,.079,Math.abs(x))
    return face([x-.003*wing*Math.sign(x),y+.0018*wing,z])
  }
  if(part==="glint"){
    return face([.004+.48*(x-.004),1.472+.46*(y-1.472),z])
  }
  return face(p)
}

// Both cheeks have separate UV islands. Slide the small patch of painted
// glare towards nearby skin on the same island, fading before the lips.
export function noseUV([x,y,z],[u,v]){
  const region=fade(.34,.358,z)*fade(.018,.003,Math.abs(x))
    *fade(1.471,1.477,y)*fade(1.494,1.481,y)
  const offset=.015*region
  return [u+offset,v+(u<.2?-.32:.32)*offset]
}

// Use identical bind-space colour on the split skin around the mouth.
export function cheekTone(x,y,z){
  const rgba=faceTint(x,y,z)
  const blush=bell(Math.abs(x)-.042,.022)*bell(y-1.468,.012)
    *fade(.288,.308,z)*fade(1.485,1.476,y)
  rgba[1]=Math.round(rgba[1]*(1-.066*blush))
  rgba[2]=Math.round(rgba[2]*(1-.026*blush))
  return rgba
}

export function sculpt(doc,snapshot,append){
  const bin=snapshot()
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
      if(primary||fn===fringe){
        const a=doc.accessors[p.indices],v=doc.bufferViews[a.bufferView]
        const Type={5123:Uint16Array,5125:Uint32Array}[a.componentType]
        labels=islandLabels(pos,new Type(bin.buffer,bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),a.count))
      }
      if(primary){
        const uvAttr=doc.accessors[p.attributes.TEXCOORD_0],view=doc.bufferViews[uvAttr.bufferView]
        const uv=new Float32Array(bin.buffer,bin.byteOffset+(view.byteOffset||0)+(uvAttr.byteOffset||0),uvAttr.count*2).slice()
        const a=doc.accessors[p.attributes.COLOR_0],v=doc.bufferViews[a.bufferView]
        const tint=new Uint8Array(bin.buffer,bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),a.count*4).slice()
        for(let i=0;i<a.count;i++){
          if(labels[i]==="liner")tint.set([91,76,106,255],4*i)
          if(labels[i]==="crease")tint.set([220,166,188,255],4*i)
          if(labels[i]==="brow")tint.set([135,103,143,255],4*i)
          const [x,y,z]=pos.subarray(3*i,3*i+3)
          if(!labels[i]&&y<1.482)tint.set(cheekTone(x,y,z),4*i)
          if(z>.34&&Math.abs(x)<.018&&labels[i]!=="glint"){
            uv.set(noseUV([x,y,z],uv.subarray(i*2,i*2+2)),i*2)
          }
        }
        p.attributes.TEXCOORD_0=append(uv,"VEC2")
        p.attributes.COLOR_0=append(tint,"VEC4",5121)
        doc.accessors[p.attributes.COLOR_0].normalized=true
      }
      if(mat==="DeepSeek_Mouth_LipSkin"){
        const tint=new Uint8Array(pos.length/3*4)
        for(let i=0;i<pos.length;i+=3)tint.set(cheekTone(pos[i],pos[i+1],pos[i+2]),i/3*4)
        p.attributes.COLOR_0=append(tint,"VEC4",5121)
        doc.accessors[p.attributes.COLOR_0].normalized=true
      }
      if(mat==="DeepSeek_Mouth_Inner"){
        const opened=read(p.targets[doc.meshes[node.mesh].extras.targetNames.indexOf("EA_aa")].POSITION)
        const tint=new Uint8Array(pos.length/3*4)
        for(let i=0;i<pos.length/3;i++){
          const upper=fade(1.452,1.459,pos[3*i+1]+opened[3*i+1])
          tint.set([255-134*upper,255-176*upper,255-156*upper,255],4*i)
        }
        p.attributes.COLOR_0=append(tint,"VEC4",5121)
        doc.accessors[p.attributes.COLOR_0].normalized=true
      }
      const warp=i=>primary?q=>detail(q,labels[i]):fn===fringe?q=>fringe(q,labels[i]):fn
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
        const opened=doc.meshes[node.mesh].extras.targetNames[index]==="EA_aa"
        const delta=read(target.POSITION).slice()
        for(let i=0;i<pos.length;i+=3){
          if(!delta[i]&&!delta[i+1]&&!delta[i+2])continue
          const q=warp(i/3)([pos[i]+delta[i],pos[i+1]+delta[i+1]*(opened?1.22:1),pos[i+2]+delta[i+2]])
          for(let k=0;k<3;k++)delta[i+k]=q[k]-out[i+k]
        }
        target.POSITION=append(delta,"VEC3",5126,true)
      }
    }
  }
  for(const mat of doc.materials){
    if(/^Material_(upper|lower)_body$/.test(mat.name)){
      const pbr=mat.pbrMetallicRoughness
      pbr.baseColorFactor=[.52,.54,.58,1]
      mat.emissiveTexture={...pbr.baseColorTexture}
      mat.emissiveFactor=[.27,.29,.34]
    }
    if(mat.name==="DeepSeek_Mouth_Tongue")mat.pbrMetallicRoughness.baseColorFactor=[.96,.40,.41,1]
    if(mat.name==="DeepSeek_Mouth_Teeth")mat.emissiveFactor=[.32,.22,.20]
  }
  const eyes=doc.materials.find(m=>m.name==="WhaleIris")
  eyes.pbrMetallicRoughness.roughnessFactor=.78
  const mouth=doc.materials.find(m=>m.name==="DeepSeek_Mouth_Inner")
  mouth.pbrMetallicRoughness.baseColorFactor=[.93,.34,.34,1]
  const shaped=snapshot()
  installTrim(doc,shaped,append)
  jawLine(doc,shaped,append)
  doc.asset.extras.remaster="Whale portrait study 06"
}
