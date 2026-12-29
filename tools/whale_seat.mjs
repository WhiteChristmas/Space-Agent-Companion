import {rot} from "./portrait_rig.mjs"

const ramp=(a,b,x)=>{
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}
const cx=-.025

// Weld only for classification. Below the hips the two stockings, the apron
// and the skirt are separate shells even where they overlap in projection.
export function seatRig(xyz,indices,bone,root){
  const n=xyz.length/3
  const parents=Uint32Array.from({length:n},(_,i)=>i)
  function find(i){
    while(i!==parents[i]){parents[i]=parents[parents[i]];i=parents[i]}
    return i
  }
  const seen=new Map()
  for(let i=0;i<n;i++){
    if(xyz[i*3+1]>.44)continue
    const key=xyz.subarray(3*i,3*i+3).join(",")
    if(seen.has(key))parents[i]=seen.get(key)
    else seen.set(key,i)
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2]
    if(Math.max(xyz[3*a+1],xyz[3*b+1],xyz[3*c+1])>.44)continue
    parents[find(a)]=find(b)
    parents[find(b)]=find(c)
  }
  const feet=new Map()
  for(let i=0;i<n;i++)if(xyz[i*3+1]<.09)feet.set(find(i),xyz[i*3]<cx?-1:1)
  const skirt=bone("SeatedSkirt",root,cx,.625,.04)
  const front=bone("SeatedApron",root,cx,.625,.04)
  const legs=[-1,1].map(s=>{
    const side=s<0?"Left":"Right"
    const thigh=bone(side+"Knee",root,cx+s*.03,.28,.072)
    const shin=bone(side+"Shin",root,cx+s*.03,.055,.06)
    return {s,thigh,shin}
  })
  function skin(i,joints,weights,arm,tail){
    const y=xyz[i*3+1],z=xyz[i*3+2]
    const side=feet.get(find(i))
    if(side){
      const {thigh,shin}=legs[Number(side>0)]
      const lower=ramp(.3,.234,y),upper=ramp(.44,.285,y)
      joints.set([shin,thigh,root,0],4*i)
      weights.set([lower,(1-lower)*upper,(1-lower)*(1-upper),0],4*i)
      return true
    }
    if(y>=.608||arm>0||tail>0)return false
    const amount=ramp(.608,.49,y),apron=ramp(-.09,.078,z)
    joints.set([skirt,front,root,0],4*i)
    weights.set([amount*(1-apron),amount*apron,1-amount,0],4*i)
    return true
  }
  function tracks(){
    const phase=u=>Math.min(u,1-u)
    const pose=u=>ramp(.02,.23,phase(u))
    const cloth=u=>ramp(0,.145,phase(u))

    return [
      [root,"translation",(_,u)=>[-.026,.43-.304*pose(u),.04]],
      [skirt,"scale",(_,u)=>[1+.22*cloth(u),1-.31*cloth(u),1+.04*cloth(u)]],
      [front,"scale",(_,u)=>[1+.22*cloth(u),1-.592*cloth(u),1+.34*cloth(u)]],
      ...legs.flatMap(({s,thigh,shin})=>[
        [thigh,"translation",(_,u)=>[.001+s*(.03+.128*pose(u)),-.15+.106*pose(u),.032+.065*pose(u)]],
        [shin,"translation",(_,u)=>{
          // Offset the two ankles in depth before crossing the midline.
          const p=pose(u),arc=Math.sin(Math.PI*p)
          return [
            .001+s*(.03-.084*p+.031*arc),
            -.375+(s<0?.286:.332)*p+(s<0?.011:.023)*arc,
            .02+(s<0?.117:.174)*p+(s<0?-.039:.045)*arc
          ]
        }],
        [shin,"rotation",(_,u)=>rot(0,s*24*pose(u),-s*(s<0?73:84)*pose(u))]
      ])
    ]
  }
  return {skin,tracks}
}
