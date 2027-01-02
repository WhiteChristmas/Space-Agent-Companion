import test from "node:test"
import assert from "node:assert/strict"
import { whaleRest, whaleTouch, glance, PreviewSpeech, WhaleMotionLibrary, speakingClip, seatExitSeconds } from "./whaleBehavior.mjs"

test("whale routines preserve speech, filter missing clips and never schedule control tracks",()=>{
  const library=new WhaleMotionLibrary(new Set(["talk","chat","explain","idle","sitSeiza","jawLevel","work","report"]))
  const spoken=Array.from({length:24},()=>library.next("talk"))
  assert.ok(spoken.every(speakingClip))
  assert.equal(new Set(spoken).size,3)
  assert.deepEqual(Array.from({length:6},()=>library.next("work")),["work","report","work","report","work","report"])
  assert.equal(library.next("listen"),null)
  assert.equal(library.next("idle"),null)
  const legacy=new WhaleMotionLibrary(new Set(["nod"]))
  assert.equal(legacy.next("listen"),"nod")
  assert.equal(legacy.next("listen"),"nod")
})

test("partial whale rigs separate isolated reactions with a resting beat",()=>{
  for(const [state,reaction] of [["listen","nod"],["think","puzzle"],["work","report"]]){
    const library=new WhaleMotionLibrary(new Set(["idle",reaction,"jawLevel"]))
    assert.deepEqual(Array.from({length:4},()=>library.next(state)),["idle",reaction,"idle",reaction])
  }
  const speech=new WhaleMotionLibrary(new Set(["idle","chat"]))
  assert.equal(speech.next("talk"),"chat")
  assert.equal(speech.next("talk"),"chat")
})
test("rest skips missing clips and preserves the sequence across sitting",()=>{
  const clips=new Set(["sitSeiza","yawn","doubleWave","slowBlink","airHeart"])
  assert.deepEqual(Array.from({length:7},(_,i)=>whaleRest(clips,i)),
    ["sitSeiza","slowBlink","doubleWave","airHeart","sitSeiza","yawn","slowBlink"])
  assert.equal(whaleRest(new Set(["yawn"]),0),"yawn")
  assert.equal(whaleRest(new Set(["idle"]),1),null)
})
test("interrupted sits start at the actual pose and follow the nearer arc within 350 ms",()=>{
  for(let halfFrame=0;halfFrame<=480;halfFrame++){
    const at=halfFrame/48
    const direction=at<5?-1:1
    let previous=seatExitSeconds(at,0)
    assert.equal(previous,at)
    for(let ms=1;ms<=350;ms++){
      const t=seatExitSeconds(at,ms/1000)
      const step=direction*(t-previous)
      assert.ok(t>=0&&t<=10&&step>=0&&step<=.040001)
      previous=t
    }
    assert.equal(previous,at<5?0:10)
  }
  // The drape is still settling at 2.5 s. It must rewind with the knees.
  const reverse=seatExitSeconds(2.5,1/30),forward=seatExitSeconds(7.5,1/30)
  assert.ok(reverse>2.48&&reverse<2.5&&forward>7.5&&forward<7.52)
  assert.ok(seatExitSeconds(5,1/72)<5.03)
  // Cross the 7x to 6x boundary and check the weight transfer in both directions.
  assert.ok(Math.abs(seatExitSeconds(2,.1)-1.752857)<1e-6)
  assert.ok(Math.abs(seatExitSeconds(8,.1)-8.247143)<1e-6)
  assert.ok(Math.abs(seatExitSeconds(1.9,.1)-1.66)<1e-6)
  assert.ok(Math.abs(seatExitSeconds(8.1,.1)-8.34)<1e-6)
  assert.equal(seatExitSeconds(5,.346),10)
})
test("head shoulders and hands react on both sides without capturing the hem",()=>{
  for(const side of [-1,1]){
    assert.equal(whaleTouch(side*.08,-.32),"wink")
    assert.equal(whaleTouch(side*.12,-.16),"shy")
    assert.equal(whaleTouch(side*.19,0),"hello")
    assert.equal(whaleTouch(side*.19,.3),null)
  }
  assert.equal(whaleTouch(0,0),null)
  assert.deepEqual([0,1,2].map(r=>whaleTouch(0,-.32,r)),["wink","pat","laugh"])
  assert.deepEqual([0,1,2].map(r=>whaleTouch(.12,-.16,r)),["shy","bashfulTurn","curiousLean"])
  assert.deepEqual([0,1,2].map(r=>whaleTouch(.19,0,r)),["hello","offerHands","tailGreeting"])
})
test("short glances return to the viewer",()=>{
  assert.deepEqual([0,3,4,8,9,14].map(glance),[0,.22,0,-.26,0,.22])
})

test("preview blends vowels through body loops and releases on interruption",()=>{
  const speech=new PreviewSpeech()
  let previous=0, overlaps=0, pauses=0
  for(let i=0;i<400;i++){
    const weights=speech.step(.01,true)
    const total=weights.reduce((a,b)=>a+b,0)
    assert.ok(total<=.52&&Math.abs(previous-total)<.09)
    if(weights.filter(v=>v>0).length>1)overlaps++
    if(!total)pauses++
    previous=total
  }
  assert.ok(overlaps>0&&pauses>0&&previous>0)
  assert.ok(speech.step(.02,false).some(v=>v>0))
  assert.ok(speech.step(.14,false).every(v=>v===0))
})
