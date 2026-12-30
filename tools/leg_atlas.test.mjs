import {test} from "node:test"
import assert from "node:assert/strict"
import {inflateSync} from "node:zlib"
import {buildLegAtlas} from "./cloth_material.mjs"

test("white knit covers the knee and ends at the raised cuff",()=>{
  const png=buildLegAtlas()
  assert.equal(png.readUInt32BE(16),256)
  const raw=inflateSync(png.subarray(41,41+png.readUInt32BE(33)))
  function rgb(y){
    const row=Math.round((.04+.91*(y-.052)/.408)*255)
    const offset=row*(1+256*3)+1+128*3
    return [...raw.subarray(offset,offset+3)]
  }
  for(const y of [.255,.29])assert.ok(rgb(y).every(c=>c>=245))
  assert.deepEqual(rgb(.310),[251,251,253])
  const [r,g,b]=rgb(.34)
  assert.ok(r>g+20&&b>200)
  const [wr,wg,wb]=rgb(.42)
  assert.ok(wr>=240&&wg>=240&&wb>=245,`expected crisp white briefs, got ${[wr,wg,wb]}`)
  const rowWaist=Math.round(.98*255)
  const offWaist=rowWaist*(1+256*3)+1+128*3
  const [tr,tg,tb]=[...raw.subarray(offWaist,offWaist+3)]
  assert.ok(tr>tg+15&&tb>190,`expected warm waist skin at v=0.98, got ${[tr,tg,tb]}`)
})
