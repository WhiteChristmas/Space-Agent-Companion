import {test} from "node:test"
import assert from "node:assert/strict"
import {hitsHem,HemSpring,canPullHem,vrmHemJoints} from "./hem.mjs"

test("hem hitbox covers full skirt and avoids torso and feet",()=>{
  assert.ok(hitsHem(.13,.31))
  assert.ok(hitsHem(0,.12))
  assert.ok(hitsHem(.24,.38))
  assert.ok(!hitsHem(.30,.31))
  assert.ok(!hitsHem(0,.04))
  assert.ok(!hitsHem(0,.44))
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

test("overhead poses own both arms and clear the previous drag",()=>{
  for(const clip of ["wave","hello","cheer","stretch","puzzle"]){
    assert.equal(canPullHem(clip,true),false)
    assert.equal(canPullHem(clip,false),true)
  }
  for(const clip of [null,"sitSeiza","jump","bow"])assert.equal(canPullHem(clip,true),false)
  assert.ok(canPullHem("talk",true))
  assert.equal(new Set(vrmHemJoints.map(([name])=>name)).size,12)
  const spring=new HemSpring()
  spring.pull(.2,-.3)
  spring.step(.06)
  assert.ok(spring.lift>0)
  spring.reset()
  spring.step(.016)
  assert.deepEqual([spring.lift,spring.side],[0,0])
})
