import {rebuildHands} from "./whale_hands.mjs"
import {prepareVrmWhale} from "./prepare_vrm_whale.mjs"
// Prepare locally supplied AI Girls 3D v1.0.0 GLBs or VRM 1.0 DeepSeek-chan. Never download or publish assets.
import {rigWhale} from "./whale_rig.mjs"
import {rigDragon} from "./dragon_rig.mjs"
import {portraitShading} from "./portrait_shading.mjs"
import {applyWhaleClothMaterial} from "./cloth_material.mjs"
import {rebuildWhaleLegs} from "./whale_legs.mjs"
import {addWhaleEyelids} from "./whale_eyelids.mjs"
import {existsSync,readFileSync,writeFileSync} from "node:fs"
import {createHash} from "node:crypto"
import {MeshoptSimplifier as opt} from "../build/portraits/node_modules/meshoptimizer/index.js"

// Keep the spatial app within its existing budget. The high detail desktop
// variant stays under ignored build/ and is tied to its matching mobile GLB.
const desktop=process.argv.includes("--desktop")
const budget=desktop?320000:120000
const sha256=data=>createHash("sha256").update(data).digest("hex")
const sources = {
  deepseek:["whale","97e6f53654606d5b38824957013aef253e5f8092f15ae0a14b740ae3daf367ed"],
  chatgpt:["dragon","c620f232a45d70c91fc7ad0477a0792c6ce82354da9bc78cd0fd894fbc76bf0d"]
}
await opt.ready
for(const [name,[role,hash]] of Object.entries(sources)){
  if(process.argv.includes("--whale")&&role!=="whale")continue
  if(role==="whale"&&!process.argv.includes("--tripo")&&existsSync("build/portraits/DeepSeek-chan.vrm")){
    prepareVrmWhale({desktop})
    continue
  }
  const file=readFileSync("build/portraits/"+name+"-classic.glb")
  if(createHash("sha256").update(file).digest("hex")!==hash)throw Error("Unexpected input: "+name)
  const end=20+file.readUInt32LE(12)
  const doc=JSON.parse(file.toString("utf8",20,end))
  const views=doc.bufferViews
  const array=(i,T=Float32Array)=>new T(file.buffer,file.byteOffset+end+8+views[i].byteOffset,views[i].byteLength/4)
  const pos=array(1), normals=array(2), uv=array(3), faces=array(4,Uint32Array)
  // Normal changes preserve fine relief that UV distance alone cannot see.
  // Both source assets face +X and have a standing height of one unit.
  const attributes=new Float32Array(pos.length/3*5)
  for(let i=0;i<pos.length/3;i++){
    const y=pos[i*3+1],x=pos[i*3],z=pos[i*3+2]
    const face=Math.max(0,1-Math.abs(y-.85)/.14)*Math.max(0,1-Math.abs(z)/.15)*Math.min(1,Math.max(0,x/.07))
    const strength=.22+.62*face
    for(let j=0;j<3;j++)attributes[5*i+j]=normals[3*i+j]*strength
    attributes[5*i+3]=uv[2*i]
    attributes[5*i+4]=uv[2*i+1]
  }
  const simplifyBudget=role==="whale"?budget-7000:budget
  const [indices,err]=opt.simplifyWithAttributes(faces,pos,3,attributes,5,[1,1,1,.4,.4],null,simplifyBudget*3,.03,["RegularizeLight","PreserveFolds"])
  if(indices.length>simplifyBudget*3)throw Error("Triangle budget exceeded: "+indices.length/3)
  const [remap,count]=opt.compactMesh(indices)
  console.log(role,count,"vertices",indices.length/3,"triangles",err)
  const texture=file.subarray(end+8,end+8+views[0].byteLength)
  const buffers=[texture,Buffer.alloc((-texture.length)&3)]
  let offset=texture.length+buffers[1].length
  function store(i,data){
    const bytes=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
    const pad=Buffer.alloc((-bytes.length)&3)
    Object.assign(views[i],{byteOffset:offset,byteLength:bytes.length})
    buffers.push(bytes)
    if(pad.length)buffers.push(pad)
    offset+=bytes.length+pad.length
  }
  function appendView(data,target){
    const view={buffer:0}
    if(target!==undefined)view.target=target
    const idx=views.push(view)-1
    store(idx,data)
    return idx
  }
  let positions, rotatedNormals, uvOut
  for(const [idx,src,size] of [[1,pos,3],[2,normals,3],[3,uv,2]]){
    const out=new Float32Array(count*size)
    const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x)
    for(let i=0;i<remap.length;i++){
      const dest=remap[i]
      if(dest>=count)continue
      for(let j=0;j<size;j++){
        // Both classic meshes face +X. Rotate positions and normals to +Z.
        const v=size===2 || j===1 ? src[i*size+j] : j===0 ? -src[i*size+2] : src[i*size]
        out[dest*size+j]=v
        lo[j]=Math.min(lo[j],v);hi[j]=Math.max(hi[j],v)
      }
    }
    Object.assign(doc.accessors[idx-1],{count,min:lo.slice(0,size),max:hi.slice(0,size)})
    if(idx===1)positions=out
    if(idx===2)rotatedNormals=out
    if(idx===3)uvOut=out
    if(role!=="whale")store(idx,out)
  }
  let handIndices=null, workIndices=indices, stockingIndices=null, eyelidIndices=null, legTags=null
  if(role==="whale"){
    const rebuilt=rebuildHands(rebuildWhaleLegs(positions,rotatedNormals,uvOut,indices),opt,desktop)
    handIndices=rebuilt.handIndices
    const withLids=addWhaleEyelids(rebuilt.positions,rebuilt.normals,rebuilt.uv,rebuilt.legTags)
    positions=withLids.positions
    rotatedNormals=withLids.normals
    uvOut=withLids.uv
    workIndices=rebuilt.indices
    stockingIndices=rebuilt.stockingIndices
    eyelidIndices=withLids.eyelidIndices
    legTags=withLids.legTags
    const vCount=positions.length/3
    for(const [idx,arr,size] of [[1,positions,3],[2,rotatedNormals,3],[3,uvOut,2]]){
      const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x)
      for(let i=0;i<vCount;i++){
        for(let j=0;j<size;j++){
          const v=arr[i*size+j]
          if(v<lo[j])lo[j]=v; if(v>hi[j])hi[j]=v
        }
      }
      Object.assign(doc.accessors[idx-1],{count:vCount,min:lo.slice(0,size),max:hi.slice(0,size)})
      store(idx,arr)
    }
  }
  if(role!=="whale"){
    store(4,indices)
    Object.assign(doc.accessors[3],{count:indices.length,min:[0],max:[count-1]})
  }
  doc.samplers[0]={magFilter:9729,minFilter:9987}
  // Baked diffuse texture: avoid plastic specular highlights in spatial PBR.
  doc.materials[0].pbrMetallicRoughness.roughnessFactor=1
  if(!desktop){
    // Use the painted albedo as fill, not a constant white emission. Keeping
    // part of the diffuse response lets folds still follow the room light.
    const mat=doc.materials[0], pbr=mat.pbrMetallicRoughness
    pbr.baseColorFactor=[.42,.42,.42,1]
    mat.emissiveTexture={index:pbr.baseColorTexture.index}
    mat.emissiveFactor=[.58,.58,.58]
    if(role==="dragon"){
      const colors=portraitShading(positions,rotatedNormals,indices)
      const bufferView=views.length
      views.push({buffer:0,target:34962})
      store(bufferView,colors)
      doc.meshes[0].primitives[0].attributes.COLOR_0=doc.accessors.push({
        bufferView,componentType:5121,normalized:true,count,type:"VEC4"
      })-1
      pbr.baseColorFactor=[.60,.60,.60,1]
      mat.emissiveFactor=[.40,.40,.40]
    }
  }
  const rig=role==="whale"?rigWhale:rigDragon
  const clothMask=rig(doc,positions,workIndices,(data,type,width)=>{
    const bufferView=appendView(data)
    return doc.accessors.push({bufferView,type,count:data.length/width,componentType:data instanceof Uint16Array?5123:5126})-1
  },legTags)
  if(role==="whale"){
    applyWhaleClothMaterial(doc,workIndices,clothMask,desktop,store,appendView,stockingIndices,eyelidIndices,handIndices)
  }
  doc.buffers[0].byteLength=offset
  doc.asset.copyright="AI Girls 3D / ZipZipPipe"+(role==="whale"?" / 上善无形 / CC BY-NC-SA 4.0":" / noncommercial local display")
  doc.asset.extras={source:"https://github.com/dora2114/ai-girls-3d/blob/main/NOTICE.md",change:"mesh simplification, front alignment, skin and animations"}
  const json=Buffer.from(JSON.stringify(doc))
  const padded=Buffer.concat([json,Buffer.alloc((-json.length)&3,32)])
  const header=Buffer.from(new Uint32Array([0x46546c67,2,28+padded.length+offset,padded.length,0x4e4f534a]).buffer)
  const bin=Buffer.from(new Uint32Array([offset,0x004e4942]).buffer)
  const mobilePath="app/src/main/assets/"+role+"-portrait.glb"
  const output=Buffer.concat([header,padded,bin,...buffers])
  if(desktop){
    const path="build/portraits/"+role+"-desktop.glb"
    writeFileSync(path,output)
    writeFileSync(path+".sha256",sha256(readFileSync(mobilePath))+" "+sha256(output))
  }else writeFileSync(mobilePath,output)
}
