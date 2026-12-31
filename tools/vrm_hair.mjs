// Adaptive midpoint subdivision for skinned hair. A cut is shared by both
// faces. Open edges (including split UV seams) retain their original shape.
const widths={POSITION:3,NORMAL:3,TEXCOORD_0:2,JOINTS_0:4,WEIGHTS_0:4,COLOR_0:4}
const edge=(a,b)=>Math.min(a,b)*65536+Math.max(a,b)
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const vector=(arr,i)=>arr.slice(3*i,3*i+3)

export function refineLocks(attrs,indices,budget){
  const pos=attrs.POSITION,norm=attrs.NORMAL,weights=attrs.WEIGHTS_0,joints=attrs.JOINTS_0
  if(pos.length/3+budget>65535)throw Error("Hair exceeds the 16-bit vertex budget")
  const counts=new Map()
  for(let i=0;i<indices.length;i+=3){
    for(let j=0;j<3;j++){
      const id=edge(indices[i+j],indices[i+(j+1)%3])
      counts.set(id,(counts.get(id)||0)+1)
    }
  }
  const candidates=[]
  for(const [id,count] of counts){
    if(count!==2)continue
    const a=Math.floor(id/65536),b=id%65536
    const na=vector(norm,a),nb=vector(norm,b)
    if(dot(na,nb)<.55)continue
    const d=vector(pos,b).map((x,i)=>x-pos[3*a+i])
    const length=Math.hypot(...d)
    if(length<.006)continue
    // Cubic point-normal edge at t=.5. Limit the bulge near tight curls.
    const offset=na.map((n,i)=>(nb[i]*dot(nb,d)-n*dot(na,d))/8)
    const bend=Math.hypot(...offset)
    if(bend<.00032||bend>length*.17)continue
    candidates.push({a,b,id,offset,bend})
  }
  candidates.sort((a,b)=>b.bend-a.bend)
  const cuts=new Map()
  for(const {a,b,id,offset,bend} of candidates){
    if(cuts.size>=budget)break
    const influences=new Map()
    for(const v of [a,b])for(let k=4*v;k<4*v+4;k++){
      if(weights[k]>0)influences.set(joints[k],(influences.get(joints[k])||0)+weights[k])
    }
    // Avoid discarding any influences at the boundary between two locks.
    if(!influences.size||influences.size>4)continue
    cuts.set(id,pos.length/3)
    const sum=[...influences.values()].reduce((a,b)=>a+b,0)
    for(const [joint,w] of influences){joints.push(joint);weights.push(w/sum)}
    for(let i=influences.size;i<4;i++){joints.push(0);weights.push(0)}
    const n=vector(norm,a).map((x,i)=>x+norm[3*b+i])
    const len=Math.hypot(...n)
    for(let i=0;i<3;i++){
      pos.push((pos[3*a+i]+pos[3*b+i])/2+offset[i]*Math.min(1,.0012/bend))
      norm.push(n[i]/len)
    }
    for(const name of ["TEXCOORD_0","COLOR_0"]){
      const data=attrs[name],w=widths[name]
      for(let i=0;i<w;i++)data.push((data[w*a+i]+data[w*b+i])/2)
    }
  }
  const out=[]
  function triangle(a,b,c){
    const ab=cuts.get(edge(a,b)),bc=cuts.get(edge(b,c)),ca=cuts.get(edge(c,a))
    if(ab===undefined&&bc===undefined&&ca===undefined){out.push(a,b,c);return}
    if(ab===undefined)return triangle(b,c,a)
    if(bc!==undefined&&ca!==undefined)out.push(a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca)
    else if(bc!==undefined)out.push(a,ab,c,ab,b,bc,ab,bc,c)
    else if(ca!==undefined)triangle(c,a,b)
    else out.push(a,ab,c,ab,b,c)
  }
  for(let i=0;i<indices.length;i+=3)triangle(indices[i],indices[i+1],indices[i+2])
  return out
}

