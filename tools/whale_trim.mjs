// Local portrait study. Rebuild the cuffs and brooch as one skinned primitive.
const tau=2*Math.PI
const unit=v=>{
  const n=Math.hypot(...v)
  if(n<1e-10)throw Error("Degenerate trim normal")
  return v.map(x=>x/n)
}

export function makeTrim(left,right,chest){
  const pos=[],colors=[],joints=[],weights=[],indices=[]
  function vertex(p,color,joint){
    pos.push(...p)
    colors.push(...color,255)
    joints.push(joint,0,0,0)
    weights.push(1,0,0,0)
  }
  function surface(steps,rows,point,reverse=false){
    const start=pos.length/3
    for(let row=0;row<rows;row++)for(let i=0;i<steps;i++){
      point(row,i*tau/steps)
      if(row===0)continue
      const a=start+(row-1)*steps+i,b=start+(row-1)*steps+(i+1)%steps
      const c=a+steps,d=b+steps
      if(reverse)indices.push(a,c,b,b,c,d)
      else indices.push(a,b,c,b,d,c)
    }
  }
  // A fitted band flares into ten gathered pleats, with a turned-back rim.
  const cuff=[
    [.566,.027,.0005],[.558,.030,.0005],[.551,.035,.001],
    [.541,.034,.001],[.553,.041,.002],[.565,.048,.004],
    [.582,.053,.006],[.592,.054,.007],[.596,.053,.007],[.596,.051,.007],
  ]
  for(const side of [1,-1])surface(100,cuff.length,(row,a)=>{
    const [x,r,depth]=cuff[row],t=row/(cuff.length-1)
    const wave=Math.cos(10*a+.4*t+.24*Math.sin(3*a))
    // The longer underside drapes toward the apron when the wrists turn in.
    const drape=(1-Math.cos(a-.56))*.5
    const radius=r+depth*wave+.017*drape*drape*Math.max(0,(t-.36)/.64)
    const light=.88+.10*wave-.38*(1-t)
    vertex([side*(x+.002*t*wave-.006*drape*t*t),1.284+radius*Math.cos(a),.239+radius*Math.sin(a)],
      [233,223,255].map(v=>Math.round(v*light)),side>0?left:right)
  },side<0)

  // The setting follows the sloping plane of the ribbon. The original
  // diamond had mixed eye/neck influences which distorted the stone.
  const setting=[
    [.012,-.026,[24,28,54]],[.014,-.012,[30,35,60]],
    [.019,-.006,[30,35,60]],[.020,0,[96,105,140]],[.018,.003,[212,221,246]],
    [.016,.004,[138,145,179]],[.014,.003,[22,48,86]],[.013,.005,[38,104,151]],
    [.010,.008,[53,150,193]],[.005,.010,[104,190,218]],
  ]
  const count=32
  surface(count,setting.length,(row,a)=>{
    const [r,h,rgb]=setting[row],v=.89*r*Math.sin(a)
    vertex([.83*r*Math.cos(a),1.39+.80*v+.60*h,.329-.60*v+.80*h],rgb.map(c=>Math.round(c*.71)),chest)
  })
  const center=pos.length/3
  vertex([0,1.3966,.3378],[170,215,247],chest)
  for(let i=0;i<count;i++)indices.push(center-count+i,center-count+(i+1)%count,center)
  const normals=new Float32Array(pos.length)
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=indices.slice(i,i+3).map(k=>k*3)
    const edge=j=>[0,1,2].map(k=>pos[j+k]-pos[a+k])
    const [x,y,z]=edge(b),[u,v,w]=edge(c)
    const n=[y*w-z*v,z*u-x*w,x*v-y*u]
    for(const base of [a,b,c])for(let k=0;k<3;k++)normals[base+k]+=n[k]
  }
  for(let i=0;i<normals.length;i+=3)normals.set(unit(Array.from(normals.subarray(i,i+3))),i)
  return {pos,colors,joints,weights,indices,normals}
}

