// Measurements are in bind-pose metres. Run after authored clips, gaze and cloth input.
import {Vector3, Quaternion} from "three"

const smooth=/^(spine|chest|neck|(?:shoulder|upper_arm|lower_arm|hand)\.[LR])$/
const hair=/^DS_hair_(01_[123]|31_1|51_1|56_1|40_[12])_03$/
const cloth=/^DS_skirt(?:Fold_(C_LowerL|[LR]_Lower)|_[1568]_02)$/

class Turn {
  constructor(bone){
    this.bone=bone
    this.speed=new Vector3()
    this.age=1
  }
  step(dt,changed){
    const q=this.bone.quaternion
    if(!this.previous||!(dt>=.0001&&dt<=.1)){
      this.previous=q.clone()
      this.speed.setScalar(0)
      this.age=1
      return
    }
    if(changed){
      const old=q.clone().invert().multiply(this.previous)
      this.residual=new Vector3(old.x,old.y,old.z).multiplyScalar(old.w<0?-1:1)
      this.carry=this.speed.clone().clampLength(0,2.5)
      this.age=0
    }
    this.age+=dt
    if(this.age<.32){
      this.input=q.clone()
      const d=this.residual.clone().multiplyScalar(1+26*this.age).addScaledVector(this.carry,this.age)
        .multiplyScalar(Math.exp(-26*this.age)).clampLength(0,.9999)
      q.multiply(new Quaternion(d.x,d.y,d.z,Math.sqrt(1-d.lengthSq())))
    }
    const delta=this.previous.invert().multiply(q)
    this.speed.set(delta.x,delta.y,delta.z).multiplyScalar((delta.w<0?-1:1)/dt)
    this.previous.copy(q)
  }
}

export class SecondaryPoint{
  constructor(bone,isHair){
    this.bone=bone
    this.bind=bone.position.clone()
    this.hair=isHair
    this.velocity=new Vector3()
    this.contacts=0
  }
  step(anchor,dt,segments){
    const p=this.position??=anchor.clone(),v=this.velocity
    if(!(dt>=.0001&&dt<=.1)||p.distanceToSquared(anchor)>.15**2){
      p.copy(anchor)
      v.setScalar(0)
      return new Vector3()
    }
    const cap=this.hair ? .022 : .014,d=new Vector3()
    for(let left=dt;left>0;){
      const h=Math.min(left,1/120)
      v.multiplyScalar(1-22*h).addScaledVector(d.subVectors(anchor,p),h*(this.hair?245:350))
      p.addScaledVector(v,h)
      left-=h
    }
    p.sub(anchor).clampLength(0,cap).add(anchor)
    for(const {start,axis,radius:limb} of segments){
      const radius=limb+(this.hair ? .008 : .05)
      d.subVectors(p,start)
      d.addScaledVector(axis,-Math.max(0,Math.min(1,d.dot(axis)/Math.max(axis.lengthSq(),1e-9))))
      const n=d.length()
      if(n>=radius)continue
      this.contacts++
      if(n<1e-5)d.set(0,0,this.hair?-1:1)
      else d.divideScalar(n)
      p.addScaledVector(d,radius-n)
      v.addScaledVector(d,-1.12*Math.min(0,v.dot(d)))
    }
    d.subVectors(p,anchor).clampLength(0,cap)
    p.copy(anchor).add(d)
    return d
  }
}

export class WhaleDynamics{
  constructor(bones){
    this.turns=[]
    this.points=[]
    this.segments=[]
    this.root=bones.get("hips")?.parent
    for(const [name,bone] of bones){
      if(smooth.test(name))this.turns.push(new Turn(bone))
      if(hair.test(name)||cloth.test(name))this.points.push(new SecondaryPoint(bone,hair.test(name)))
    }
    for(const side of [".L",".R"]){
      for(const [from,to,radius] of [["upper_arm","lower_arm",.075],["lower_arm","hand",.065],
        ["hand","middle_proximal",.059],["upper_leg","lower_leg",.092],["lower_leg","foot",.067]]){
        const a=bones.get(from+side),b=bones.get(to+side)
        if(a&&b)this.segments.push({a,b,radius,start:new Vector3(),axis:new Vector3()})
      }
    }
  }
  restore(){
    for(const t of this.turns)if(t.input){
      t.bone.quaternion.copy(t.input)
      t.input=null
    }
    for(const p of this.points)p.bone.position.copy(p.bind)
  }
  step(dt,clip){
    if(!this.root)return
    for(const t of this.turns)t.step(dt,this.clip!=null&&this.clip!==clip)
    this.clip=clip
    this.root.updateWorldMatrix(true,true)
    const inv=this.root.matrixWorld.clone().invert()
    for(const s of this.segments){
      s.start.setFromMatrixPosition(s.a.matrixWorld).applyMatrix4(inv)
      s.axis.setFromMatrixPosition(s.b.matrixWorld).applyMatrix4(inv).sub(s.start)
    }
    for(const p of this.points){
      const anchor=new Vector3().setFromMatrixPosition(p.bone.matrixWorld).applyMatrix4(inv)
      const d=p.step(anchor,dt,this.segments)
      const local=p.bone.parent.matrixWorld.clone().invert().multiply(this.root.matrixWorld)
      p.bone.position.copy(anchor.add(d).applyMatrix4(local))
    }
  }
}