// Only batch root siblings with identical transforms and the same skin.
// Preserve all skeleton node indices, animation targets and material UVs.
export function batchHair(doc,bin,append,desktop,finish=null){
  const roots=doc.scenes[doc.scene??0].nodes
  const nodes=roots.map(i=>doc.nodes[i]).filter(n=>n.name==="Hair"||/^Spring_\d+_hair_/.test(n.name))
  if(nodes.length<2)return
  const main=nodes.find(n=>n.name==="Hair")
  if(!main)throw Error("Missing hair root")
  const attrs=Object.fromEntries(Object.keys(widths).map(k=>[k,[]])),indices=[]
  const primitive=doc.meshes[main.mesh].primitives[0]
  function read(i){
    const a=doc.accessors[i],view=doc.bufferViews[a.bufferView]
    const Type={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType]
    const count=a.count*({VEC2:2,VEC3:3,VEC4:4,SCALAR:1}[a.type])
    if(!Type||!count||view.byteStride||a.sparse)throw Error("Unsupported hair accessor")
    return new Type(bin.buffer,bin.byteOffset+(view.byteOffset||0)+(a.byteOffset||0),count)
  }
  const skip=new Set()
  for(const node of nodes){
    const mesh=doc.meshes[node.mesh],p=mesh.primitives[0]
    if(node.skin!==main.skin||node.matrix||node.translation||node.rotation||node.scale||node.children||
       mesh.primitives.length!==1||p.targets||p.material!==primitive.material||(p.mode??4)!==4||
       Object.keys(p.attributes).length!==Object.keys(widths).length)throw Error("Incompatible hair mesh "+node.name)
    const start=attrs.POSITION.length/3
    for(const i of read(p.indices))indices.push(i+start)
    for(const key of Object.keys(widths)){
      const a=doc.accessors[p.attributes[key]],ref=doc.accessors[primitive.attributes[key]]
      if(a.componentType!==ref.componentType||a.type!==ref.type||a.normalized!==ref.normalized)
        throw Error("Hair attribute mismatch: "+key)
      for(const x of read(p.attributes[key]))attrs[key].push(x)
    }
    if(node!==main){skip.add(node.mesh);delete node.mesh;delete node.skin}
  }
  finish?.before(attrs,indices)
  const refined=refineLocks(attrs,indices,finish?.budget??(desktop?18000:10000))
  finish?.after(attrs,refined)
  for(const [key,values] of Object.entries(attrs)){
    const old=primitive.attributes[key],ref=doc.accessors[old],Type=read(old).constructor
    const id=append(new Type(values),ref.type,ref.componentType,key==="POSITION")
    if(ref.normalized)doc.accessors[id].normalized=true
    primitive.attributes[key]=id
  }
  primitive.indices=append(new Uint16Array(refined),"SCALAR",5123,true)
  const remap=new Map()
  doc.meshes=doc.meshes.filter((m,i)=>{
    if(skip.has(i))return false
    remap.set(i,remap.size)
    return true
  })
  for(const n of doc.nodes)if(n.mesh!==undefined)n.mesh=remap.get(n.mesh)
  console.log("Hair:",nodes.length,"meshes -> 1,",indices.length/3,"->",refined.length/3,"triangles")
}

// Repack only the payloads still used by this exporter. In particular, discard
// the original ungraded hair JPEG and the pre-batch vertex streams.
export function packVrm(doc,bin){
  const accessors=[],views=[],chunks=[],aMap=new Map(),vMap=new Map()
  let length=0
  function useView(id){
    if(vMap.has(id))return vMap.get(id)
    const v=doc.bufferViews[id],start=v.byteOffset||0
    if(v.buffer!==0||start+v.byteLength>bin.length)throw Error("Invalid VRM buffer range")
    vMap.set(id,views.length)
    views.push({...v,byteOffset:length})
    const padding=(-v.byteLength)&3
    chunks.push(bin.subarray(start,start+v.byteLength),Buffer.alloc(padding))
    length+=v.byteLength+padding
    return vMap.get(id)
  }
  function use(id){
    if(aMap.has(id))return aMap.get(id)
    const a=doc.accessors[id]
    if(!a||a.sparse)throw Error("Expected dense VRM accessor")
    aMap.set(id,accessors.length)
    accessors.push({...a,bufferView:useView(a.bufferView)})
    return aMap.get(id)
  }
  for(const mesh of doc.meshes)for(const p of mesh.primitives){
    p.indices=use(p.indices)
    for(const attributes of [p.attributes,...(p.targets||[])]){
      for(const attr in attributes)attributes[attr]=use(attributes[attr])
    }
  }
  for(const skin of doc.skins)skin.inverseBindMatrices=use(skin.inverseBindMatrices)
  for(const anim of doc.animations)for(const sample of anim.samplers){
    sample.input=use(sample.input)
    sample.output=use(sample.output)
  }
  for(const image of doc.images)image.bufferView=useView(image.bufferView)
  doc.accessors=accessors
  doc.bufferViews=views
  doc.buffers[0].byteLength=length
  return Buffer.concat(chunks)
}
