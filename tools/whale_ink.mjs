// Hair colour bands in bind space. The highlights follow the skinned
// sections, including the fine tips, without a camera-facing overlay.
function smooth(a,b,x){
  const u=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return u*u*(3-2*u)
}
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)

// Each pin of light has its own height, slope and taper, in millimetres.
const lights=[
  [-71,1571,1,4,-.51],[-65,1574,3,6,-.47],[-58,1577,1.5,2,-.34],
  [-49,1579,1,5,-.39],[-45,1580,2,4,-.29],[-42,1581,1,2.2,-.3],
  [-26,1584,2,5,.1],[-21,1584,3,2.6,.12],[-16,1585,5,5.3,.21],
  [-10,1587,3,3,.14],[-4,1586,5.9,7.1,.14],[2,1587,3.4,5,.23],
  [7,1586,1,3,.35],[13,1588,1.4,4,.48],[27,1585,2.1,3.2,.54],
  [33,1585,5.8,3.8,.67],[39,1582,3.7,2.8,.8],[44,1582,1,3,.55],[60,1576,2,4,.46],
]

export function strandColor(x,y){
  const crown=smooth(1658,1588,y)
  let rgb=mix([55,67,125],[89,111,177],crown)
  rgb=mix(rgb,[67,85,148],smooth(1588,1545,y))
  rgb=mix(rgb,[94,124,178],smooth(1530,1440,y))
  rgb=mix(rgb,[135,198,240],smooth(1440,1100,y))
  const fringe=smooth(1570,1505,y)*smooth(1482,1500,y)*smooth(57,19,Math.abs(x))
  rgb=mix(rgb,[212,177,198],.67*fringe)
  // A few long strokes starting at the parting break up the broad locks.
  const v=(1640-y)/130
  const sweep=x-16*v*v+6*v
  const strand=.6*Math.sin(sweep*.64)+.32*Math.sin(sweep*1.62)+.08*Math.sin(sweep*3.8)
  const strength=smooth(1640,1600,y)*smooth(1460,1520,y)
  rgb=rgb.map(c=>c+strength*strand*6)
  for(const [root,slope,bend] of [[-9,-19,14],[4,4,14],[12,36,5],[-12,-48,12],[18,60,-14]]){
    const width=Math.max(.25,1.25-.6*v)
    const dist=Math.abs(x-root-v*slope-v*v*bend)
    const mark=1-smooth(.12,width,dist)
    if(mark>0)rgb=mix(rgb,[23,43,105],mark*strength*.54)
  }
  const d=y-1586+.003*x*x
  if(Math.abs(d)<30){
    const wave=.5+.5*Math.cos(.28*x+.1*d)
    let shine=0
    for(const [cx,cy,w,h,lean] of lights){
      const v=(y-cy)/h
      if(Math.abs(v)>1.4)continue
      const u=(x-cx+lean*(y-cy))/(w*1.22)
      shine=Math.max(shine,1-smooth(.78,1.15,Math.abs(u)**3.1+Math.abs(v)**2.4))
    }
    rgb=mix(rgb,[138,188,224],.62*shine+.10*wave*(1-smooth(0,16,Math.abs(d))))
  }
  return rgb.map(Math.round)
}

// A thin reversed shell follows the same rig as the source. Compact the
// selected region so the stroke does not duplicate the whole portrait.
export function inkHull(streams,indices,width){
  const {POSITION:pos,NORMAL:n,JOINTS_0:j,WEIGHTS_0:w}=streams
  const ids=new Map(),points=[],joints=[],weights=[],triangles=[]
  const size=Array.from({length:pos.length/3},(_,i)=>width(pos[3*i],pos[3*i+1],pos[3*i+2],i))
  function copy(i){
    if(!ids.has(i)){
      ids.set(i,ids.size)
      for(let k=0;k<3;k++)points.push(pos[3*i+k]+size[i]*n[3*i+k])
      for(let k=0;k<4;k++){
        joints.push(j[4*i+k])
        weights.push(w[4*i+k])
      }
    }
    return ids.get(i)
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2]
    if(size[a]+size[b]+size[c]>0)triangles.push(copy(a),copy(c),copy(b))
  }
  return {points,joints,weights,triangles,ids}
}