// Identify whole islands by their bind-space bounds. Cutting individual
// triangles around a coordinate threshold would leave cracks in the band.
export function removeOldTrim(pos,indices){
  const parent=Array.from({length:pos.length/3},(_,i)=>i)
  function root(i){
    while(parent[i]!==i){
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
  const remove=new Set()
  for(const [key,group] of Map.groupBy(parent.keys(),root)){
    const x=group.map(i=>Math.abs(pos[3*i])),y=group.map(i=>pos[3*i+1]),z=group.map(i=>pos[3*i+2])
    const cuff=Math.min(...x)>.541 && Math.max(...x)<.613 && Math.min(...y)>1.20
    const gem=Math.max(...x)<.024 && Math.min(...y)>1.358 && Math.max(...y)<1.42 && Math.max(...z)>.31
    if(cuff||gem)remove.add(key)
  }
  return indices.filter(i=>!remove.has(root(i)))
}

// Point-normal subdivision over each entire hand island. A shared position
// uses one geometric normal across UV splits, but UVs stay independent.
export function refineHands(streams,indices){
  const {POSITION:pos,NORMAL:n,TEXCOORD_0:uv,JOINTS_0:j,WEIGHTS_0:w}=streams
  const triple=(arr,i)=>arr.slice(i*3,i*3+3)
  const smooth=new Map(),keys=[]
  for(let i=0;i<pos.length/3;i++){
    const key=triple(pos,i).map(x=>Math.round(x*1e6)).join("/")
    keys.push(key)
    const normal=smooth.get(key)||[0,0,0]
    for(let k=0;k<3;k++)normal[k]+=n[3*i+k]
    smooth.set(key,normal)
  }
  const normalAt=i=>unit(smooth.get(keys[i]))
  const cuts=new Map(),out=[]
  function midpoint(a,b){
    const id=Math.min(a,b)*65536+Math.max(a,b)
    if(cuts.has(id))return cuts.get(id)
    const v=pos.length/3
    cuts.set(id,v)
    const pa=triple(pos,a),pb=triple(pos,b),na=normalAt(a),nb=normalAt(b)
    const dot=normal=>normal.reduce((s,x,k)=>s+x*(pb[k]-pa[k]),0)
    const offset=na.map((x,k)=>(nb[k]*dot(nb)-x*dot(na))/8)
    const factor=.0015/Math.max(.0015,Math.hypot(...offset))
    pos.push(...pa.map((x,k)=>(x+pb[k])/2+offset[k]*factor))
    n.push(...unit(na.map((x,k)=>x+nb[k])))
    for(let k=0;k<2;k++)uv.push((uv[a*2+k]+uv[b*2+k])*.5)
    const weights=new Map()
    for(const i of [a,b])for(let k=4*i;k<4*i+4;k++){
      if(w[k]>0)weights.set(j[k],(weights.get(j[k])||0)+w[k])
    }
    const top=[...weights].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,4)
    const total=top.reduce((sum,p)=>sum+p[1],0)
    for(let k=0;k<4;k++){
      j.push(top[k]?.[0]??0)
      w.push((top[k]?.[1]??0)/total)
    }
    return v
  }
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=indices.slice(i,i+3)
    const hand=[a,b,c].filter(k=>Math.abs(pos[k*3])>.54).length
    if(!hand){out.push(a,b,c);continue}
    if(hand!==3)throw Error("Hand is no longer a separate island")
    const ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a)
    out.push(a,ab,ca,b,bc,ab,c,ca,bc,ab,bc,ca)
  }
  return out
}

export function installTrim(doc,bin,append){
  const body=doc.nodes.find(n=>n.name==="Body")
  const mesh=doc.meshes[body.mesh]
  const upper=mesh.primitives.find(p=>doc.materials[p.material].name==="Material_upper_body")
  const bone=name=>{
    const id=doc.skins[body.skin].joints.findIndex(i=>doc.nodes[i].name===name)
    if(id<0)throw Error("Missing joint "+name)
    return id
  }
  const trim=makeTrim(bone("lower_arm.L"),bone("lower_arm.R"),bone("chest"))
  const read=id=>{
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
    const Type={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType]
    if(v.byteStride||a.sparse)throw Error("Expected dense body mesh")
    return new Type(bin.buffer,bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),a.count*({SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type]))
  }
  const skin=mesh.primitives.find(p=>doc.materials[p.material].name==="Material_skin_unified")
  const streams=Object.fromEntries(Object.entries(skin.attributes).map(([key,id])=>[key,Array.from(read(id))]))
  const refined=refineHands(streams,read(skin.indices))
  if(streams.POSITION.length/3>65535)throw Error("Hand index overflow")
  skin.indices=append(new Uint16Array(refined),"SCALAR",5123,true)
  for(const [key,id] of Object.entries(skin.attributes)){
    const a=doc.accessors[id],Type=read(id).constructor
    skin.attributes[key]=append(new Type(streams[key]),a.type,a.componentType,key==="POSITION")
  }
  const indices=read(upper.indices)
  const kept=removeOldTrim(read(upper.attributes.POSITION),indices)
  if(kept.length===indices.length||kept.length%3)throw Error("Unexpected upper garment")
  // Compact all attribute streams in lockstep, retaining their UV seams.
  const remap=new Map()
  for(const v of kept)if(!remap.has(v))remap.set(v,remap.size)
  upper.indices=append(kept.map(v=>remap.get(v)),"SCALAR",doc.accessors[upper.indices].componentType,true)
  for(const [key,id] of Object.entries(upper.attributes)){
    const data=read(id),a=doc.accessors[id],width=data.length/a.count
    const out=new data.constructor(remap.size*width)
    for(const [src,dst] of remap)out.set(data.subarray(src*width,(src+1)*width),dst*width)
    const result=append(out,a.type,a.componentType,key==="POSITION")
    if(a.normalized)doc.accessors[result].normalized=true
    upper.attributes[key]=result
  }
  const color=append(new Uint8Array(trim.colors),"VEC4",5121)
  doc.accessors[color].normalized=true
  mesh.primitives.push({
    material:doc.materials.push({name:"WhalePearlTrim",doubleSided:true,
      pbrMetallicRoughness:{metallicFactor:.03,roughnessFactor:.73}})-1,
    indices:append(new Uint16Array(trim.indices),"SCALAR",5123,true),
    attributes:{
      POSITION:append(new Float32Array(trim.pos),"VEC3",5126,true),
      NORMAL:append(trim.normals,"VEC3"),COLOR_0:color,
      JOINTS_0:append(new Uint16Array(trim.joints),"VEC4",5123),
      WEIGHTS_0:append(new Float32Array(trim.weights),"VEC4"),
    },
  })
}
