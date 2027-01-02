const habits=["tailGreeting","curiousLean","slowBlink","shiftWeight","peek","tiptoe","bashfulTurn","offerHands","sway","doubleWave","airHeart","yawn","stretch"]
// The desktop gets state updates, not the headset's output clock or emotion.
const routines=new Map([
  ["talk",["talk","chat","explain","chat","talk","explain"]],
  ["listen",["listen","nod","listen","slowBlink"]],
  ["think",["think","puzzle","think","shiftWeight","think","slowBlink"]],
  ["work",["work","think","work","peek","report","work","shiftWeight"]]
])
export const speakingClip=name=>name==="talk"||name==="chat"||name==="explain"
// A mounted or resumed preview receives a snapshot. One-shots belong to new
// events only. Recognition continues listening without advancing its loop.
export function whaleRequest(pet,previous){
  const state=pet=>pet.state==="recognizing"?"listening":pet.state
  const gesture=pet=>state(pet)==="listening"||state(pet)==="thinking"?null:pet.action
  if(!previous)return {state:state(pet)}
  if(!gesture(pet)&&!gesture(previous)&&state(pet)===state(previous))return null
  return {state:state(pet),action:gesture(pet)}
}

// A wave may be interrupted with the wrist overhead. Let the arm travel
// back down while listening starts on the very first frame.
export function whaleBlendSeconds(from,to){
  return from==="wave" && to==="listen" ? .30 : .18
}

export class WhaleMotionLibrary {
  constructor(clips){
    this.pools=new Map()
    for(const [name,list] of routines){
      if(!list.some(id=>clips.has(id)))continue
      // Keep a resting beat between reactions if the rig lacks the base loop.
      // No emotion signal on desktop. Keep puzzlement for explicit errors,
      // retaining the old fallback on exports with no thinking clip.
      const available=list.filter(id=>id!=="puzzle"||!clips.has("think"))
        .map(id=>id===name&&name!=="talk"&&!clips.has(id)&&clips.has("idle")?"idle":id)
        .filter(id=>clips.has(id))
      this.pools.set(name,{available,index:0})
    }
  }
  resume(){
    this.state=null
  }
  next(state){
    const pool=this.pools.get(state)
    if(pool&&this.state!==state&&(state==="listen"||state==="think")){
      pool.index=0
      this.last=null
    }
    this.state=state
    if(!pool)return null
    const {available}=pool
    for(let i=0;i<available.length;i++){
      const name=available[pool.index]
      pool.index=(pool.index+1)%available.length
      if(name!==this.last||i===available.length-1)return this.last=name
    }
  }
}
export function whaleRest(clips,round){
  if(clips.has("sitSeiza")&&round%4===0)return "sitSeiza"
  const available=habits.filter(name=>clips.has(name))
  if(!available.length)return null
  const index=clips.has("sitSeiza")?round-1-Math.floor(round/4):round
  return available[index%available.length]
}
// Match PlayPet.kt. Travel to the nearer standing endpoint of the 10 s clip.
// [seconds from upright, playback speed] measured against skirt and tail travel.
// Slow down through the wrist turn, then ease the shoulders into standing.
const holdSpeed=40
// V46 spreads the steep tail lift across both sides of the wrist turn.
const exitPhases=[
  [2.5,holdSpeed],[2.2,32.5],[2.08,13.2],[2,7.1],[1.84,5.08],[1.66,6.09],[1.42,6.11],
  [1.25,8.4],[.98,9.1],[.78,8.7],[.5,8.24],[.36,19],[0,36]
]
export function seatExitSeconds(at,elapsed){
  let distance=Math.max(0,Math.min(at,10-at))
  // Spend skipped hold time on a softer start. A cubic velocity ramp loses
  // 3/4 of its duration, so all seated starts rejoin the same arc by 134 ms.
  const delay=Math.min(.06+.06*Math.max(0,distance-2),2/75+(5-distance)/holdSpeed)
  const ramp=4*delay/3
  const t=Math.max(0,elapsed)
  let left=t<ramp?t*t*t*t/(4*ramp*ramp*ramp):t-delay
  for(const [edge,speed] of exitPhases){
    if(distance<=edge)continue
    const span=(distance-edge)/speed
    if(left<span){
      distance-=left*speed
      break
    }
    distance=edge
    left-=span
  }
  return at<5?distance:10-distance
}
export function whaleTouch(x,y,repeat=0){
  const i=Math.max(0,Math.floor(repeat||0))%3
  if(y>=-.48&&y<=-.25&&Math.abs(x)<=.13)return ["wink","pat","laugh"][i]
  if(y>=-.24&&y<=-.12&&Math.abs(x)>=.07&&Math.abs(x)<=.18)return ["shy","bashfulTurn","curiousLean"][i]
  if(y>=-.12&&y<=.09&&Math.abs(x)>=.145&&Math.abs(x)<=.28)return ["hello","offerHands","tailGreeting"][i]
  return null
}

