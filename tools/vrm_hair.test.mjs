import assert from "node:assert/strict"
import test from "node:test"
import {refineLocks, packVrm} from "./vrm_hair.mjs"
import {irisColor} from "./vrm_surface.mjs"

function square(){
  return {
    POSITION:[0,0,0,.02,0,0,.02,.02,0,0,.02,0],
    NORMAL:[-.28,0,.96,0,0,1,.28,0,.96,0,0,1],
    TEXCOORD_0:[0,0,1,0,1,1,0,1],COLOR_0:Array(16).fill(255),
    JOINTS_0:[1,0,0,0,1,0,0,0,2,0,0,0,2,0,0,0],
    WEIGHTS_0:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],
  }
}
test("adjacent triangles share one smooth midpoint, including UVs and skin weights",()=>{
  const a=square(),out=refineLocks(a,[0,1,2,0,2,3],1)
  assert.equal(out.length,12)
  assert.equal(out.filter(i=>i===4).length,4)
  assert.deepEqual(a.TEXCOORD_0.slice(-2),[.5,.5])
  assert.deepEqual(a.WEIGHTS_0.slice(-4),[.5,.5,0,0])
  assert.deepEqual(a.JOINTS_0.slice(-4),[1,2,0,0])
  assert.ok(a.POSITION.at(-1)>0&&a.POSITION.at(-1)<=.0012)
  assert.deepEqual(a.NORMAL.slice(-3),[0,0,1])
  for(let i=0;i<out.length;i+=3){
    const [x,y,z]=out.slice(i,i+3).map(k=>a.TEXCOORD_0.slice(2*k,2*k+2))
    assert.ok((y[0]-x[0])*(z[1]-x[1])>(z[0]-x[0])*(y[1]-x[1]))
  }
})
test("open edges and multi-joint seams retain the original topology",()=>{
  assert.deepEqual(refineLocks(square(),[0,1,2],8),[0,1,2])
  const a=square(),indices=[0,1,2,0,2,3]
  a.JOINTS_0.splice(0,4,1,3,4,5)
  a.WEIGHTS_0.splice(0,4,.25,.25,.25,.25)
  assert.deepEqual(refineLocks(a,indices,8),indices)
  assert.deepEqual(refineLocks(square(),indices,0),indices)
})
test("packed VRM removes orphan streams without duplicating shared animation data",()=>{
  const doc={buffers:[{}],bufferViews:[0,4,8].map(byteOffset=>({buffer:0,byteOffset,byteLength:2})),
    accessors:[{bufferView:0},{bufferView:1}],images:[{bufferView:2}],
    meshes:[{primitives:[{indices:1,attributes:{POSITION:1},targets:[{POSITION:1}]}]}],
    skins:[],animations:[{samplers:[{input:1,output:1}]}]}
  const output=packVrm(doc,Buffer.from([9,9,0,0,2,3,0,0,4,5]))
  assert.deepEqual([...output],[2,3,0,0,4,5,0,0])
  assert.equal(doc.images[0].bufferView,1)
  assert.equal(doc.meshes[0].primitives[0].targets[0].POSITION,0)
  assert.equal(doc.animations[0].samplers[0].output,0)
  assert.equal(doc.buffers[0].byteLength,8)
})
test("iris shading retains a dark pupil, limbal ring and visible glint",()=>{
  const blue=(x,y)=>irisColor(x,y)[2]
  assert.ok(blue(0,.68)>blue(0,0)+100)
  assert.ok(blue(0,.68)>blue(0,.99)+100)
  assert.ok(blue(0,.68)>blue(0,-.68))
  assert.ok(irisColor(-.33,-.245).every(c=>c>240))
})