function addHull(doc,mesh,append,hull,name,color){
  const {points,joints,weights,triangles,ids}=hull
  if(!ids.size||ids.size>65535)throw Error("Invalid ink hull size")
  const p={
    attributes:{
      POSITION:append(new Float32Array(points),"VEC3",5126,true),
      JOINTS_0:append(new Uint16Array(joints),"VEC4",5123),
      WEIGHTS_0:append(new Float32Array(weights),"VEC4"),
    },
    indices:append(new Uint16Array(triangles),"SCALAR",5123,true),
    material:doc.materials.push({name,extensions:{KHR_materials_unlit:{}},
      pbrMetallicRoughness:{baseColorFactor:[...color,1],metallicFactor:0}})-1,
  }
  mesh.primitives.push(p)
  return p
}

export function jawLine(doc,bin,append){
  const mesh=doc.meshes[doc.nodes.find(n=>n.name==="Head").mesh]
  const base=mesh.primitives[0]
  function read(id){
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
    const Type={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType]
    const count=a.count*({VEC3:3,VEC4:4,SCALAR:1}[a.type])
    return new Type(bin.buffer,bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),count)
  }
  const attrs=Object.fromEntries(["POSITION","NORMAL","JOINTS_0","WEIGHTS_0"].map(k=>[k,read(base.attributes[k])]))
  const hull=inkHull(attrs,read(base.indices),(x,y,z)=>{
    const outer=Math.max(smooth(.025,.044,Math.abs(x)),smooth(1.442,1.429,y))
    return .00088*outer*smooth(1.49,1.465,y)*smooth(.247,.27,z)
  })
  const p=addHull(doc,mesh,append,hull,"WhaleJawLine",[.23,.079,.09])
  p.targets=base.targets.map(t=>{
    const delta=read(t.POSITION),tiny=new Float32Array(hull.points.length)
    for(const [src,dst] of hull.ids)tiny.set(delta.subarray(src*3,src*3+3),dst*3)
    return {POSITION:append(tiny,"VEC3",5126,true)}
  })
}

// Tapered, elliptical flyaways. All dimensions are millimetres in the
// head's rest frame. The roots are buried inside the central lock.
export function wisps(attrs,indices,head){
  const locks=[
    [[-18,1577,362],[-6,1534,382],[4,1506,361],[12,1508,352],1.32],
    [[-5,1581,358],[4,1541,380],[14,1526,367],[25,1523,345],.82],
    [[-34,1582,351],[-31,1551,365],[-24,1526,357],[-9,1516,349],.98],
    [[-62,1570,323],[-78,1536,326],[-86,1507,315],[-73,1482,313],.82],
    [[67,1572,314],[84,1531,324],[86,1503,315],[73,1483,314],.7],
  ]
  for(const [a,b,c,d,width] of locks){
    const base=attrs.POSITION.length/3,steps=18,rings=6
    for(let k=0;k<=steps;k++){
      const t=k/steps,u=1-t
      const center=a.map((v,i)=>u**3*v+3*u*u*t*b[i]+3*u*t*t*c[i]+t**3*d[i])
      const [dx,dy]=a.map((v,i)=>u*u*(b[i]-v)+2*u*t*(c[i]-b[i])+t*t*(d[i]-c[i]))
      const len=Math.hypot(dx,dy)
      for(let l=0;l<rings;l++){
        const angle=2*Math.PI*l/rings,h=Math.cos(angle),v=Math.sin(angle)
        const r=width*(.045+.955*(1-t*t))
        const x=-h*dy/len,y=h*dx/len
        attrs.POSITION.push((center[0]+r*x)/1000,(center[1]+r*y)/1000,(center[2]+r*v*.55)/1000)
        attrs.NORMAL.push(x,y,v)
        attrs.COLOR_0.push(110,121,160,255)
        // A temporary marker survives midpoint refinement. hairFinish
        // assigns final atlas coordinates to every vertex after the split.
        attrs.TEXCOORD_0.push(-1,-1)
        attrs.JOINTS_0.push(head,0,0,0)
        attrs.WEIGHTS_0.push(1,0,0,0)
        if(!k)continue
        const i=base+(k-1)*rings+l,j=base+(k-1)*rings+(l+1)%rings
        indices.push(i,j,i+rings,j,j+rings,i+rings)
      }
    }
  }
}

