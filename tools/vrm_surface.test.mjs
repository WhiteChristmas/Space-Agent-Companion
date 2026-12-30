import {test} from "node:test"
import assert from "node:assert/strict"
import {inflateSync} from "node:zlib"
import {buildLegBriefsPng} from "./prepare_vrm_whale.mjs"
import {conversationFace,groundShadow,hairOcclusion,faceTint,irisMask,knitRoughness,footprint} from "./vrm_surface.mjs"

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

test("only nearby hair above the surface casts a soft shadow",()=>{
  const sample=hairOcclusion([{pos:[-.01,-.01,.01, .01,-.01,.01, 0,.02,.01],indices:[0,1,2]}])
  const shade=sample(0,0,0,0,0,1)
  assert.ok(shade>0&&shade<1)
  assert.equal(sample(0,0,0,0,0,-1),0)
  assert.equal(sample(0,0,-.05,0,0,1),0)
  assert.equal(sample(0,0,.01,0,0,1),0)
})

test("ribbon stays on the front panel and clear of the cuff",()=>{
  const png=buildLegBriefsPng()
  const raw=inflateSync(png.subarray(41,41+png.readUInt32BE(33)))
  function rgb(x,y,back=false){
    const col=Math.round(((back ? .52 : .02)+.46*x/.165)*1023)
    const off=Math.round((1-y/1.04)*1023)*3073+1+col*3
    return [...raw.subarray(off,off+3)]
  }
  const [r,g,b]=rgb(.016,.966)
  assert.ok(b>g&&g>r&&b-r>60)
  assert.ok(rgb(.016,.966,true).every(c=>c>230))
  assert.deepEqual(rgb(.016,.50),rgb(.016,.50,true))
  assert.ok(rgb(0,.962)[0]>245)
})

test("conversation expressions loop, preserve live channels and have distinct rhythms",()=>{
  const curves=new Set()
  for(const clip of ["listen","think","talk","chat","explain"]){
    const frames=Array.from({length:101},(_,i)=>conversationFace(clip,i/100))
    assert.deepEqual(frames[0],frames.at(-1))
    for(const frame of frames)for(const [key,value] of Object.entries(frame)){
      assert.match(key,/^EA_(brow_\w+|happy_mouth|happy_eye|relaxed_eye)$/)
      assert.ok(value>=0&&value<.47)
    }
    curves.add(JSON.stringify(frames.map(f=>f.EA_happy_mouth)))
  }
  assert.equal(curves.size,5)
  assert.equal(conversationFace("yawn",.5),undefined)
})

test("shadow stays grounded and expands around the feet on settling",()=>{
  const rest=groundShadow([0,0,0])
  assert.deepEqual(rest,{scale:[1,1,1],translation:[0,0,0]})
  const seat=groundShadow([0,-.5,-.04],1)
  const hop=groundShadow([0,.14,0])
  assert.ok(seat.scale[0]>hop.scale[0]&&hop.scale[0]>1)
  assert.equal(seat.translation[1],0)
  assert.equal(hop.translation[1],0)
  assert.ok(Math.abs(.264*seat.scale[2]+seat.translation[2]-.238)<1e-6)
})
