// Compare the V30.5 bake against its V30.41 parent in the desktop mixer.
import assert from "node:assert/strict"
import {readFileSync,writeFileSync} from "node:fs"
import {dirname,join} from "node:path"
import {AnimationMixer,LoopOnce,Quaternion,Vector3} from "../desktop/node_modules/three/build/three.module.js"
import {loadPlayback} from "./whale_playback.mjs"

async function sample(file) {
  const daily=JSON.parse(readFileSync(join(dirname(file),"tail-daily.json"),"utf8"))
  const {scene,animations}=await loadPlayback(file)
  const mixer=new AnimationMixer(scene)
  const tip=scene.getObjectByName("DS_whale_tail_05")
  const clips={}
  for(const name of Object.keys(daily)){
    const clip=animations.find(c=>c.name===name)
    const action=mixer.clipAction(clip).setLoop(LoopOnce,1)
    action.clampWhenFinished=true
    action.play()
    action.paused=true
    const points=[]
    let lastRotation,peakDeg=0,peakMm=0,arcMm=0
    for(let i=0;i<=Math.ceil(clip.duration*48);i++){
      action.time=Math.min(i/48,clip.duration)
      mixer.update(0)
      const p=tip.getWorldPosition(new Vector3()).multiplyScalar(1000)
      const q=tip.getWorldQuaternion(new Quaternion())
      if(i){
        const step=p.distanceTo(points.at(-1))
        arcMm+=step
        peakMm=Math.max(peakMm,step)
        peakDeg=Math.max(peakDeg,lastRotation.angleTo(q)*180/Math.PI)
      }
      points.push(p)
      lastRotation=q
    }
    mixer.stopAllAction()
    const xs=points.map(p=>p.x)
    const spanMm=Math.max(...xs)-Math.min(...xs)
    clips[name]={points,stats:{spanMm,arcMm,peakMm,peakDeg},duration:clip.duration}
  }
  return {daily,clips}
}

const [parent,candidate]=process.argv.slice(2)
assert.ok(parent && candidate,"Pass the V30.41 and V30.5 GLBs after checking both with check_whale_tail.py")
const a=await sample(parent),b=await sample(candidate)
assert.equal(Object.keys(a.daily).length,37)
assert.deepEqual(Object.keys(a.daily).sort(),Object.keys(b.daily).sort())
const report={}
for(const name of Object.keys(a.daily)){
  const old=a.clips[name],current=b.clips[name]
  assert.equal(current.duration,old.duration,name)
  assert.equal(a.daily[name].samples,b.daily[name].samples,name)
  // A total count alone would let a new contact replace an old one.
  for(const [part,frames] of Object.entries(b.daily[name].obstacles)){
    const previous=new Set(a.daily[name].obstacles[part])
    for(const t of frames)assert.ok(previous.has(t),[name,part,t].join(" "))
  }
  const delta=old.points.map((p,i)=>p.distanceTo(current.points[i]))
  assert.ok(delta[0]<.01 && delta.at(-1)<.01,name)
  report[name]={before:old.stats,after:current.stats,maxShiftMm:Math.max(...delta)}
}
writeFileSync(join(dirname(candidate),"tail-swing.json"),JSON.stringify(report,null,2)+"\n")
for(const metric of ["spanMm","arcMm","peakMm","peakDeg"]){
  const ratios=Object.values(report).map(row=>row.after[metric]/row.before[metric])
  console.log(metric,"relative to parent",Math.min(...ratios),Math.max(...ratios))
}
