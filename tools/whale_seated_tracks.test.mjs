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
