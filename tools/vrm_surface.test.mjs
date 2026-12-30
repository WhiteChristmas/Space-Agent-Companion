import {test} from "node:test"
import assert from "node:assert/strict"
import {faceTint,irisMask,knitRoughness,footprint} from "./vrm_surface.mjs"

test("cheeks are symmetric and the back of the head stays neutral",()=>{
  const c=faceTint(.055,1.473,.325)
  assert.deepEqual(c,faceTint(-.055,1.473,.325))
  assert.ok(c[0]>c[2]&&c[2]>c[1])
  assert.deepEqual(faceTint(.055,1.473,.22),[255,255,255,255])
  assert.deepEqual(faceTint(0,1.5,.32),[255,255,255,255])
})

test("iris roughness respects triangles sharing a UV bounding box",()=>{
  for(const triangle of [[0,1,2],[0,2,1]]){
    const mask=irisMask(8,[0,0,1,0,0,1,1,1],[...triangle,1,2,3],i=>i<3)
    assert.equal(mask[0],1)
    assert.equal(mask[63],0)
    assert.equal(mask.reduce((a,b)=>a+b),36)
  }
})

test("stocking ribbing stays below the matte cuff",()=>{
  const at=(h,u)=>knitRoughness(1-h/1.04,u)
  assert.ok(at(.36,0)>at(.36,1/168))
  assert.ok(at(.36,0)<at(.65,0)&&at(.65,0)<at(.72,0))
  assert.equal(at(.72,0),at(.72,1/168))
})

test("contact shadow has a transparent perimeter and never drops below ground",()=>{
  const {pos,rgba,indices}=footprint()
  assert.equal(pos.length/3,rgba.length/4)
  assert.ok(indices.every(i=>i>=0&&i<pos.length/3))
  assert.ok(pos.every((v,i)=>i%3!==1||v>=0))
  assert.ok(rgba[3]>0&&rgba[3]<65)
  assert.ok(rgba.slice(-24*4).every((v,i)=>i%4!==3||v===0))
})
