// Coordinates in fractions of standing height, matching the PICO hit region.
export function hitsHem(x,y){
  return y>=.08&&y<=.40&&Math.abs(x)<=.17+(y-.08)*.36
}

export class HemSpring{
  constructor(){this.reset()}
  reset(){
    this.lift=0
    this.side=0
    this.upSpeed=0
    this.sideSpeed=0
    this.release()
  }
  pull(dx,dy){
    if(!Number.isFinite(dx+dy))return
    this.up=Math.min(1,Math.max(0,-dy*412/100))
    this.across=Math.min(1,Math.max(-1,dx*412/80))
  }
  release(){this.up=0;this.across=0}
  step(seconds){
    let remaining=Math.min(.08,seconds)
    while(remaining>0){
      const dt=Math.min(remaining,1/120)
      this.upSpeed+=((this.up-this.lift)*340-29*this.upSpeed)*dt
      this.sideSpeed+=((this.across-this.side)*235-18*this.sideSpeed)*dt
      this.lift=Math.min(1,Math.max(0,this.lift+this.upSpeed*dt))
      this.side=Math.min(1,Math.max(-1,this.side+this.sideSpeed*dt))
      remaining-=dt
    }
  }
}


// Keep authored overhead gestures free of secondary shoulder rotation.
const blocked=new Set(["sitSeiza","jump","bow"])
const raisedArms=new Set(["wave","hello","cheer","stretch","puzzle","doubleWave","offerHands","airHeart","report"])
export function canPullHem(clip,vrm){
  return !!clip&&!blocked.has(clip)&&!(vrm&&raisedArms.has(clip))
}

// Bone, pitch, lift roll, side, extra roll on the pulled side.
export const vrmHemJoints=[
  ["DS_skirtFold_C_UpperR",68,0,0,14],
  ["DS_skirtFold_C_LowerR",24,0,0,10],
  ["DS_skirtFold_L_Upper",64,18,1,14],
  ["DS_skirtFold_L_Lower",22,10,1,10],
  ["DS_skirtFold_R_Upper",64,18,-1,14],
  ["DS_skirtFold_R_Lower",22,10,-1,10],
  ["DS_skirt_8_01",50,24,1,10],
  ["DS_skirt_6_01",50,24,-1,10],
  ["DS_skirt_1_01",22,30,1,12],
  ["DS_skirt_5_01",22,30,-1,12],
  ["upper_arm.L",0,32,1,12],
  ["upper_arm.R",0,32,-1,12],
]
