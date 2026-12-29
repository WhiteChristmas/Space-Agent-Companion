import {portraitRig,profiles,rot} from "./portrait_rig.mjs"
import {seatRig} from "./whale_seat.mjs"
// Skeleton calibrated to the supplied front view. Coordinates are normalized by standing height.
export function rigWhale(doc, xyz, indices, add, legTags=null){
  const {bone,bind,clip,eyes}=portraitRig(doc,add)
  const root=bone("Root",null,-.026,.43,.04)
  const chest=bone("Chest",root,-.026,.55,.04)
  const head=bone("Head",chest,-.026,.78,.04)
  const tail=bone("Fluke",root,.05,.39,-.13)
  const left=bone("LeftSleeve",chest,-.11,.715,.05)
  const leftElbow=bone("LeftElbow",left,-.136,.605,.058)
  const leftHand=bone("LeftHand",leftElbow,-.195,.515,.059)
  const right=bone("RightSleeve",chest,.056,.715,.05)
  const rightElbow=bone("RightElbow",right,.085,.605,.062)
  const rightHand=bone("RightHand",rightElbow,.145,.515,.059)
  // The mouth is painted into a continuous surface. Scale around the lip seam
  // so that closing does not move the chin or pull the corners apart.
  const width=bone("LipWidth",head,-.027,.831,.096)
  const lips=["UpperLip","LowerLip","LeftCorner","RightCorner"].map(
    name=>bone(name,width,-.027,.831,.096))
  // Narrow at a small opening, broaden near full voice. This is an
  // amplitude-driven approximation, not phoneme detection.
  const lipTracks=amount=>[
    [width,"scale",(t,u)=>{
      const a=amount(t,u)
      return [1-.18*Math.sin(Math.PI*a)+.1*a,1,1]
    }],
    ...lips.map((id,i)=>[id,"scale",(t,u)=>{
      const open=amount(t,u)
      return [1,[.18,.13,.19,.19][i]+open*[.79,1.09,.68,.68][i],1]
    }])
  ]
  const ahoge=bone("Ahoge",head,-.035,.955,.085)
  const seat=seatRig(xyz,indices,bone,root,legTags)
  const count=xyz.length/3,joints=new Uint16Array(count*4),weights=new Float32Array(count*4)
  const ramp=(a,b,v)=>{const t=Math.min(1,Math.max(0,(v-a)/(b-a)));return t*t*(3-2*t)}
  // Follow connected surfaces below the elbow. Spatial thresholds alone pull
  // fingers towards the skirt and stretch the cuff across unrelated triangles.
  const parents=Uint32Array.from({length:count},(_,i)=>i)
  const seen=new Map()
  const find=i=>parents[i]===i?i:(parents[i]=find(parents[i]))
  const join=(a,b)=>{parents[find(a)]=find(b)}
  for(let i=0;i<count;i++){
    const key=xyz.subarray(3*i,3*i+3).join(",")
    if(seen.has(key))join(i,seen.get(key))
    seen.set(key,i)
  }
  for(let k=0;k<indices.length;k+=3){
    const a=indices[k],b=indices[k+1],c=indices[k+2]
    if(Math.max(xyz[3*a+1],xyz[3*b+1],xyz[3*c+1])<.625){join(a,b);join(b,c)}
  }
  const sleeves=new Set()
  for(let i=0;i<count;i++){
    const u=Math.abs(xyz[3*i]+.026),y=xyz[3*i+1],z=xyz[3*i+2]
    if(y>.46&&y<.55&&u>.176&&z>.023)sleeves.add(find(i))
  }
  const clothMask=new Uint8Array(count)
  for(let i=0;i<count;i++){
    const x=xyz[3*i], y=xyz[3*i+1], z=xyz[3*i+2], u=Math.abs(x+.026)
    const fluke=ramp(.38,.46,y)*ramp(.06,.145,x)*ramp(-.045,-.1,z)*ramp(.6,.51,y)
    const upper=ramp(.05+.29*(.70-y),.079+.29*(.70-y),u)*ramp(.013,.035,z)*ramp(.75,.665,y)
    const blend=ramp(.565,.617,y)
    const arm=blend*upper+(1-blend)*Number(sleeves.has(find(i)))
    const neck=ramp(.753,.807,y)
    const dx=x+.027
    const lip=ramp(.024,.011,Math.abs(dx))*ramp(.016,.007,Math.abs(y-.831))*ramp(.072,.086,z)
    const torso=ramp(.34,.57,y)
    if(seat.skin(i,joints,weights,arm,fluke)){
      if(seat.isCloth(i))clothMask[i]=1
      continue
    }
    if((!legTags||legTags[i]===0)&&y>=.55&&y<.69&&z>.028&&Math.abs(x+.025)<.085&&arm<.25&&fluke===0)clothMask[i]=1
    if(fluke>0){
      joints.set([tail,chest,root,0],4*i)
      weights.set([fluke,(1-fluke)*torso,(1-fluke)*(1-torso),0],4*i)
    }else if(lip>0){
      const corner=ramp(.004,.011,Math.abs(dx))
      const upper=ramp(.829,.833,y)
      joints.set([head,lips[0],lips[1],lips[dx<0?2:3]],4*i)
      weights.set([1-lip,lip*(1-corner)*upper,lip*(1-corner)*(1-upper),lip*corner],4*i)
    }else if(neck>0){
      const ahogeW=ramp(.952,.972,y)
      joints.set([head,chest,0,ahoge],4*i)
      weights.set([neck*(1-ahogeW),1-neck,0,neck*ahogeW],4*i)
    }else{
      if(arm>0){
        if(y>=.55){
          const fore=ramp(.625,.575,y)
          joints.set([x<-.026?left:right,x<-.026?leftElbow:rightElbow,chest,root],4*i)
          weights.set([arm*(1-fore),arm*fore,(1-arm)*torso,(1-arm)*(1-torso)],4*i)
        }else{
          const wrist=ramp(.530,.500,y)
          joints.set([x<-.026?leftElbow:rightElbow,x<-.026?leftHand:rightHand,chest,root],4*i)
          weights.set([arm*(1-wrist),arm*wrist,(1-arm)*torso,(1-arm)*(1-torso)],4*i)
        }
      }else{
        joints.set([chest,root,0,0],4*i)
        weights.set([torso,1-torso,0,0],4*i)
      }
    }
  }
  const gaze=eyes("whale",head,xyz,joints,weights)
  bind(joints,weights)
  const {sin,cos}=Math
  for(const [name,duration,pitch,turn,tilt,swing,lift,tailMul=1,ahogeAmp=6,asymmetric=true] of profiles){
    const beat=t=>(1-cos(t))*.5
    const perk=name==="think"||name==="puzzle"||name==="surprise"||name==="shake"
    clip(name,duration,[
      [chest,"rotation",t=>rot(
        name==="bow"?10*beat(t):1.8*sin(t),
        name==="shake"?5*sin(2*t):2.3*sin(t),
        Math.min(swing*.45,4.2)*sin(t))],
      [head,"rotation",t=>rot(
        pitch*beat(t),
        name==="shake"?turn*sin(2*t):turn*sin(t),
        tilt*beat(t))],
      [tail,"rotation",t=>rot(3*tailMul*sin(2*t),12*tailMul*sin(t),10*tailMul*sin(t)-3*tailMul*sin(2*t))],
      [left,"rotation",t=>rot(
        -(asymmetric?lift:lift*.88)*beat(t),
        0,
        -swing*beat(t)-(asymmetric?0:lift*.18*beat(t)))],
      [leftElbow,"rotation",t=>rot(
        -(asymmetric?lift*.42:lift*.35)*beat(t),
        0,
        -Math.min(12,swing*.45)*beat(t))],
      [right,"rotation",t=>rot(
        -(asymmetric?lift*.7:lift*.88)*beat(t),
        0,
        swing*beat(t)+lift*beat(t)*(asymmetric?1+.25*sin(3*t):.18))],
      [rightElbow,"rotation",t=>rot(
        -(asymmetric?lift*.55:lift*.35)*beat(t),
        0,
        (name==="wave"||name==="hello"?18+10*sin(3*t):Math.min(12,swing*.45))*beat(t))],
      [leftHand,"rotation",t=>rot(5*beat(t),0,-4*beat(t))],
      [rightHand,"rotation",t=>rot(5*beat(t),0,(name==="wave"||name==="hello"?12*sin(3*t):4)*beat(t))],
      [ahoge,"rotation",t=>rot(
        perk?ahogeAmp*sin(2*t):ahogeAmp*.7*sin(t),
        ahogeAmp*.35*sin(t),
        ahogeAmp*0.9*sin(perk?2*t:t))],
      ...seat.standTracks(),
      ...seat.swayTracks(name,swing,lift),
      ...lipTracks(t=>{
        if(["talk","chat","explain","gaga"].includes(name))return .1+.8*beat(6*t)
        if(["laugh","cheer","surprise","wave"].includes(name))return .12+.78*beat(t)
        return .04+.04*beat(t)
      })
    ])
  }
  clip("sitSeiza",10,[
    ...seat.tracks(),
    [chest,"rotation",(t,u)=>{
      const p=u<.5?ramp(.02,.22,u):ramp(.92,.75,u)
      return rot(4*p+1.2*sin(2*t),1.5*sin(t),1.4*sin(2*t))
    }],
    [head,"rotation",t=>rot(2*sin(3*t),6*sin(2*t),3*sin(t))],
    [tail,"rotation",(t,u)=>{
      const p=u<.5?ramp(.02,.22,u):ramp(.92,.75,u)
      return rot(-22*p+3*sin(2*t),14*sin(2*t),8*sin(2*t))
    }],
    ...[left,right].map((id,i)=>{
      const s=i?1:-1
      return [id,"rotation",(_,u)=>{
        const p=u<.5?ramp(.01,.20,u):ramp(.92,.75,u)
        return rot(-31*p,-s*16*p,-s*12*p)
      }]
    }),
    ...[leftElbow,rightElbow].map((id,i)=>{
      const s=i?1:-1
      return [id,"rotation",(_,u)=>{
        const p=u<.5?ramp(.01,.20,u):ramp(.92,.75,u)
        return rot(-26*p,-s*16*p,-s*17*p)
      }]
    }),
    ...[leftHand,rightHand].map((id,i)=>{
      const s=i?1:-1
      return [id,"rotation",(_,u)=>{
        const p=u<.5?ramp(.01,.20,u):ramp(.92,.75,u)
        return rot(14*p,-s*10*p,-s*6*p)
      }]
    }),
    [ahoge,"rotation",t=>rot(0,0,5*sin(4*t))],
    ...lipTracks(()=>.05)
  ])
  clip("jawLevel",1,lipTracks((_,u)=>u))
  gaze()
  return clothMask
}
