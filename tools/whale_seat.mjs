import {rot} from "./portrait_rig.mjs"

const ramp=(a,b,x)=>{
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}
const cx=-.025, cz=.04

// Weld only for classification. Below the hips the two stockings, the apron
// and the skirt are separate shells even where they overlap in projection.
export function seatRig(xyz,indices,bone,root,legTags=null,spine=root,chest=root){
  const n=xyz.length/3
  const parents=Uint32Array.from({length:n},(_,i)=>i)
  function find(i){
    while(i!==parents[i]){parents[i]=parents[parents[i]];i=parents[i]}
    return i
  }
  const seen=new Map()
  for(let i=0;i<n;i++){
    if(xyz[i*3+1]>.45)continue
    const key=xyz.subarray(3*i,3*i+3).join(",")
    if(seen.has(key))parents[i]=seen.get(key)
    else seen.set(key,i)
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2]
    if(Math.max(xyz[3*a+1],xyz[3*b+1],xyz[3*c+1])>.45)continue
    parents[find(a)]=find(b)
    parents[find(b)]=find(c)
  }
  const feet=new Map()
  for(let i=0;i<n;i++)if(xyz[i*3+1]<.09)feet.set(find(i),xyz[i*3]<cx?-1:1)

  // 2-tier 4-quadrant radial cloth skirt: Front(+Z), Right(+X), Back(-Z), Left(-X).
  const dirs=[[0,1],[1,0],[0,-1],[-1,0]]
  const names=["Front","Right","Back","Left"]
  const skirts=names.map((name,k)=>
    bone("Skirt"+name,root,cx+dirs[k][0]*.055,.48,cz+dirs[k][1]*.055))
  const hems=names.map((name,k)=>
    bone("Hem"+name,skirts[k],cx+dirs[k][0]*.135,.30,cz+dirs[k][1]*.135))

  // True parent-child 3-bone leg chains: Thigh -> Shin -> Foot.
  const legs=[-1,1].map(s=>{
    const side=s<0?"Left":"Right"
    const thigh=bone(side+"Thigh",root,cx+s*.035,.43,.072)
    const shin=bone(side+"Shin",thigh,cx+s*.035,.255,.068)
    const foot=bone(side+"Foot",shin,cx+s*.035,.055,.062)
    return {s,thigh,shin,foot}
  })

  // Disconnected leg/pelvis shells ONLY. Never intercepts torso/tail/arm vertices.
  function legSkin(i,joints,weights){
    const y=xyz[i*3+1]
    const tag=legTags?legTags[i]:0
    if(tag===2){
      if(y<=.475){
        joints.set([root,0,0,0],4*i)
        weights.set([1,0,0,0],4*i)
      }else{
        const sBlend=ramp(.475,.555,y)
        const cBlend=ramp(.535,.620,y)
        const wRoot=1-sBlend
        const wSpine=sBlend*(1-cBlend)
        const wChest=sBlend*cBlend
        joints.set([root,spine,chest,0],4*i)
        weights.set([wRoot,wSpine,wChest,0],4*i)
      }
      return true
    }
    const side=(tag===-1||tag===1)?tag:feet.get(find(i))
    if(!side)return false
    const {thigh,shin,foot}=legs[Number(side>0)]
    const hipW=ramp(.455,.365,y)
    const kneeW=ramp(.295,.215,y)
    const ankleW=ramp(.095,.040,y)
    const wFoot=kneeW*ankleW
    const wShin=kneeW*(1-ankleW)
    const wThigh=(1-kneeW)*hipW
    const wRoot=(1-kneeW)*(1-hipW)
    joints.set([foot,shin,thigh,root],4*i)
    weights.set([wFoot,wShin,wThigh,wRoot],4*i)
    return true
  }

  // Continuous C1 radial skirt contribution + remaining torso fraction `rem`.
  // Zero hard cliffs at waist (y=0.53) or tail root!
  function skirtWeights(x,y,z){
    if(y>=.53)return {entries:[],skirtW:0,rem:1}
    const ang=Math.atan2(x-cx,z-cz) // 0=+Z Front, +pi/2=+X Right, +-pi=-Z Back, -pi/2=-X Left
    const sector=((ang/(Math.PI/2))%4+4)%4
    const q0=Math.floor(sector)%4
    const q1=(q0+1)%4
    const frac=sector-Math.floor(sector)
    const w1=.5-.5*Math.cos(Math.PI*frac)
    const w0=1-w1
    const skirtW=ramp(.53,.44,y)
    const hemW=ramp(.35,.23,y)
    if(y<.44){
      return {
        entries:[
          [skirts[q0],(1-hemW)*w0],
          [skirts[q1],(1-hemW)*w1],
          [hems[q0],hemW*w0],
          [hems[q1],hemW*w1],
        ],
        skirtW:1,
        rem:0,
      }
    }
    return {
      entries:[
        [skirts[q0],skirtW*w0],
        [skirts[q1],skirtW*w1],
      ],
      skirtW,
      rem:1-skirtW,
    }
  }

  function tracks(){
    const {sin}=Math
    // Asymmetric kneel-down (u < 0.5) and stand-up (u >= 0.5):
    // hips rise FIRST, legs unbend NEXT, and the skirt drapes down LAST.
    const leg=u=>u<.5?ramp(.02,.20,u):ramp(.92,.78,u)
    const footPose=u=>u<.5?ramp(.06,.22,u):ramp(.89,.76,u)
    const drop=u=>u<.5?ramp(.10,.24,u):ramp(.86,.72,u)
    const lift=u=>u<.5
      ?Math.sin(Math.PI*ramp(.00,.16,u))
      :Math.sin(Math.PI*ramp(.94,.76,u))
    const skirtPose=u=>u<.5?ramp(.02,.22,u):ramp(.95,.82,u)
    const hem=u=>u<.5?ramp(.06,.24,u):ramp(.95,.80,u)
    return [
      [root,"translation",(_,u)=>[-.026,.43+.032*lift(u)-.210*drop(u),.04]],
      [skirts[0],"rotation",(t,u)=>{const p=skirtPose(u);return rot(-20*p+.8*p*sin(2*t),0,0)}],
      [hems[0],"rotation",(t,u)=>{const h=hem(u);return rot(-28*h-.6*h*sin(2*t),0,0)}],
      [skirts[1],"rotation",(t,u)=>{const p=skirtPose(u);return rot(0,0,22*p+.6*p*sin(2*t))}],
      [hems[1],"rotation",(_,u)=>{const h=hem(u);return rot(0,0,28*h)}],
      [skirts[2],"rotation",(_,u)=>{const p=skirtPose(u);return rot(22*p,0,0)}],
      [hems[2],"rotation",(_,u)=>{const h=hem(u);return rot(27*h,0,0)}],
      [skirts[3],"rotation",(t,u)=>{const p=skirtPose(u);return rot(0,0,-22*p-.6*p*sin(2*t))}],
      [hems[3],"rotation",(_,u)=>{const h=hem(u);return rot(0,0,-28*h)}],
      ...legs.flatMap(({s,thigh,shin,foot})=>[
        [thigh,"rotation",(_,u)=>{const p=leg(u);return rot(-36*p,0,s*6.5*p)}],
        [shin,"rotation",(_,u)=>{const p=leg(u);return rot(110*p,-s*8.5*p,0)}],
        [foot,"rotation",(_,u)=>{const fp=footPose(u);return rot(82*fp,-s*4*fp,0)}],
      ])
    ]
  }

  // Rest-pose tracks emitted on every standing clip so crossfading or interrupting
  // sitSeiza always resets Root and all 6 leg bones back to upright standing.
  function standTracks(){
    return [
      [root,"translation",()=>[-.026,.43,.04]],
      ...legs.flatMap(({thigh,shin,foot})=>[
        [thigh,"rotation",()=>[0,0,0,1]],
        [shin,"rotation",()=>[0,0,0,1]],
        [foot,"rotation",()=>[0,0,0,1]],
      ]),
    ]
  }

  function swayTracks(name,swing,lift){
    const {sin,cos}=Math
    const amp=Math.min(5.5,.9+swing*.28+lift*.08)
    const beat=t=>(1-cos(t))*.5
    const flare=name==="jump"?5.5:name==="dance"?2.8:0
    const bowLift=name==="bow"?4.5:0
    return [
      [skirts[0],"rotation",t=>rot(amp*.55*sin(2*t-.4)-flare*.45*beat(t),0,0)],
      [hems[0],"rotation",t=>rot(amp*.75*sin(2*t-.9)-flare*.65*beat(t),0,0)],
      [skirts[1],"rotation",t=>rot(0,0,amp*sin(t-.45)+flare*beat(t))],
      [hems[1],"rotation",t=>rot(0,0,amp*1.35*sin(t-.95)+flare*1.2*beat(t))],
      [skirts[2],"rotation",t=>rot(amp*.55*sin(2*t-.4)+(flare*.55+bowLift)*beat(t),0,0)],
      [hems[2],"rotation",t=>rot(amp*.75*sin(2*t-.9)+(flare*.75+bowLift*.65)*beat(t),0,0)],
      [skirts[3],"rotation",t=>rot(0,0,amp*sin(t-.45)-flare*beat(t))],
      [hems[3],"rotation",t=>rot(0,0,amp*1.35*sin(t-.95)-flare*1.2*beat(t))],
    ]
  }

  return {legSkin,skirtWeights,tracks,standTracks,swayTracks}
}
