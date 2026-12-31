// Bind-space colour for the study. Both halves of the head and the
// separately moving lip patch use the same coordinates, in millimetres.
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)
function smooth(a,b,x){
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}
const bell=(x,w)=>Math.exp(-((x/w)**2))

export function skinColor(x,y){
  const u=Math.abs(x)
  let rgb=[255,231,223]
  const temple=smooth(52,79,u)*smooth(1433,1470,y)
  const brow=smooth(1518,1545,y)*smooth(1600,1560,y)
  const fringe=bell(x+4,18)*bell(y-1525,18)
  rgb=mix(rgb,[230,156,157],.43*temple+.23*brow+.24*fringe)
  const jaw=smooth(1424,1415,y)+.34*bell(u-56,17)*bell(y-1444,12)
  rgb=mix(rgb,[238,178,167],.38*jaw)
  const cheek=bell(u-47,23)*bell(y-1475,15)
  rgb=mix(rgb,[255,151,164],.54*cheek)
  const stroke=Math.abs(((u+.45*(y-1472)+100)%4)-2)
  rgb=mix(rgb,[235,105,126],.14*cheek*bell(y-1471,3.5)*bell(stroke,.44))
  // A short warm tick and a spot of light, with no baked nose bridge.
  const nose=bell(x+.8-.2*(y-1477),.64)*bell(y-1477,1.2)
  rgb=mix(rgb,[151,68,82],.84*nose)
  const light=Math.hypot((x-2.1+.5*(y-1479))/1.45,(y-1479)/1.85)
  rgb=mix(rgb,[255,255,255],1-smooth(.68,1.2,light))
  return rgb.map(Math.round)
}

// glTF vertex colours are linear, while the painted texture is sRGB.
function tint(rgb){
  return [...rgb.map(c=>Math.round(255*(c<=10?c/3294.6:((c/255+.055)/1.055)**2.4))),255]
}

export function createPaint(doc,{appendBytes,rgbPng},append){
  const size=512,stride=size*3+1,pixels=Buffer.alloc(stride*size)
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const x=200*(i+.5)/size-100,y=1640-240*(j+.5)/size
    pixels.set(j<48?[255,255,255]:skinColor(x,y),j*stride+1+3*i)
  }
  const source=appendBytes(rgbPng(size,size,pixels),"image/png","WhaleSkin")
  const index=doc.textures.push({sampler:0,source})-1
  const material=doc.materials.push({name:"WhaleFace",doubleSided:true,
    extensions:{KHR_materials_unlit:{}},pbrMetallicRoughness:{baseColorTexture:{index},metallicFactor:0}})-1
  const colors={liner:[57,34,48],crease:[225,167,156],brow:[81,71,103],
    white:[255,250,249]}
  const accents={ribbon:[172,110,131,255],ear:[181,162,153,255]}
  return function paint(p,pos,labels,indices,getBin){
    const uv=new Float32Array(pos.length/3*2),rgba=new Uint8Array(pos.length/3*4).fill(255)
    for(let k=0;k<pos.length/3;k++){
      const x=pos[3*k],y=pos[3*k+1],part=labels?labels[k]:"skin"
      if(part==="skin"){
        uv.set([.5+x/.20,(1.64-y)/.24],2*k)
      }else if(colors[part]){
        uv.set([.5,.045],2*k)
        const rgb=part==="white"?mix(colors.white,[161,151,186],smooth(1.496,1.514,y)):colors[part]
        rgba.set(tint(rgb),4*k)
      }
    }
    let accessory
    if(labels){
      const painted=[],trim=[]
      for(let i=0;i<indices.length;i+=3){
        const a=indices[i],b=indices[i+1],c=indices[i+2]
        if(labels[a]!==labels[b]||labels[b]!==labels[c])throw Error("Split face island")
        // The new catchlights are in the iris and face maps themselves.
        if(labels[a]==="glint"||labels[a]==="spark")continue
        const group=labels[a]&&!accents[labels[a]]?painted:trim
        group.push(a,b,c)
      }
      if(!painted.length||!trim.length)throw Error("Missing face or headdress")
      // The packer rewrites accessor indices in place. Share the vertex
      // payloads, never the mutable dictionaries referencing them.
      accessory={...p,attributes:{...p.attributes},targets:p.targets.map(t=>({...t})),
        indices:append(new Uint16Array(trim),"SCALAR",5123,true)}
      const trimColors=new Uint8Array(rgba.length).fill(255)
      labels.forEach((part,i)=>{
        if(accents[part])trimColors.set(accents[part],4*i)
      })
      accessory.attributes.COLOR_0=append(trimColors,"VEC4",5121)
      doc.accessors[accessory.attributes.COLOR_0].normalized=true
      p.indices=append(new Uint16Array(painted),"SCALAR",5123,true)
    }
    p.material=material
    p.attributes.TEXCOORD_0=append(uv,"VEC2")
    p.attributes.COLOR_0=append(rgba,"VEC4",5121)
    doc.accessors[p.attributes.COLOR_0].normalized=true
    // Compact split primitives so Assimp's glTF2Importer never reads past a remapped COLOR_0 buffer.
    if(labels&&getBin){
      const bin=getBin()
      const widths={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}
      const ctors={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}
      const compact=(prim,rawIdx)=>{
        const used=new Int32Array(pos.length/3).fill(-1)
        const order=[]
        const remapped=new Uint16Array(rawIdx.length)
        for(let i=0;i<rawIdx.length;i++){
          const old=rawIdx[i]
          let nv=used[old]
          if(nv<0){nv=order.length;used[old]=nv;order.push(old)}
          remapped[i]=nv
        }
        const remapAcc=(accId,isPos=false)=>{
          const a=doc.accessors[accId],v=doc.bufferViews[a.bufferView]
          const w=widths[a.type],C=ctors[a.componentType]
          const src=new C(bin.buffer,bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),a.count*w)
          const dst=new C(order.length*w)
          for(let i=0;i<order.length;i++){
            const sb=order[i]*w,db=i*w
            for(let k=0;k<w;k++)dst[db+k]=src[sb+k]
          }
          const out=append(dst,a.type,a.componentType,isPos)
          if(a.normalized)doc.accessors[out].normalized=true
          return out
        }
        prim.indices=append(remapped,"SCALAR",5123,true)
        for(const attr of Object.keys(prim.attributes))prim.attributes[attr]=remapAcc(prim.attributes[attr],attr==="POSITION")
        prim.targets=prim.targets.map(t=>{
          const nt={}
          for(const attr of Object.keys(t))nt[attr]=remapAcc(t[attr],attr==="POSITION")
          return nt
        })
      }
      const readIdx=id=>{
        const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
        const C=ctors[a.componentType]
        return new C(bin.buffer,bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),a.count)
      }
      compact(accessory,Array.from(readIdx(accessory.indices)))
      compact(p,Array.from(readIdx(p.indices)))
    }
    return accessory
  }
}
