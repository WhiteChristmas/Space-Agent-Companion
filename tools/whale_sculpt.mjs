import {installTrim} from "./whale_trim.mjs"

// Bind-space sculpt for the local Nike VRM. Coordinates are metres, +Z forward.
const fade=(a,b,x)=>{
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}
const bell=(x,width)=>Math.exp(-((x/width)**2))

export function face([x,y,z]){
  const u=Math.abs(x), side=Math.sign(x)
  const mask=fade(.24,.304,z)*fade(.102,.075,u)
  const cheek=bell(y-1.454,.028)*bell(u-.044,.036)
  const chin=fade(1.465,1.419,y)*bell(x,.045)
  const orbit=fade(.006,.023,u)*fade(.084,.059,u)*bell(y-1.501,.035)
  const lips=fade(.042,.016,u)*bell(y-1.454,.027)
  const nose=bell(x,.012)*bell(y-1.48,.014)
  return [
    x+mask*(side*(.006*cheek*fade(0,.028,u)+.07*(u-.04)*orbit)+.035*x*lips),
    y+mask*(.005*chin+.003*cheek+.19*(y-1.501)*orbit
      +lips*(.002+.36*(y-1.454)+.0006*fade(.004,.016,u))),
    z+mask*(.002*cheek-.003*nose-.002*chin),
  ]
}

export function fringe([x,y,z]){
  const u=Math.abs(x), front=fade(.30,.35,z)
  const tip=front*fade(1.604,1.5,y)*fade(.064,.022,u)
  const temple=fade(.05,.085,u)*fade(.14,.104,u)*fade(1.59,1.46,y)*fade(.24,.31,z)
  return [x+tip*(.006-.18*x)+Math.sign(x)*.006*temple,
    y+tip*(.009+.004*Math.sin(140*x))+.006*temple,z-.006*tip]
}

export function curl([x,y,z]){
  // Keep the roots behind the ears. Lift the curled ends clear of the bodice.
  const t=fade(1.492,1.292,y)*fade(.18,.113,Math.abs(x))
  return [x+Math.sign(x)*.012*t,y+t*(.065+.12*(1.32-y)),z-.036*t]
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
        /^Spring_(31|51)_hair_/.test(node.name)?curl:
        node.name==="Hair"||/^Spring_(15|18|29|53|54)_hair_/.test(node.name)?fringe:null
      if(!fn)continue
      const pos=read(p.attributes.POSITION),norm=read(p.attributes.NORMAL)
      const out=pos.slice(),normals=norm.slice()
      for(let i=0;i<pos.length;i+=3){
        const point=Array.from(pos.subarray(i,i+3)),q=fn(point)
        out.set(q,i)
        normals.set(normalAt(fn,point,q,norm.subarray(i,i+3)),i)
      }
      p.attributes.POSITION=append(out,"VEC3",5126,true)
      p.attributes.NORMAL=append(normals,"VEC3")
      // Rebase every existing expression, including the inner mouth and teeth.
      for(const [index,target] of (p.targets||[]).entries()){
        const opened=doc.meshes[node.mesh].extras.targetNames[index]==="EA_aa"
        const delta=read(target.POSITION).slice()
        for(let i=0;i<pos.length;i+=3){
          if(!delta[i]&&!delta[i+1]&&!delta[i+2])continue
          const q=fn([pos[i]+delta[i],pos[i+1]+delta[i+1]*(opened?1.22:1),pos[i+2]+delta[i+2]])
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
    if(mat.name==="DeepSeek_Mouth_Teeth")mat.emissiveFactor=[.5,.43,.4]
  }
  const mouth=doc.materials.find(m=>m.name==="DeepSeek_Mouth_Inner")
  mouth.pbrMetallicRoughness.baseColorFactor=[.94,.32,.36,1]
  const hair=doc.materials.find(m=>m.name==="Material_hair")
  hair.extensions.KHR_materials_anisotropy.anisotropyStrength=.24
  hair.pbrMetallicRoughness.roughnessFactor=.77
  hair.pbrMetallicRoughness.baseColorFactor=[.64,.64,.66,1]
  hair.emissiveTexture={...hair.pbrMetallicRoughness.baseColorTexture}
  hair.emissiveFactor=[.44,.45,.49]
  installTrim(doc,snapshot(),append)
  doc.asset.extras.remaster="Whale portrait study 02"
}
