// Layered hair inertia/damping (16 springs), coupled cloth pleats (7 springs),
// and torso+limb capsule collision (20 capsules) in bind-pose metres (V19).
// Run after authored clips, gaze and cloth input.
import {Vector3, Quaternion} from "three"

const smooth=/^(spine|chest|neck|(?:shoulder|upper_arm|lower_arm|hand)\.[LR])$/
const hairMid=/^DS_hair_(01_[123]|31_1|51_1|56_1|40_[12])_02$/
const hairTip=/^DS_hair_(01_[123]|31_1|51_1|56_1|40_[12])_03$/
const cloth=/^DS_skirt(?:Fold_(C_LowerL|[LR]_Lower)|_[1568]_02)$/

const PLEAT_NEIGHBORS = {
  DS_skirtFold_C_LowerL: ["DS_skirtFold_L_Lower", "DS_skirtFold_R_Lower"],
  DS_skirtFold_L_Lower:  ["DS_skirtFold_C_LowerL", "DS_skirt_1_02", "DS_skirt_5_02"],
  DS_skirtFold_R_Lower:  ["DS_skirtFold_C_LowerL", "DS_skirt_6_02", "DS_skirt_8_02"],
  DS_skirt_1_02:         ["DS_skirtFold_L_Lower", "DS_skirt_5_02"],
  DS_skirt_5_02:         ["DS_skirtFold_L_Lower", "DS_skirt_1_02"],
  DS_skirt_6_02:         ["DS_skirtFold_R_Lower", "DS_skirt_8_02"],
  DS_skirt_8_02:         ["DS_skirtFold_R_Lower", "DS_skirt_6_02"],
}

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
  constructor(bone,isHair,{layer=isHair?"tip":"cloth",stiffness,damping,cap,gravityY}={}){
    this.bone=bone
    this.name=bone?.name??""
    this.bind=bone?.position?.clone()??new Vector3()
    this.hair=isHair
    this.layer=layer
    this.stiffness=stiffness??(isHair?(layer==="mid"?340:205):350)
    this.damping=damping??(isHair?(layer==="mid"?25:17):22)
    this.cap=cap??(isHair?(layer==="mid"?.013:.025):.014)
    this.gravityY=gravityY??(isHair?(layer==="mid"?-.002:-.004):-.0018)
    this.velocity=new Vector3()
    this.lastOffset=new Vector3()
    this.contacts=0
  }
  step(anchor,dt,segments,neighborDelta=null,parentAnchor=null,restLen=0){
    const p=this.position??=anchor.clone(),v=this.velocity
    if(!(dt>=.0001&&dt<=.1)||p.distanceToSquared(anchor)>.15**2){
      p.copy(anchor)
      v.setScalar(0)
      this.lastOffset.setScalar(0)
      return new Vector3()
    }
    // Only apply gentle gravity sag while elevated above floor plane (protects sitSeiza hem gap).
    const grav=anchor.y>.08?this.gravityY:0
    const target=new Vector3(anchor.x,anchor.y+grav,anchor.z)
    if(neighborDelta)target.addScaledVector(neighborDelta,.28)
    const d=new Vector3(),kN=neighborDelta?48:0
    for(let left=dt;left>0;){
      const h=Math.min(left,1/120)
      v.multiplyScalar(Math.max(0,1-this.damping*h))
        .addScaledVector(d.subVectors(target,p),h*this.stiffness)
      if(neighborDelta)v.addScaledVector(neighborDelta,h*kN)
      p.addScaledVector(v,h)
      left-=h
    }
    // Inextensible arc constraint for cloth pleats so fabric swings on a realistic radius.
    if(!this.hair&&parentAnchor&&restLen>1e-4){
      d.subVectors(p,parentAnchor)
      const len=d.length()
      if(len>restLen*1.02)p.copy(parentAnchor).addScaledVector(d,(restLen*1.02)/len)
    }
    p.sub(anchor).clampLength(0,this.cap).add(anchor)
    for(const {start,axis,radius:limb,torso} of segments){
      // Torso capsules guide hair away from the chest/back without pushing seated skirt folds.
      if(torso&&!this.hair)continue
      const radius=limb+(this.hair ? (this.layer==="mid"?.006:.008) : .05)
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
    d.subVectors(p,anchor).clampLength(0,this.cap)
    p.copy(anchor).add(d)
    this.lastOffset.copy(d)
    return d
  }
}

export class WhaleDynamics{
  constructor(bones){
    this.turns=[]
    this.points=[]
    this.pointByName=new Map()
    this.segments=[]
    this.root=bones.get("hips")?.parent
    for(const [name,bone] of bones){
      if(smooth.test(name))this.turns.push(new Turn(bone))
      let pt=null
      if(hairMid.test(name))pt=new SecondaryPoint(bone,true,{layer:"mid"})
      else if(hairTip.test(name))pt=new SecondaryPoint(bone,true,{layer:"tip"})
      else if(cloth.test(name))pt=new SecondaryPoint(bone,false,{layer:"cloth"})
      if(pt){
        pt.name=name
        pt.restLen=bone.position.length()
        this.points.push(pt)
        this.pointByName.set(name,pt)
      }
    }
    for(const [from,to,radius] of [["hips","spine",.090],["neck","head",.042],["spine","chest",.095],["chest","neck",.075]]){
      const a=bones.get(from),b=bones.get(to)
      if(a&&b)this.segments.push({a,b,radius,torso:true,start:new Vector3(),axis:new Vector3()})
    }
    for(const side of [".L",".R"]){
      for(const [from,to,radius] of [["shoulder","upper_arm",.048],["hips","upper_leg",.073],
        ["foot","toes",.041],["upper_arm","lower_arm",.075],["lower_arm","hand",.065],
        ["hand","middle_proximal",.059],["upper_leg","lower_leg",.092],["lower_leg","foot",.067]]){
        const a=bones.get(from==="hips"?from:from+side),b=bones.get(to+side)
        if(a&&b)this.segments.push({a,b,radius,torso:false,start:new Vector3(),axis:new Vector3()})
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
    // Snapshot previous frame pleat offsets for symmetric ring force propagation.
    const prevCloth=new Map()
    for(const p of this.points)if(!p.hair)prevCloth.set(p.name,p.lastOffset.clone())
    const parentPos=new Vector3()
    for(const p of this.points){
      const anchor=new Vector3().setFromMatrixPosition(p.bone.matrixWorld).applyMatrix4(inv)
      let nbDelta=null,pAnc=null
      if(!p.hair){
        const nbs=PLEAT_NEIGHBORS[p.name]
        if(nbs){
          nbDelta=new Vector3()
          let n=0
          for(const nm of nbs){const d=prevCloth.get(nm);if(d){nbDelta.add(d);n++}}
          if(n>0)nbDelta.divideScalar(n)
          else nbDelta=null
        }
        pAnc=parentPos.setFromMatrixPosition(p.bone.parent.matrixWorld).applyMatrix4(inv)
      }
      const d=p.step(anchor,dt,this.segments,nbDelta,pAnc,p.restLen)
      const local=p.bone.parent.matrixWorld.clone().invert().multiply(this.root.matrixWorld)
      p.bone.position.copy(anchor.add(d).applyMatrix4(local))
    }
  }
}
