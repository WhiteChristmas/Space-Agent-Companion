import assert from "node:assert/strict"
import test from "node:test"
import {strandColor} from "./whale_ink.mjs"
import {lockColor,lockAtlas} from "./whale_lock_paint.mjs"

test("the crown and face framing swatch keep the authored colours",()=>{
  for(const [u,v] of [[.15,.17],[.34,.20],[.02,.39],[.48,.57],[.72,.88]]){
    assert.deepEqual(lockColor(u,v),strandColor(320*(u-.5),1760-800*v))
  }
})

test("long locks carry a dark edge, narrow reflection and lighter blue tip",()=>{
  for(const v of [.56,.72,.84]){
    const edge=lockColor(.02,v),light=lockColor(.11,v),mid=lockColor(.30,v)
    for(let k=0;k<3;k++)assert.ok(edge[k]<mid[k] && mid[k]<light[k])
    assert.ok(mid[2]>mid[1] && mid[1]>mid[0])
  }
  assert.ok(lockColor(.30,.84)[1]>lockColor(.30,.56)[1]+40)
  for(let i=0;i<=100;i++)for(let j=0;j<=100;j++){
    assert.ok(lockColor(i/100,j/100).every(c=>Number.isInteger(c)&&c>=0&&c<=255))
  }
})

test("the shared hair colour map remains a 768 pixel RGB PNG",()=>{
  const png=lockAtlas()
  assert.equal(png.subarray(1,4).toString(),"PNG")
  assert.equal(png.readUInt32BE(16),768)
  assert.equal(png.readUInt32BE(20),768)
  assert.equal(png[25],2)
})
