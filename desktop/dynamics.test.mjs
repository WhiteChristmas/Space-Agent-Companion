import test from "node:test"
import assert from "node:assert/strict"
import {Object3D,Vector3} from "three"
import {SecondaryPoint,WhaleDynamics} from "./dynamics.mjs"

test("hair and cloth respond to a moving limb and damp after release",()=>{
  for(const hair of [true,false])for(const rate of [30,60,90,120]){
    const p=new SecondaryPoint(new Object3D(),hair)
    const limb={start:new Vector3(),axis:new Vector3(0,1,0),radius:.07}
    const anchor=new Vector3(hair ? .068 : .11,.5,0)
    assert.ok(Math.abs(p.step(anchor,1/rate,[limb]).x-.01)<1e-6)
    limb.start.x=-.5
    for(let i=0;i<2*rate;i++)p.step(anchor,1/rate,[limb])
    assert.ok(p.step(anchor,1/rate,[limb]).length()<.0001)
    assert.equal(p.step(new Vector3(),.5,[limb]).length(),0)
  }
})

test("interrupted clips preserve motion without baking residuals into the next pose",()=>{
  const root=new Object3D(),hips=new Object3D(),arm=new Object3D()
  root.add(hips)
  hips.add(arm)
  const body=new WhaleDynamics(new Map([["hips",hips],["upper_arm.L",arm]]))
  body.step(.016,"idle")
  arm.rotation.x=1
  body.step(.016,"wave")
  assert.ok(arm.rotation.x>0&&arm.rotation.x<.2)
  body.restore()
  assert.ok(Math.abs(arm.rotation.x-1)<1e-6)
  arm.rotation.x=0
  body.step(.016,"talk")
  assert.ok(Math.abs(arm.rotation.x)<.4)
  for(let i=0;i<30;i++){
    body.restore()
    body.step(.016,"talk")
  }
  assert.ok(Math.abs(arm.rotation.x)<1e-6)
})
