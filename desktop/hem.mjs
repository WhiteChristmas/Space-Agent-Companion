// Coordinates in fractions of standing height, matching the PICO hit region.
export function hitsHem(x,y){
  return y>=.19&&y<=.37&&Math.abs(x)<=.15+(y-.19)*.32
}

export class HemSpring{
  constructor(){
    this.lift=0
    this.side=0
    this.upSpeed=0
    this.sideSpeed=0
    this.release()
  }
  pull(dx,dy){
    if(!Number.isFinite(dx+dy))return
    this.up=Math.min(1,Math.max(0,-dy*412/126))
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
