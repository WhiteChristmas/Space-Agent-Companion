import {portraitRig,profiles,rot} from "./portrait_rig.mjs"
// Skeleton calibrated to the supplied front view. Coordinates are normalized by standing height.
export function rigWhale(doc, xyz, indices, add){
  const {bone,bind,clip}=portraitRig(doc,add)
  const root=bone("Root",null,-.026,.43,.04)
  const chest=bone("Chest",root,-.026,.55,.04)
  const head=bone("Head",chest,-.026,.78,.04)
  const tail=bone("Fluke",root,.05,.39,-.13)
  const left=bone("LeftSleeve",chest,-.11,.715,.05)
  const right=bone("RightSleeve",chest,.056,.715,.05)
  const jaw=bone("Lip",head,-.027,.831,.09)
  const ahoge=bone("Ahoge",head,-.035,.955,.085)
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
  for(let i=0;i<count;i++){
    const x=xyz[3*i], y=xyz[3*i+1], z=xyz[3*i+2], u=Math.abs(x+.026)
    const fluke=ramp(.38,.46,y)*ramp(.06,.145,x)*ramp(-.045,-.1,z)*ramp(.6,.51,y)
    const upper=ramp(.05+.29*(.70-y),.079+.29*(.70-y),u)*ramp(.013,.035,z)*ramp(.75,.665,y)
    const blend=ramp(.565,.617,y)
    const arm=blend*upper+(1-blend)*Number(sleeves.has(find(i)))
    const neck=ramp(.753,.807,y)
    const lip=ramp(.023,.011,u)*ramp(.018,.006,Math.abs(y-.831))*ramp(.064,.086,z)
    const torso=ramp(.34,.57,y)
    if(fluke>0){
      joints.set([tail,chest,root,0],4*i)
      weights.set([fluke,(1-fluke)*torso,(1-fluke)*(1-torso),0],4*i)
    }else if(neck>0){
      const ahogeW=ramp(.952,.972,y)
      joints.set([head,chest,jaw,ahoge],4*i)
      weights.set([neck*(1-lip)*(1-ahogeW),1-neck,neck*lip*(1-ahogeW),neck*ahogeW],4*i)
    }else{
      joints.set([x<-.026?left:right,chest,root,0],4*i)
      weights.set([arm,(1-arm)*torso,(1-arm)*(1-torso),0],4*i)
    }
  }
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
      [right,"rotation",t=>rot(
        -(asymmetric?lift*.7:lift*.88)*beat(t),
        0,
        swing*beat(t)+lift*beat(t)*(asymmetric?1+.25*sin(3*t):.18))],
      [ahoge,"rotation",t=>rot(
        perk?ahogeAmp*sin(2*t):ahogeAmp*.7*sin(t),
        ahogeAmp*.35*sin(t),
        ahogeAmp*0.9*sin(perk?2*t:t))],
      [jaw,"scale",t=>[1,["talk","chat","explain","gaga"].includes(name)?.67+.33*cos(6*t):1,1]]
    ])
  }
  clip("jawLevel",1,[[jaw,"scale",(_,u)=>[1,.28+.94*u,1]]])
}
