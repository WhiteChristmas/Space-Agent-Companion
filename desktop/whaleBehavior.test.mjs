import test from "node:test"
import assert from "node:assert/strict"
import { whaleRest, whaleTouch, whaleRequest, whaleBlendSeconds, WhaleTouches, WhaleAttention, glance, PreviewSpeech, WhaleMotionLibrary, speakingClip, seatExitSeconds } from "./whaleBehavior.mjs"
import { GazeExpressionController } from "./gazeController.mjs"

test("a raised wave has more time to settle when listening starts",()=>{
  assert.equal(whaleBlendSeconds("wave","listen"),.30)
  for(const pair of [["listen","talk"],["sitSeiza","wave"],["wave","idle"],[undefined,"listen"]])
    assert.equal(whaleBlendSeconds(...pair),.18)
})

test("two interrupted turns start with attention, skip stale gestures and release all preview vowels",()=>{
  const library=new WhaleMotionLibrary(new Set(["idle","listen","nod","slowBlink","think","puzzle","talk","chat"]))
  const speech=new PreviewSpeech()
  for(const round of [1,2]){
    assert.equal(library.next("listen"),"listen")
    assert.equal(library.next("think"),"think")
    assert.ok(speakingClip(library.next("talk")))
    assert.ok(speech.step(.09,true)[0]>.4)
    if(round===2){
      for(let i=0;i<100;i++)speech.step(.01,true)
      for(let i=0;i<12;i++)assert.ok(speech.step(.01,true).every(w=>w===0))
      assert.ok(speech.step(.1,true)[4]>.1)
    }
    for(const state of ["listening","recognizing","thinking"]){
      assert.equal(whaleRequest({state,action:"hug"},{state:"speaking"}).action,null)
      assert.ok(speech.step(.08,false,true).every(w=>w===0))
    }
    assert.equal(speech.release,0)
    assert.equal(whaleRequest({state:"speaking",action:"hug"},{state:"thinking"}).action,"hug")
  }
  assert.ok(Array.from({length:8},()=>library.next("think")).every(name=>name!=="puzzle"))
})

test("remount and wake resume a neutral beat without replaying gestures or recognition callbacks",()=>{
  const library=new WhaleMotionLibrary(new Set(["listen","nod","idle"]))
  assert.equal(library.next("listen"),"listen")
  assert.equal(whaleRequest({state:"recognizing",action:"wave"},{state:"listening"}),null)
  library.resume()
  assert.equal(library.next("listen"),"listen")
  assert.deepEqual(whaleRequest({state:"speaking",action:"hug"}),{state:"speaking"})
  assert.equal(whaleRequest({state:"speaking"},{state:"speaking"}),null)
})

test("eyes look aside just once per thought and continue tracking through a blink without torso motion",()=>{
  for(const fps of [30,60,90]){
    const dt=1/fps
    const ctl=new GazeExpressionController({anchorBody:true})
    const attention=new WhaleAttention()
    const look=(turn,x)=>({
      ...ctl.step(dt,{clip:turn,x,y:.5,pointing:true}),
      shift:attention.step(dt,turn,x)
    })
    const first=look("listen",.8)
    assert.ok(first.eyeX>first.headYaw/.16)
    for(let i=0;i<fps;i++)look("listen",.8)
    for(const x of [.8,-.8]){
      const held=Array.from({length:5*fps},()=>look("think",x))
      assert.ok(held.some(s=>s.blink>.6&&Math.abs(s.eyeX)>.75))
      assert.ok(held.every(s=>s.bodyYaw===0&&s.bodyPitch===0))
      assert.ok(held[Math.round(.45*fps)].shift*Math.sign(x)<-.3)
      assert.ok(held.slice(fps).every(s=>s.shift===0))
      const blink=ctl.step(dt,{clip:"slowBlink",x,attending:true})
      assert.equal(blink.blink,0)
      assert.ok(Math.abs(blink.eyeX-x)<.001)
      assert.equal(look("talk",x).shift,0)
      assert.equal(look("listen",x).shift,0)
    }
    for(let i=0;i<.5*fps;i++)look("think",.8)
    assert.equal(look("talk",.8).shift,0)
  }
})

test("a first seated tap requests a greeting only during the hold, never while exiting or busy",()=>{
  const touches=new WhaleTouches()
  const press={pointerId:3,button:0,isPrimary:true,clientX:10,clientY:20}
  function tap(time,blocked=false,clip="sitSeiza"){
    touches.begin(press)
    touches.release({...press,type:"pointerup"})
    return touches.accept(0,-.32,{clip,time,blocked})
  }
  for(const time of [2.5,3,5,7,7.5]){
    assert.equal(tap(time),"wave")
    assert.equal(tap(time,true),null)
    assert.equal(touches.accept(0,-.32),null)
  }
  for(const time of [0,2.49,7.51,10])assert.equal(tap(time),null)
  assert.equal(tap(0,false,"talk"),null)
  assert.equal(tap(0,false,"idle"),"wink")
})

test("drags and cancels cannot spend or replay a regional touch",()=>{
  const taps=new WhaleTouches()
  const event={pointerId:7,button:0,isPrimary:true,clientX:12,clientY:110}
  const up={...event,type:"pointerup"}
  const head=[0,-.32], shoulder=[.12,-.16], hand=[.19,0]
  taps.begin(event)
  taps.move({...event,clientY:115})
  taps.release(up)
  assert.equal(taps.accept(...head),null)
  taps.begin(event)
  taps.release({...event,type:"pointercancel"})
  assert.equal(taps.accept(...head),null)
  function tap(point){
    taps.begin(event)
    taps.release(up)
    taps.release({...event,type:"lostpointercapture"})
    return taps.accept(...point)
  }
  const rounds=Array.from({length:3},()=>[tap(head),tap(shoulder),tap(hand)])
  assert.deepEqual(rounds,[["wink","shy","hello"],["pat","bashfulTurn","offerHands"],["laugh","curiousLean","tailGreeting"]])
  assert.equal(taps.accept(...head),null)
  assert.equal(tap(head),"wink")
})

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
  // Cross the slower wrist turn at 1.84 s from two partial starts.
  assert.ok(Math.abs(seatExitSeconds(2,.1)-1.788211)<1e-6)
  assert.ok(Math.abs(seatExitSeconds(8,.1)-8.211789)<1e-6)
  assert.ok(Math.abs(seatExitSeconds(1.9,.1)-1.668329)<1e-6)
  assert.ok(Math.abs(seatExitSeconds(8.1,.1)-8.331671)<1e-6)
  assert.equal(seatExitSeconds(5,.346),10)
})
test("settled interruptions share the same wrist and shoulder timings on both arcs",()=>{
  for(const at of [2.5,2.55,2.75,3,4,5,6,7,7.25,7.45,7.5]){
    for(const [time,pose] of [[.134,1.922560],[.2,1.536631],[.26,1.061872],[.3,.713960],[.345,0]]){
      const t=seatExitSeconds(at,time)
      assert.ok(Math.abs((at<5?t:10-t)-pose)<1e-6)
    }
  }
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
