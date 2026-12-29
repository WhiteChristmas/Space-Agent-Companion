// GLB skin, bind transforms and 24 fps clip writer shared by local portraits.
export function portraitRig(doc,add){
  const nodes=doc.nodes, bones=[], inverse=[]
  function bone(name,parent,x,y,z){
    const index=bones.length, pivot=[x,y,z]
    const translation=pivot.map((v,i)=>v-(bones[parent]?.pivot[i]??0))
    const node=nodes.push({name,translation})-1
    if(parent!==null)(nodes[bones[parent].node].children??=[]).push(node)
    bones.push({pivot,node})
    inverse.push(1,0,0,0,0,1,0,0,0,0,1,0,-x,-y,-z,1)
    return index
  }
  function bind(joints,weights){
    const jAcc=add(joints,"VEC4",4)
    const wAcc=add(weights,"VEC4",4)
    for(const prim of doc.meshes[0].primitives){
      prim.attributes.JOINTS_0=jAcc
      prim.attributes.WEIGHTS_0=wAcc
    }
    doc.skins=[{joints:bones.map(b=>b.node),skeleton:bones[0].node,inverseBindMatrices:add(new Float32Array(inverse),"MAT4",16)}]
    nodes[0].skin=0
    nodes[0].children=[bones[0].node]
    doc.animations=[]
  }
  function clip(name,duration,tracks){
    const anim={name,samplers:[],channels:[]}
    const n=Math.round(duration*24)
    const seconds=Float32Array.from({length:n+1},(_,i)=>duration*i/n)
    const input=add(seconds,"SCALAR",1)
    doc.accessors[input].min=[0];doc.accessors[input].max=[seconds[n]]
    for(const [bone,path,fn] of tracks){
      const values=[]
      for(let i=0;i<=n;i++)values.push(...fn(i/n*2*Math.PI,i/n))
      const size=path==="rotation"?4:3
      const output=add(new Float32Array(values),"VEC"+size,size)
      anim.channels.push({sampler:anim.samplers.length,target:{node:bones[bone].node,path}})
      anim.samplers.push({input,output,interpolation:"LINEAR"})
    }
    doc.animations.push(anim)
  }
  // The two pinned portraits have painted irises on the face surface.
  // Transfer only head weight, leaving the jaw, hair and eyelids at rest.
  function eyes(role,head,xyz,joints,weights){
    const whale=role==="whale"
    const centers=whale
      ? [[-.0508,.8628,.0800],[-.0022,.8628,.0812]]
      : [[-.0264,.8566,.0900],[.0228,.8566,.0898]]
    const gaze=[],pitch=[]
    for(const [side,[cx,cy,cz]] of centers.entries()){
      const sign=side===0?-1:1
      const eye=bone(side===0?"pupilL":"pupilR",head,cx,cy,cz-.018)
      const base=nodes[bones[eye].node].translation
      const slope=-sign*.28
      const travel=whale?.0019:.0017
      gaze.push([eye,"translation",(_,u)=>{
        const dx=(2*u-1)*travel
        return [base[0]+dx,base[1],base[2]+slope*dx]
      }])
      pitch.push([eye,"rotation",(_,u)=>rot((1-2*u)*(whale?3:2),0,0)])
      for(let i=0;i<xyz.length/3;i++){
        const dx=xyz[3*i]-cx,dy=xyz[3*i+1]-cy
        if(Math.abs(dx)>.014||Math.abs(dy)>.01)continue
        const dz=xyz[3*i+2]-cz-slope*dx
        const w=irisWeight(whale,dx,dy,dz)
        if(w<=0)continue
        const k=4*i
        if(joints[k]!==head||weights[k]<.99999)continue
        joints[k+1]=eye
        weights[k+1]=w
        weights[k]=1-w
      }
    }
    return ()=>{
      clip("gazeLevel",1,gaze)
      clip("gazePitch",1,pitch)
    }
  }
  return {bone,bind,clip,eyes}
}

export function irisWeight(whale,dx,dy,dz){
  const fade=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)}
  const horizontal=fade((.013-Math.abs(dx))/.007)
  const vertical=fade(((whale?.009:.0063)-Math.abs(dy))/(whale?.004:.003))
  return horizontal*vertical*fade((.0035-Math.abs(dz))/.002)
}

const {sin,cos}=Math
export function rot(x,y,z){
  const a=x*Math.PI/360,b=y*Math.PI/360,c=z*Math.PI/360
  return [sin(a)*cos(b)*cos(c)+cos(a)*sin(b)*sin(c),cos(a)*sin(b)*cos(c)-sin(a)*cos(b)*sin(c),
    cos(a)*cos(b)*sin(c)+sin(a)*sin(b)*cos(c),cos(a)*cos(b)*cos(c)-sin(a)*sin(b)*sin(c)]
}

// Name, duration, head pitch/yaw/tilt, arm swing/lift, tail activity, fringe, asymmetry.
export const profiles=[
    ["idle",5.2,2,5,3,3,0,.75,5,true],["listen",2.6,-4,6,10,4,0,.85,9,true],["nod",1.2,13,0,1,3,0,1,8,true],
    ["think",3.2,-7,-13,8,3,0,.6,11,true],["work",1.8,8,10,2,4,9,.9,6,true],["cheer",1.3,-6,5,5,12,18,1.65,12,true],
    ["talk",1.6,5,5,3,4,4,1,6,true],["chat",1.9,-3,-9,6,4,6,1.1,7,true],["explain",2.2,4,8,4,5,16,1.15,8,true],
    ["shrink",2.1,12,2,-5,2,0,.45,3,true],["laugh",1.4,-10,-4,6,6,5,1.45,10,true],["gaga",1.32,-7,6,5,5,10,1.5,11,true],
    ["dance",3.05,5,12,9,15,14,1.75,13,true],["wave",2.4,-4,7,-8,3,19,1.35,9,true],["shy",2.8,8,-14,8,2,0,.45,4,true],
    ["peek",3.4,-3,21,1,3,0,.95,10,true],["sway",2.3,1,4,10,10,0,1.2,7,true],["hug",2.8,4,0,6,5,10,1.1,6,false],
    ["puzzle",2.6,-4,9,-12,4,0,.75,14,true],["proud",2.6,-9,-8,2,5,8,1.4,10,true],
    ["clap",2.4,4,4,4,11,13,1.35,8,false],["salute",2.1,-5,-2,-3,3,20,1.05,7,true],
    ["shrug",2.2,-4,0,10,9,11,.85,9,false],["wink",1.6,-3,-8,9,4,8,1.2,9,true],
    ["bow",2.1,16,0,0,5,5,.7,5,false],["jump",1.5,-7,0,3,10,16,1.6,13,false],
    ["hello",2.6,-5,5,4,7,20,1.45,10,false],["shake",1.6,2,18,4,4,0,1.15,12,true],
    ["stretch",3.1,-9,0,6,8,17,.8,8,false],["sleep",4.4,11,3,-7,1,0,.3,3,true],
    ["surprise",1.4,-11,0,3,9,14,1.45,16,false],["rub",2.0,6,4,5,8,12,1.05,6,false]
]