export function hairFinish(doc,appendBytes,rgbPng,append){
  const size=768,stride=3*size+1,pixels=Buffer.alloc(stride*size)
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    pixels.set(strandColor(320*((i+.5)/size-.5),1760-800*(j+.5)/size),j*stride+1+3*i)
  }
  const material=doc.materials.find(m=>m.name==="Material_hair")
  const pbr=material.pbrMetallicRoughness
  const texture=doc.textures[pbr.baseColorTexture.index]
  appendBytes(rgbPng(size,size,pixels),"image/png","WhaleCrown")
  // Reuse the dedicated atlas slot. The packer can drop the old JPEG.
  if(doc.textures.filter(t=>t.source===texture.source).length!==1)throw Error("Shared hair atlas")
  doc.images[texture.source]=doc.images.pop()
  pbr.baseColorFactor=[1,1,1,1]
  pbr.roughnessFactor=1
  delete material.emissiveTexture
  delete material.emissiveFactor
  material.extensions={KHR_materials_unlit:{}}
  doc.extensionsUsed=[...new Set([...(doc.extensionsUsed||[]),"KHR_materials_unlit"])]
  function before(attrs,indices){
    const node=doc.nodes.find(n=>n.name==="Hair")
    const mesh=doc.meshes[node.mesh]
    const hull=inkHull(attrs,indices,(x,y,z)=>.00095*smooth(.294,.324,z)*smooth(1.425,1.462,y)*smooth(1.654,1.6,y))
    addHull(doc,mesh,append,hull,"WhaleFringeLine",[.017,.023,.081])
    const head=doc.skins[node.skin].joints.findIndex(i=>doc.nodes[i].name==="head")
    if(head<0)throw Error("Missing head joint")
    wisps(attrs,indices,head)
  }
  function after({POSITION:pos,NORMAL:n,COLOR_0:rgba,TEXCOORD_0:uv}){
    for(let i=0;i<pos.length/3;i++){
      const x=pos[3*i],y=pos[3*i+1],z=pos[3*i+2]
      const nx=n[3*i],ny=n[3*i+1],nz=n[3*i+2]
      const frontal=smooth(.24,.33,z)*smooth(1.40,1.51,y)
      const wisp=uv[2*i]===-1&&uv[2*i+1]===-1
      uv[2*i]=Math.min(.995,Math.max(.005,.5+x/.32))
      const mappedY=Math.min(y,1.49)+frontal*Math.max(0,y-1.49)
      // Fade the short locks to blue at their own tips, independently
      // of the waist-length hair behind the shoulders.
      const ringlet=smooth(.26,.355,z)*smooth(1.436,1.332,y)*smooth(.16,.105,Math.abs(x))
      uv[2*i+1]=Math.min(.998,(1.76-mappedY+.184*ringlet)/.80)
      const edge=smooth(.49,.02,Math.abs(nz))
      const light=.49*ny-.29*nx+.73*Math.abs(nz)
      const shade=.40+.32*smooth(-.34,.14,light)+.28*smooth(.38,.68,light)
      const tips=smooth(1.45,1.10,y)
      const tint=mix([.86,.87,.97],[.86,.87,.98],tips)
      const sweep=smooth(1.47,1.35,y)
      const strand=smooth(.1,.65,Math.abs(nz))*(.72+.28*smooth(.3,.6,ny))
      const band=1-smooth(.08,.18,Math.abs(ny+.16*nx-.18))
      const depth=smooth(-.20,.23,z)
      const sheen=(.56+.29*strand+.15*band)*(.65+.35*depth)
      const curl=smooth(.23,.37,z)*smooth(1.51,1.36,y)
      const veil=wisp?0:smooth(1.575,1.50,y)*smooth(.052,.016,Math.abs(x))*smooth(.328,.357,z)
      for(let k=0;k<3;k++){
        const ao=.45+.55*rgba[4*i+k]/255
        const f=shade*(1-.52*edge)*ao*(1+sweep*(sheen-1))*(1+.24*curl)
        const factor=f*(tint[k]*(1-frontal)+frontal)
        rgba[4*i+k]=Math.round(255*Math.min(1,factor*(1-veil)+.98*veil))
      }
    }
  }
  // Reserve room for outlines and fine strands within the mobile triangle budget.
  return {before,after,budget:8100}
}
