// Procedural woven cotton-twill cloth material and shared-vertex primitive split
// for the whale maid dress, apron, and radial skirt.
import {deflateSync} from "node:zlib"

const CRC_TABLE=Uint32Array.from({length:256},(_,i)=>{
  let c=i
  for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1)
  return c>>>0
})

function crc32(buf){
  let c=0xffffffff
  for(let i=0;i<buf.length;i++)c=CRC_TABLE[(c^buf[i])&0xff]^(c>>>8)
  return (c^0xffffffff)>>>0
}

function pngChunk(type,data){
  const len=Buffer.alloc(4)
  len.writeUInt32BE(data.length,0)
  const tag=Buffer.from(type,"ascii")
  const crc=Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([tag,data])),0)
  return Buffer.concat([len,tag,data,crc])
}

function buildTwillNormalPng(size=128){
  // Seamless 2/2 cotton twill weave height field (16 threads per tile, 8px each).
  const cell=8
  const height=new Float32Array(size*size)
  for(let y=0;y<size;y++){
    const iy=Math.floor(y/cell)
    const fy=(y%cell+.5)/cell
    const weftCrown=Math.sin(Math.PI*fy)
    for(let x=0;x<size;x++){
      const ix=Math.floor(x/cell)
      const fx=(x%cell+.5)/cell
      const warpCrown=Math.sin(Math.PI*fx)
      const phase=(ix+iy)&3
      // Smooth 2-over-2 diagonal twill transition plus subtle fiber micro-grain.
      const overWarp=phase<2?1:0
      const base=overWarp?(0.34+0.66*warpCrown):(0.26+0.52*weftCrown)
      const cross=(overWarp?weftCrown:warpCrown)*0.18
      const grain=0.04*Math.sin(2*Math.PI*(x*3+y*5)/size)*Math.cos(2*Math.PI*(y*7-x*2)/size)
      height[y*size+x]=base+cross+grain
    }
  }
  const stride=1+size*3
  const raw=Buffer.alloc(stride*size)
  const strength=0.95
  for(let y=0;y<size;y++){
    const row=y*stride
    raw[row]=0 // filter: None
    const ym=(y-1+size)%size,yp=(y+1)%size
    for(let x=0;x<size;x++){
      const xm=(x-1+size)%size,xp=(x+1)%size
      const dx=(height[y*size+xp]-height[y*size+xm])*strength
      const dy=(height[yp*size+x]-height[ym*size+x])*strength
      const inv=1/Math.hypot(dx,dy,1)
      const nx=-dx*inv,ny=-dy*inv,nz=inv
      const k=row+1+x*3
      raw[k]=Math.max(0,Math.min(255,Math.round(128+nx*127)))
      raw[k+1]=Math.max(0,Math.min(255,Math.round(128+ny*127)))
      raw[k+2]=Math.max(0,Math.min(255,Math.round(128+nz*127)))
    }
  }
  const ihdr=Buffer.alloc(13)
  ihdr.writeUInt32BE(size,0)
  ihdr.writeUInt32BE(size,4)
  ihdr[8]=8 // bit depth
  ihdr[9]=2 // RGB
  ihdr[10]=0
  ihdr[11]=0
  ihdr[12]=0
  return Buffer.concat([
    Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),
    pngChunk("IHDR",ihdr),
    pngChunk("IDAT",deflateSync(raw,{level:9})),
    pngChunk("IEND",Buffer.alloc(0)),
  ])
}

