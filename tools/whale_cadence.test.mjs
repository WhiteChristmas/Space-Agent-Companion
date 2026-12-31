import assert from "node:assert/strict"
import test from "node:test"
import {conversationOffsets} from "./whale_cadence.mjs"

for(const [name,seconds] of [["idle",3.6],["listen",2.6],["talk",1.6]]){
  test(name+" keeps joint angles and velocity continuous at the loop",()=>{
    const pose=u=>conversationOffsets(name,u,seconds)
    const h=.00001,first=pose(0),next=pose(h),prev=pose(1-h),last=pose(1)
    for(const joint of Object.keys(first))for(let i=0;i<3;i++){
      assert.ok(Math.abs(first[joint][i]-last[joint][i])<1e-8,joint)
      const change=next[joint][i]-first[joint][i]-(last[joint][i]-prev[joint][i])
      assert.ok(Math.abs(change)/(h*seconds)<.01,joint)
    }
    for(const joint of ["handL","handR","neck"]){
      const values=Array.from({length:41},(_,i)=>pose(i/40)[joint])
      assert.ok([0,1,2].some(k=>Math.max(...values.map(v=>v[k]))-Math.min(...values.map(v=>v[k]))>.5),joint)
    }
    assert.equal(first.hips,undefined)
  })
}

test("talk leads with the upper arm and follows through at the wrist",()=>{
  const poses=Array.from({length:160},(_,i)=>conversationOffsets("talk",i/160,1.6))
  for(const side of ["L","R"]){
    const peak=(bone,sign)=>{
      const values=poses.map(p=>sign*p[bone+side][0])
      return values.indexOf(Math.max(...values))*10
    }
    const sign=side==="L"?1:-1
    const arm=peak("uArm",sign),elbow=peak("lArm",-sign),wrist=peak("hand",-sign)
    assert.equal(elbow-arm,70)
    assert.equal(wrist-elbow,80)
  }
})
