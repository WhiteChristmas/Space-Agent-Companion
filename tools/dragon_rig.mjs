import {portraitRig, profiles, rot} from "./portrait_rig.mjs"

const {sin,cos,abs}=Math
function ramp(a,b,v){
  const t=Math.max(0,Math.min(1,(v-a)/(b-a)))
  return t*t*(3-2*t)
}

// Smooth over actual surface edges. Weld the UV splits for skinning only,
// otherwise a moving sleeve can open hairline cracks along a texture seam.
function soften(xyz,indices,fields){
  const seen=new Map(), weld=new Uint32Array(xyz.length/3)
  for(let i=0;i<weld.length;i++){
    const key=xyz.subarray(i*3,i*3+3).join(",")
    if(!seen.has(key))seen.set(key,i)
    weld[i]=seen.get(key)
  }
  const edges=indices.map(i=>weld[i])
  // Below this cross section the raised hand is a distinct island, though
  // fingers overlap the train in projection. Keep the whole island rigid.
  const parent=Uint32Array.from(weld,(_,i)=>i)
  function find(i){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  for(let j=0;j<edges.length;j+=3){
    const a=edges[j],b=edges[j+1],c=edges[j+2]
    if(Math.max(xyz[3*a+1],xyz[3*b+1],xyz[3*c+1])<.57){
      parent[find(a)]=find(c)
      parent[find(b)]=find(c)
    }
  }
  let hand,nearest=Infinity
  for(let i=0;i<weld.length;i++){
    const x=xyz[3*i],y=xyz[3*i+1],z=xyz[3*i+2]
    const d=(x-.179)**2+(y-.49)**2+(z-.049)**2
    if(d<nearest){hand=find(weld[i]);nearest=d}
  }
  let attached=0
  for(let i=0;i<weld.length;i++){
    const x=xyz[3*i],y=xyz[3*i+1]
    if(x>0&&y<.57){
      const w=Number(find(weld[i])===hand)
      fields[0][i]=w
      attached+=w
    }
  }
  if(attached<500||attached>2000)throw Error("Unexpected hand topology")
  const degree=new Uint32Array(weld.length)
  for(const i of edges)degree[i]+=2
  const sum=new Float32Array(weld.length)
  for(const field of fields){
    for(let pass=0;pass<6;pass++){
      sum.fill(0)
      for(let j=0;j<edges.length;j+=3){
        const a=edges[j],b=edges[j+1],c=edges[j+2]
        sum[a]+=field[b]+field[c]
        sum[b]+=field[a]+field[c]
        sum[c]+=field[a]+field[b]
      }
      for(let i=0;i<field.length;i++)if(degree[i])field[i]=.45*field[i]+.55*sum[i]/degree[i]
    }
    for(let i=0;i<weld.length;i++)field[i]=field[weld[i]]
  }
}

export function rigDragon(doc,xyz,indices,add){
  const {bone,bind,clip,eyes}=portraitRig(doc,add)
  const root=bone("Root",null,0,.44,0)
  const chest=bone("Chest",root,0,.56,.025)
  const head=bone("Head",chest,0,.79,.04)
  const jaw=bone("Lip",head,0,.827,.099)
  const tail=bone("Tail",root,.12,.43,-.065)
  const tip=bone("TailTip",tail,.205,.30,-.04)
  const hem=bone("Skirt",root,0,.42,.04)
  const sides=[-1,1].map(s=>{
    const prefix=s<0?"Left":"Right"
    const arm=bone(prefix+"Arm",chest,s*.082,.716,.031)
    const elbow=bone(prefix+"Elbow",arm,s*.121,.594,.032)
    const wing=bone(prefix+"Wing",chest,s*.093,.695,-.05)
    const hair=bone(prefix+"Lock",chest,s*.07,.78,-.033)
    return {s,arm,elbow,wing,hair}
  })
  const n=xyz.length/3, joints=new Uint16Array(n*4), weights=new Float32Array(n*4)
  const masks=Array.from({length:4},()=>new Float32Array(n))
  const [sleeve,feather,scales,lock]=masks
  for(let i=0;i<n;i++){
    const x=xyz[3*i],u=abs(x),y=xyz[3*i+1],z=xyz[3*i+2]
    sleeve[i]=ramp(.059,.091,u-.275*(.71-y))*ramp(.443,.473,y)*ramp(.754,.684,y)
      *ramp(.003,.029,z)*ramp(.091,.073,z)
    feather[i]=ramp(.107,.176,u)*ramp(-.035,-.074,z)*ramp(.465,.54,y)*ramp(.798,.708,y)
    scales[i]=ramp(.13,.192,x)*ramp(.51,.385,y)*ramp(.03,-.018,z)*ramp(.12,.205,y)
    lock[i]=ramp(.043,.1,u)*ramp(.52,.67,y)*ramp(.844,.754,y)*ramp(.022,-.022,z)
  }
  soften(xyz,indices,masks)
  for(let i=0;i<n;i++){
    const x=xyz[3*i],u=abs(x),y=xyz[3*i+1],z=xyz[3*i+2]
    const {arm,elbow,wing,hair}=sides[Number(x>=0)]
    const neck=ramp(.757,.817,y)
    const lip=ramp(.022,.008,u)*ramp(.018,.006,abs(y-.826))*ramp(.075,.094,z)
    const spine=ramp(.422,.584,y)
    const fabric=ramp(.06,.16,y)*ramp(.43,.26,y)*ramp(.035,.107,u)
    const fore=ramp(.631,.555,y)
    const end=ramp(.361,.254,y)
    // Allocate in order, conserving the remaining mass at blended boundaries.
    const parts=[]
    let rest=1
    function take(id,w){
      if(w>0 && rest>0)parts.push([id,w*rest])
      rest*=1-w
    }
    take(jaw,lip)
    take(head,neck)
    take(wing,feather[i])
    take(hair,lock[i])
    if(sleeve[i]>0){
      parts.push([elbow,rest*sleeve[i]*fore],[arm,rest*sleeve[i]*(1-fore)])
      rest*=1-sleeve[i]
    }
    if(scales[i]>0){
      parts.push([tip,rest*scales[i]*end],[tail,rest*scales[i]*(1-end)])
      rest*=1-scales[i]
    }
    take(hem,fabric)
    take(chest,spine)
    take(root,1)
    const top=parts.sort((a,b)=>b[1]-a[1]).slice(0,4)
    const sum=top.reduce((acc,p)=>acc+p[1],0)
    top.forEach(([id,w],j)=>{joints[i*4+j]=id;weights[i*4+j]=w/sum})
  }
  const gaze=eyes("dragon",head,xyz,joints,weights)
  bind(joints,weights)
  for(const [name,seconds,pitch,yaw,roll,swing,lift,activity,,oneSide] of [
    ...profiles,["fly",3,-5,6,2,9,11,1.4,0,false]
  ]){
    const beat=t=>(1-cos(t))*.5
    const flight=name==="fly", greeting=name==="wave"||name==="hello"
    const speaking=["talk","chat","explain","laugh","gaga"].includes(name)
    const tracks=[
      [root,"translation",t=>[0,.44+(flight ? .009 : name==="jump" ? .012 : 0)*beat(t),0]],
      [chest,"rotation",t=>rot(name==="bow"?7*beat(t):1.25*sin(t),2*sin(t),Math.min(3,swing*.34)*sin(t))],
      [head,"rotation",t=>rot(.72*pitch*beat(t),.62*yaw*sin(name==="shake"?2*t:t),.64*roll*beat(t))],
      [jaw,"scale",t=>[1,speaking?1+.24*(1-cos(6*t)):1,1]],
      [tail,"rotation",t=>rot(2*sin(t),8*activity*sin(t),2.4*activity*sin(t))],
      [tip,"rotation",t=>rot(0,7*activity*sin(2*t),4*activity*beat(t)*sin(2*t-.6))],
      [hem,"rotation",t=>rot(0,1.6*activity*sin(t),.55*activity*sin(2*t))]
    ]
    for(const {s,arm,elbow,wing,hair} of sides){
      const lead=!oneSide||s===1
      const raise=lead?lift:lift*.14
      const greet=lead&&greeting
      tracks.push(
        [arm,"rotation",t=>rot(-.38*raise*beat(t),0,s*(swing*.58+raise*.47)*beat(t))],
        [elbow,"rotation",t=>rot(-raise*.48*beat(t),0,s*beat(t)*(greet?23+10*sin(3*t):raise*.48))],
        [wing,"rotation",t=>{
          const open=flight?beat(4*t):activity*beat(t)*.26
          return rot(-5*open,-s*21*open,s*17*open)
        }],
        [hair,"rotation",t=>rot(1.8*activity*sin(2*t),0,1.8*sin(t)+s*1.3*activity*beat(t))]
      )
    }
    clip(name,seconds,tracks)
  }
  clip("jawLevel",1,[[jaw,"scale",(_,level)=>[1,.88+.67*level,1]]])
  gaze()
}