export function buildLegAtlas(size=256){
  // Silky ivory-white knit base (246, 247, 252) with subtle +/-2 vertical rib.
  const stride=1+size*3
  const raw=Buffer.alloc(stride*size)
  for(let y=0;y<size;y++){
    const row=y*stride
    raw[row]=0
    for(let x=0;x<size;x++){
      const rib=Math.round(2*Math.sin(2*Math.PI*x/4))
      const micro=((x+y)&1)?0:1
      const k=row+1+x*3
      // The opaque underlayer shares the leg atlas and skinning, so it
      // follows the thighs without a second coplanar surface.
      const v=y/(size-1)
      const vBrief=.815+.055*(x/(size-1))
      if(v>.950){
        const shade=Math.round(8*Math.pow(2*x/(size-1)-1,2)+10*Math.pow((v-.950)/.05,2))
        raw[k]=252-shade
        raw[k+1]=224-shade
        raw[k+2]=222-shade
        continue
      }
      if(v>vBrief){
        const rib1=Math.round(Math.sin(2*Math.PI*x/4))
        const lace=v<vBrief+.016
        const waist=v>.938
        if(lace){
          const scallop=((x&7)<4)?1:0
          raw[k]=Math.min(255,(scallop?236:246)+rib1)
          raw[k+1]=Math.min(255,(scallop?240:248)+rib1)
          raw[k+2]=Math.min(255,(scallop?252:255))
        }else if(waist){
          raw[k]=Math.min(255,238+rib1)
          raw[k+1]=Math.min(255,241+rib1)
          raw[k+2]=Math.min(255,252+rib1)
        }else{
          raw[k]=Math.max(0,Math.min(255,249+rib1))
          raw[k+1]=Math.max(0,Math.min(255,250+rib1))
          raw[k+2]=Math.max(0,Math.min(255,254))
        }
        continue
      }
      // Atlas V=.625 is y=.314, above the knee hinge at .255.
      if(v>.625){
        const shade=Math.round(9*Math.pow(2*x/(size-1)-1,2)+12*Math.pow((v-.625)/.145,2))
        raw[k]=252-shade
        raw[k+1]=224-shade
        raw[k+2]=222-shade
        continue
      }
      if(v>.596){
        const edge=v>.618||v<.602
        raw[k]=(edge?214:251)+rib
        raw[k+1]=(edge?218:251)+rib
        raw[k+2]=(edge?238:253)+rib
        continue
      }
      raw[k]=Math.max(0,Math.min(255,246+rib-micro))
      raw[k+1]=Math.max(0,Math.min(255,247+rib-micro))
      raw[k+2]=Math.max(0,Math.min(255,252+rib))
    }
  }
  const ihdr=Buffer.alloc(13)
  ihdr.writeUInt32BE(size,0)
  ihdr.writeUInt32BE(size,4)
  ihdr[8]=8; ihdr[9]=2; ihdr[10]=0; ihdr[11]=0; ihdr[12]=0
  return Buffer.concat([
    Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),
    pngChunk("IHDR",ihdr),
    pngChunk("IDAT",deflateSync(raw,{level:9})),
    pngChunk("IEND",Buffer.alloc(0)),
  ])
}

function buildSkinPng(size=64,hand=false){
  // Porcelain anime skin gradient matching sampled NoseBridge/CheekL RGB(244,224,226)->(238,212,216),
  // with a crisp tapered dark-navy eyelash line RGB(30,41,71) along the bottom rim (v = 0.80..1.0).
  const stride=1+size*3
  const raw=Buffer.alloc(stride*size)
  for(let y=0;y<size;y++){
    const v=y/(size-1)
    const row=y*stride
    raw[row]=0
    const skinR=hand?255-32*v:244+(238-244)*v
    const skinG=hand?243-65*v:224+(212-224)*v
    const skinB=hand?241-57*v:226+(216-226)*v
    for(let x=0;x<size;x++){
      const u=x/(size-1)
      const edgeTaper=Math.sin(Math.PI*Math.min(1,Math.max(0,u)))
      const lashThickness=.13+.09*Math.pow(edgeTaper,.65)
      const lashStart=1-lashThickness
      const d=(v-lashStart)/.05
      const lashAlpha=hand?0:Math.max(0,Math.min(1,d))*Math.pow(edgeTaper,.25)
      const k=row+1+x*3
      if(hand){
        const nail=Math.max(0,Math.min(1,(u-.63)/.22))
        raw[k]=Math.round(skinR*(1-nail)+249*nail)
        raw[k+1]=Math.round(skinG*(1-nail)+183*nail)
        raw[k+2]=Math.round(skinB*(1-nail)+191*nail)
        continue
      }
      raw[k]=Math.round(skinR*(1-lashAlpha)+30*lashAlpha)
      raw[k+1]=Math.round(skinG*(1-lashAlpha)+41*lashAlpha)
      raw[k+2]=Math.round(skinB*(1-lashAlpha)+71*lashAlpha)
    }
  }
  const ihdr=Buffer.alloc(13)
  ihdr.writeUInt32BE(size,0)
  ihdr.writeUInt32BE(size,4)
  ihdr[8]=8; ihdr[9]=2; ihdr[10]=0; ihdr[11]=0; ihdr[12]=0
  return Buffer.concat([
    Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),
    pngChunk("IHDR",ihdr),
    pngChunk("IDAT",deflateSync(raw,{level:9})),
    pngChunk("IEND",Buffer.alloc(0)),
  ])
}