// Track a press even outside the cloth surface. A released pointer may still
// produce a DOM click after a drag or a cancelled capture.
export class WhaleTouches {
  counts=new Map()
  begin(e){
    if(e.isPrimary&&e.button===0)this.press={id:e.pointerId,x:e.clientX,y:e.clientY}
  }
  move(e){
    const p=this.press
    if(p&&p.id===e.pointerId&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>=4)this.press=null
  }
  release(e){
    if(!this.press||this.press.id!==e.pointerId)return
    if(e.type==="pointerup"){
      this.move(e)
      if(this.press)this.press.up=true
    }else if(!this.press.up||e.type==="pointercancel")this.press=null
  }
  accept(x,y,{clip="idle",time=0,blocked=false}={}){
    const press=this.press
    this.press=null
    if(!press?.up||blocked)return null
    // Standing hit regions are displaced while seated. Use the usual greeting
    // and let the existing exit controller bring the character upright first.
    if(clip==="sitSeiza"&&time>=2.5&&time<=7.5)return "wave"
    if(clip!=="idle")return null
    const zone=whaleTouch(x,y)
    if(!zone)return "wave"
    const count=this.counts.get(zone)??0
    this.counts.set(zone,(count+1)%3)
    return whaleTouch(x,y,count)
  }
}

// Only the eyes briefly look away. Body loops don't restart the turn clock.
export class WhaleAttention {
  step(dt,turn,x){
    if(this.turn!==turn){
      this.turn=turn
      this.time=0
      this.side=x>.5?-1:1
    }else this.time+=dt
    if(turn!=="think")return 0
    const u=Math.max(0,Math.min(1,(this.time-.12)/.2,(.94-this.time)/.32))
    return this.side*.32*u*u*(3-2*u)
  }
}

export function glance(seconds){
  const t=seconds%11
  return t>=2.75&&t<=3.35 ? .22 : t>=7.35&&t<=8.25 ? -.26 : 0
}

// State-only desktop preview. Sentence rhythm is independent of body clip loops.
// [seconds, vowel index, aperture]; -1 is a closed pause.
const phrase=[
  [0,-1,0],[.09,0,.46],[.21,1,.24],[.3,4,.35],[.42,-1,0],
  [.54,3,.33],[.68,0,.51],[.79,2,.26],[.91,1,.19],[1.02,-1,0],
  [1.23,-1,0],[1.34,4,.41],[1.48,0,.28],[1.57,3,.4],[1.73,2,.23],[1.86,-1,0],
]
export const previewVowels=["EA_aa","EA_ih","EA_ou","EA_ee","EA_oh"]
export class PreviewSpeech {
  time=0
  release=0
  weights=new Float32Array(previewVowels.length)
  step(dt,talking,interrupted=false){
    if(!talking){
      this.time=0
      this.release=Math.max(0,this.release-dt)
      const decay=Math.exp(-dt*(interrupted?80:38))
      for(let i=0;i<this.weights.length;i++){
        this.weights[i]*=decay
        if(this.weights[i]<.005)this.weights[i]=0
      }
      return this.weights
    }
    this.release=.18
    this.time=(this.time+dt)%phrase.at(-1)[0]
    const next=phrase.findIndex(point=>point[0]>this.time)
    const [start,a,x]=phrase[next-1], [end,b,y]=phrase[next]
    const blend=.5-.5*Math.cos(Math.PI*(this.time-start)/(end-start))
    this.weights.fill(0)
    if(a>=0)this.weights[a]=x*(1-blend)
    if(b>=0)this.weights[b]=y*blend
    return this.weights
  }
}
