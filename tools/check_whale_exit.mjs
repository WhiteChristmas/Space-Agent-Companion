// Offline Three.js playback check for the V19 baseline and local V24.58+ candidates.
import assert from "node:assert/strict"
import {AnimationMixer,LoopOnce,Vector3} from "../desktop/node_modules/three/build/three.module.js"
import {loadPlayback} from "./whale_playback.mjs"
import {groundedStudies} from "./whale_mobile.mjs"
import {seatExitSeconds} from "../desktop/whaleBehavior.mjs"

const {scene,animations,json}=await loadPlayback(process.argv[2])
const clip=animations.find(a=>a.name==="sitSeiza")
assert.equal(clip.duration,10)
const mixer=new AnimationMixer(scene)
const action=mixer.clipAction(clip).setLoop(LoopOnce,1)
action.clampWhenFinished=true
const study=json.asset.extras?.remaster
const legacy=study==="Whale portrait study 19"
const layers=legacy?[]:["KneeFold","SeatedDrape"]
if(json.meshes.some(m=>m.extras?.targetNames?.includes("TailLift")))layers.push("TailLift")
const meshes=[]
scene.traverse(obj=>{
  if(!obj.isSkinnedMesh)return
  const key=layers.find(name=>name in (obj.morphTargetDictionary||{}))
  const skirt=legacy?[obj,obj.parent].some(o=>o.name.startsWith("Spring_59_skirt")):key==="SeatedDrape"
  if(key||skirt||obj.name==="Spring_60_whale_tail")meshes.push({obj,key,skirt})
})
assert.ok(meshes.some(m=>m.skirt))
if(!legacy){
  assert.ok(meshes.some(m=>m.key==="KneeFold"))
  assert.equal(meshes.filter(m=>m.key==="SeatedDrape").length,2)
}
assert.equal(meshes.filter(m=>m.obj.name==="Spring_60_whale_tail").length,1)

const v=new Vector3()
function sample(t){
  action.time=t
  mixer.update(0)
  scene.updateMatrixWorld(true)
  return meshes.map(({obj,key})=>{
    const weight=key?obj.morphTargetInfluences[obj.morphTargetDictionary[key]]:0
    const slot=obj.morphTargetDictionary?.ApronEase
    const apron=slot==null?0:obj.morphTargetInfluences[slot]
    if(key!=="KneeFold"){
      const xyz=new Float32Array(obj.geometry.attributes.position.count*3)
      for(let i=0;i<xyz.length;i+=3)obj.getVertexPosition(i/3,v).applyMatrix4(obj.matrixWorld).toArray(xyz,i)
      return {weight,apron,xyz}
    }
    return {weight,apron}
  })
}

function exit(at,fps){
  action.reset().play()
  action.paused=true
  let previous=sample(at)
  const first={skirt:0,tail:0},peak={...first}
  if(json.asset.extras.silhouette)assert.equal(previous.filter(m=>m.apron===1).length,2)
  for(const key of layers)assert.ok(meshes.some((m,i)=>m.key===key&&previous[i].weight>0))
  for(let f=1;f<=Math.ceil(.35*fps);f++){
    const time=seatExitSeconds(at,f/fps)
    const current=sample(time)
    current.forEach(({xyz,weight,apron},i)=>{
      assert.ok(apron>=0&&apron<=previous[i].apron+1e-5,"Reactivated apron while standing up")
      assert.ok(weight>=0&&weight<=previous[i].weight+1e-5,`Reactivated ${meshes[i].key} at ${at}s, ${fps} fps, frame ${f}`)
      if(!xyz)return
      const old=previous[i].xyz,part=meshes[i].skirt?"skirt":"tail"
      for(let j=0;j<xyz.length;j+=3){
        const mm=1000*Math.hypot(xyz[j]-old[j],xyz[j+1]-old[j+1],xyz[j+2]-old[j+2])
        peak[part]=Math.max(peak[part],mm)
      }
      if(f===1)first[part]=peak[part]
    })
    previous=current
    if(time===0||time===10){
      assert.ok(current.every(m=>m.weight===0&&m.apron===0))
      return {at,fps,first,peak}
    }
  }
  assert.fail(`Failed to stand from ${at}s at ${fps} fps`)
}

for(const fps of [30,72]){
  // The first transfer just after sitting can be sharper than at the exact
  // boundary. Check both sides of the mirrored hold.
  const rows=[2.5,2.55,2.75,3,4,5,6,7,7.25,7.45,7.5].map(t=>exit(t,fps))
  console.table(rows.map(({at,first,peak})=>({fps,at,firstSkirtMm:first.skirt,firstTailMm:first.tail,
    peakSkirtMm:peak.skirt,peakTailMm:peak.tail})))
  const settling=rows.filter(r=>r.at<=2.55||r.at>=7.45)
  assert.ok(settling.every(r=>r.first.skirt<2&&r.first.tail<1),"Abrupt interruption while the drape is settling")
  assert.ok(rows.every(r=>r.first.tail<25&&r.first.skirt<5),"Abrupt seated interruption")
  if(legacy||groundedStudies.has(study)){
    const rebalanced=Number(study.split(" ").at(-1))>=46
    const limitMm=rebalanced?(fps===30?176:77):(fps===30?180:78)
    assert.ok(rows.every(r=>Math.max(r.peak.skirt,r.peak.tail)<limitMm),
      `Excessive movement after the first frame at ${fps} fps`)
  }
}