export function applyWhaleClothMaterial(doc,indices,clothMask,desktop,store,appendView,stockingIndices=null,eyelidIndices=null,handIndices=null){
  const body=[],cloth=[]
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2]
    const target=(clothMask[a]+clothMask[b]+clothMask[c])>=2?cloth:body
    target.push(a,b,c)
  }
  const bodyIdx=Uint32Array.from(body)
  const clothIdx=Uint32Array.from(cloth)
  if(!clothIdx.length)throw Error("No cloth triangles selected for WhaleCloth material")

  const minMax=arr=>{
    let lo=Infinity,hi=-Infinity
    for(let i=0;i<arr.length;i++){const v=arr[i];if(v<lo)lo=v;if(v>hi)hi=v}
    return {min:[lo],max:[hi]}
  }

  // Reuse existing body index bufferView/accessor (view 4, accessor 3).
  store(4,bodyIdx)
  Object.assign(doc.accessors[3],{count:bodyIdx.length,...minMax(bodyIdx)})

  // New cloth index accessor sharing vertex attribute accessors with primitives[0].
  const clothIdxView=appendView(clothIdx,34963)
  const clothIdxAccessor=doc.accessors.push({
    bufferView:clothIdxView,
    componentType:5125,
    count:clothIdx.length,
    type:"SCALAR",
    ...minMax(clothIdx),
  })-1

  // Ensure repeat wrapping on the shared sampler for the tileable weave map.
  doc.samplers[0]={magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}

  const mat={
    name:"WhaleCloth",
    doubleSided:true,
    pbrMetallicRoughness:{
      baseColorTexture:{index:0},
      metallicFactor:0,
      roughnessFactor:1,
      baseColorFactor:desktop?[1,1,1,1]:[.42,.42,.42,1],
    },
  }
  let normalBytes=0
  if(desktop){
    // Embed seamless 128x128 RGB twill normal map PNG and sheen only for desktop Three.js;
    // PICO OS 6.3.3 ignores KHR_texture_transform on normalTexture and over-brightens sheen.
    const png=buildTwillNormalPng(128)
    normalBytes=png.length
    const pngView=appendView(png)
    const imgIdx=doc.images.push({
      name:"whale-cloth-weave-normal.png",
      bufferView:pngView,
      mimeType:"image/png",
    })-1
    const normalTexIdx=doc.textures.push({sampler:0,source:imgIdx})-1
    mat.normalTexture={
      index:normalTexIdx,
      scale:.42,
      extensions:{
        KHR_texture_transform:{scale:[20,20]},
      },
    }
    mat.extensions={
      KHR_materials_sheen:{
        sheenColorFactor:[.34,.38,.52],
        sheenRoughnessFactor:.72,
      },
    }
    const used=new Set(doc.extensionsUsed||[])
    used.add("KHR_materials_sheen")
    used.add("KHR_texture_transform")
    doc.extensionsUsed=[...used]
  }else{
    mat.emissiveTexture={index:0}
    mat.emissiveFactor=[.58,.58,.58]
  }
  const matIdx=doc.materials.push(mat)-1

  const basePrim=doc.meshes[0].primitives[0]
  doc.meshes[0].primitives.push({
    attributes:{...basePrim.attributes},
    indices:clothIdxAccessor,
    material:matIdx,
  })

  let stockTris=0
  if(stockingIndices&&stockingIndices.length){
    const stockIdxView=appendView(stockingIndices,34963)
    const stockIdxAccessor=doc.accessors.push({
      bufferView:stockIdxView,
      componentType:5125,
      count:stockingIndices.length,
      type:"SCALAR",
      ...minMax(stockingIndices),
    })-1
    const stockPng=buildLegAtlas()
    const stockPngView=appendView(stockPng)
    const stockImgIdx=doc.images.push({
      name:"whale-over-knee-socks.png",
      bufferView:stockPngView,
      mimeType:"image/png",
    })-1
    const stockSampler=doc.samplers.push({magFilter:9729,minFilter:9987,wrapS:33071,wrapT:33071})-1
    const stockTexIdx=doc.textures.push({sampler:stockSampler,source:stockImgIdx})-1
    const stockMat={
      name:"WhaleStocking",
      doubleSided:false,
      pbrMetallicRoughness:{
        baseColorTexture:{index:stockTexIdx},
        metallicFactor:0,
        roughnessFactor:desktop?.72:.85,
        baseColorFactor:desktop?[1,1,1,1]:[.44,.44,.44,1],
      },
    }
    if(desktop){
      stockMat.extensions={
        KHR_materials_sheen:{
          sheenColorFactor:[.90,.92,1],
          sheenRoughnessFactor:.45,
        },
      }
    }else{
      stockMat.emissiveTexture={index:stockTexIdx}
      stockMat.emissiveFactor=[.56,.56,.56]
    }
    const stockMatIdx=doc.materials.push(stockMat)-1
    doc.meshes[0].primitives.push({
      attributes:{...basePrim.attributes},
      indices:stockIdxAccessor,
      material:stockMatIdx,
    })
    stockTris=stockingIndices.length/3
  }

  let lidTris=0
  if(eyelidIndices&&eyelidIndices.length){
    const lidIdxView=appendView(eyelidIndices,34963)
    const lidIdxAccessor=doc.accessors.push({
      bufferView:lidIdxView,
      componentType:5125,
      count:eyelidIndices.length,
      type:"SCALAR",
      ...minMax(eyelidIndices),
    })-1
    const lidPng=buildSkinPng(64)
    const lidPngView=appendView(lidPng)
    const lidImgIdx=doc.images.push({
      name:"whale-eyelid.png",
      bufferView:lidPngView,
      mimeType:"image/png",
    })-1
    const lidSampler=doc.samplers.push({magFilter:9729,minFilter:9987,wrapS:33071,wrapT:33071})-1
    const lidTexIdx=doc.textures.push({sampler:lidSampler,source:lidImgIdx})-1
    const lidMat={
      name:"WhaleEyelid",
      doubleSided:true,
      pbrMetallicRoughness:{
        baseColorTexture:{index:lidTexIdx},
        metallicFactor:0,
        roughnessFactor:1,
        baseColorFactor:desktop?[1,1,1,1]:[.42,.42,.42,1],
      },
    }
    if(!desktop){
      lidMat.emissiveTexture={index:lidTexIdx}
      lidMat.emissiveFactor=[.58,.58,.58]
    }
    const lidMatIdx=doc.materials.push(lidMat)-1
    doc.meshes[0].primitives.push({
      attributes:{...basePrim.attributes},
      indices:lidIdxAccessor,
      material:lidMatIdx,
    })
    lidTris=eyelidIndices.length/3
  }

  if(handIndices){
    const indices=doc.accessors.push({bufferView:appendView(handIndices,34963),componentType:5125,
      type:"SCALAR",count:handIndices.length,...minMax(handIndices)})-1
    const source=doc.images.push({name:"whale-hand.png",bufferView:appendView(buildSkinPng(64,true)),mimeType:"image/png"})-1
    const index=doc.textures.push({source})-1
    const skin={name:"WhaleHand",pbrMetallicRoughness:{baseColorTexture:{index},metallicFactor:0,roughnessFactor:.86}}
    if(!desktop){
      skin.pbrMetallicRoughness.baseColorFactor=[.42,.42,.42,1]
      skin.emissiveTexture={index}
      skin.emissiveFactor=[.58,.58,.58]
    }
    const material=doc.materials.push(skin)-1
    doc.meshes[0].primitives.push({attributes:{...basePrim.attributes},indices,material})
  }
  console.log("whale cloth split:",bodyIdx.length/3,"body tris,",clothIdx.length/3,"cloth tris,",stockTris,"stocking tris,",lidTris,"eyelid tris, normal PNG",normalBytes,"bytes")
}
