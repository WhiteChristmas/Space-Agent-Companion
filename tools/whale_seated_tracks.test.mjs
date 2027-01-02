import test from "node:test"
import assert from "node:assert/strict"
import {skirtWeights} from "./whale_seated_tracks.mjs"

const names=["SeatedDrape","ApronEase"]
const drape=[0,0,0,1,0,0,0]
const apron=[0,.5,1,1,1,.5,0]
function interleave(a,b){
  return new Float32Array(a.flatMap((v,i)=>[v,b[i]]))
}

test("previous single-channel skirts still expose just knee support",()=>{
  assert.deepEqual(skirtWeights(["SeatedDrape"],drape,7),{drape,apron:undefined})
})

test("the apron unfolds first and returns to its short shape last",()=>{
  const curves=skirtWeights(names,interleave(drape,apron),7)
  assert.deepEqual([...curves.drape],drape)
  assert.deepEqual([...curves.apron],apron)
})

test("reject swapped, truncated or incorrectly timed clothing tracks",()=>{
  const data=interleave(drape,apron)
  assert.throws(()=>skirtWeights([...names].reverse(),data,7))
  assert.throws(()=>skirtWeights(names,data.subarray(1),7))
  assert.throws(()=>skirtWeights(names,interleave(apron,drape),7))
  assert.throws(()=>skirtWeights(names,interleave(drape,drape),7))
  for(const invalid of [
    [0,0,1,1,1,.5,0], [0,.8,.7,1,.7,.8,0], [0,-.5,1,1,1,-.5,0],
    [0,.5,1,NaN,1,.5,0], [.1,.5,1,1,1,.5,.1], [0,.5,1,1.2,1,.5,0]
  ])assert.throws(()=>skirtWeights(names,interleave(drape,invalid),7))
})

const current=[...names,"GreetingFold"]
const lift=[0,0,.46,1,.78,.32,0]
const packed=lift.flatMap((w,i)=>[drape[i],apron[i],0])
const held=lift.flatMap(w=>[0,0,w])

test("the greeting may lag during release without activating seated shapes",()=>{
  const curves=skirtWeights(current,held,7,"tailGreeting")
  assert.deepEqual(curves,{gather:lift})
  assert.deepEqual(skirtWeights(current,packed,7),{drape,apron})
})

test("greeting and seated tracks cannot bleed into one another",()=>{
  const check=data=>skirtWeights(current,data,7,"tailGreeting")
  for(const index of [0,1,2,6,11,14,20]){
    const invalid=held.slice()
    invalid[index]=index===11?.65:index===14?.1:.21
    assert.throws(()=>check(invalid))
  }
  assert.throws(()=>skirtWeights(current,held,7))
  assert.throws(()=>skirtWeights(current,held,7,"wave"))
  assert.throws(()=>check(packed))
  assert.throws(()=>check(held.slice(1)))
  assert.throws(()=>check(held.map(x=>x===1?NaN:x)))
  assert.throws(()=>skirtWeights(current,packed.map((w,i)=>i===8?.01:w),7))
})
