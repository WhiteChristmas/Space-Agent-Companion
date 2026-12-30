import {test} from "node:test"
import assert from "node:assert/strict"
import {hitsHem,HemSpring} from "./hem.mjs"

test("hem hitbox avoids torso and feet",()=>{
  assert.ok(hitsHem(.13,.31))
  assert.ok(!hitsHem(.23,.31))
  assert.ok(!hitsHem(0,.1))
  assert.ok(!hitsHem(0,.4))
})
test("cloth pull stays bounded and settles on release",()=>{
  for(const fps of [15,30,60,90]){
    const spring=new HemSpring()
    spring.pull(-1,-1)
    spring.pull(NaN,1)
    for(let i=0;i<fps;i++)spring.step(1/fps)
    assert.ok(spring.lift>.99&&spring.side<-.99)
    spring.release()
    for(let i=0;i<fps*2;i++){
      spring.step(1/fps)
      assert.ok(spring.lift>=0&&spring.lift<=1&&Math.abs(spring.side)<=1)
    }
    assert.ok(spring.lift<.001&&Math.abs(spring.side)<.001)
  }
})
