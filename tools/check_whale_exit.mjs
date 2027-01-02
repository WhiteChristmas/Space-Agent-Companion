// Offline Three.js playback check for local V24.58+ candidates. No renderer or textures required.
import assert from "node:assert/strict"
import fs from "node:fs"
import {AnimationMixer,LoopOnce,Vector3} from "../desktop/node_modules/three/build/three.module.js"
import {GLTFLoader} from "../desktop/node_modules/three/examples/jsm/loaders/GLTFLoader.js"
import {seatExitSeconds} from "../desktop/whaleBehavior.mjs"

const glb=fs.readFileSync(process.argv[2])
const end=20+glb.readUInt32LE(12)
const json=JSON.parse(glb.toString("utf8",20,end))
assert.ok(json.buffers.length===1&&!json.buffers[0].uri)
delete json.images
delete json.textures
delete json.materials
for(const mesh of json.meshes)for(const p of mesh.primitives)delete p.material
const header=Buffer.from(JSON.stringify(json))
assert.ok(header.length<=end-20)
glb.fill(32,20,end)
header.copy(glb,20)
const {scene,animations}=await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.length),"")
const clip=animations.find(a=>a.name==="sitSeiza")
assert.equal(clip.duration,10)
const mixer=new AnimationMixer(scene)
const action=mixer.clipAction(clip).setLoop(LoopOnce,1)
action.clampWhenFinished=true
const layers=["KneeFold","SeatedDrape"]
if(json.meshes.some(m=>m.extras?.targetNames?.includes("TailLift")))layers.push("TailLift")
const meshes=[]
scene.traverse(obj=>{
  if(!obj.isSkinnedMesh)return
  const key=layers.find(name=>name in (obj.morphTargetDictionary||{}))
  if(key||obj.name==="Spring_60_whale_tail")meshes.push({obj,key})
})
assert.ok(meshes.some(m=>m.key==="KneeFold"))
assert.equal(meshes.filter(m=>m.key==="SeatedDrape").length,2)
assert.equal(meshes.filter(m=>m.obj.name==="Spring_60_whale_tail").length,1)

const v=new Vector3()
function sample(t){
  action.time=t
  mixer.update(0)
  scene.updateMatrixWorld(true)
  return meshes.map(({obj,key})=>{
    const weight=key?obj.morphTargetInfluences[obj.morphTargetDictionary[key]]:0
    if(key!=="KneeFold"){
      const xyz=new Float32Array(obj.geometry.attributes.position.count*3)
      for(let i=0;i<xyz.length;i+=3)obj.getVertexPosition(i/3,v).applyMatrix4(obj.matrixWorld).toArray(xyz,i)
      return {weight,xyz}
    }
    return {weight}
  })
}

function exit(at,fps){
  action.reset().play()
  action.paused=true
  let previous=sample(at)
  const first={skirt:0,tail:0},peak={...first}
  for(const key of layers)assert.ok(meshes.some((m,i)=>m.key===key&&previous[i].weight>0))
  for(let f=1;f<=Math.ceil(.35*fps);f++){
    const time=seatExitSeconds(at,f/fps)
    const current=sample(time)
    current.forEach(({xyz,weight},i)=>{
      assert.ok(weight>=0&&weight<=previous[i].weight+1e-5,`Reactivated ${meshes[i].key} at ${at}s, ${fps} fps, frame ${f}`)
      if(!xyz)return
      const old=previous[i].xyz,part=meshes[i].key==="SeatedDrape"?"skirt":"tail"
      for(let j=0;j<xyz.length;j+=3){
        const mm=1000*Math.hypot(xyz[j]-old[j],xyz[j+1]-old[j+1],xyz[j+2]-old[j+2])
        peak[part]=Math.max(peak[part],mm)
      }
      if(f===1)first[part]=peak[part]
    })
    previous=current
    if(time===0||time===10){
      assert.ok(current.every(m=>m.weight===0))
      return {at,fps,first,peak}
    }
  }
  assert.fail(`Failed to stand from ${at}s at ${fps} fps`)
}

for(const fps of [30,72]){
  const rows=[2.5,3,4,5,6,7.5].map(t=>exit(t,fps))
  console.table(rows.map(({at,first,peak})=>({fps,at,firstSkirtMm:first.skirt,firstTailMm:first.tail,
    peakSkirtMm:peak.skirt,peakTailMm:peak.tail})))
  assert.ok(rows[0].first.skirt<3&&rows[0].first.tail<2,"Abrupt interruption while the drape is settling")
  assert.ok(rows.every(r=>r.first.tail<25&&r.first.skirt<5),"Abrupt seated interruption")
}
