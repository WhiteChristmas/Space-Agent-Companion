import test from "node:test"
import assert from "node:assert/strict"
import { whaleRest, whaleTouch, glance } from "./whaleBehavior.mjs"

test("rest skips missing clips and preserves the sequence across sitting",()=>{
  const clips=new Set(["sitSeiza","yawn","doubleWave","slowBlink","airHeart"])
  assert.deepEqual(Array.from({length:7},(_,i)=>whaleRest(clips,i)),
    ["sitSeiza","slowBlink","doubleWave","airHeart","sitSeiza","yawn","slowBlink"])
  assert.equal(whaleRest(new Set(["yawn"]),0),"yawn")
  assert.equal(whaleRest(new Set(["idle"]),1),null)
})
test("head shoulders and hands react on both sides without capturing the hem",()=>{
  for(const side of [-1,1]){
    assert.equal(whaleTouch(side*.08,-.32),"wink")
    assert.equal(whaleTouch(side*.12,-.16),"shy")
    assert.equal(whaleTouch(side*.19,0),"hello")
    assert.equal(whaleTouch(side*.19,.3),null)
  }
  assert.equal(whaleTouch(0,0),null)
})
test("short glances return to the viewer",()=>{
  assert.deepEqual([0,3,4,8,9,14].map(glance),[0,.22,0,-.26,0,.22])
})
