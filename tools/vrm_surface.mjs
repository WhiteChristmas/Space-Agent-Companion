// All distances use the local VRM bind pose in metres.
export function faceTint(x,y,z) {
  // Keep the centre of the face neutral. Only the front outer cheeks warm up.
  const cheek=Math.exp(-(((Math.abs(x)-.055)/.023)**2+((y-1.473)/.013)**2))
    *Math.max(0,Math.min(1,(z-.284)/.025))
  return [255,Math.round(255-62*cheek),Math.round(255-45*cheek),255]
}

// Only paint triangles of the two iris islands. Their bounding rectangles
// also contain skin and mouth UVs in the source atlas.
export function irisMask(size,uv,indices,isEye){
  const mask=new Uint8Array(size*size)
  for(let k=0;k<indices.length;k+=3){
    const a=indices[k],b=indices[k+1],c=indices[k+2]
    if(!isEye(a)||!isEye(b)||!isEye(c))continue
    const x=uv[2*a]*size-.5,y=uv[2*a+1]*size-.5
    const bx=uv[2*b]*size-.5-x,by=uv[2*b+1]*size-.5-y
    const cx=uv[2*c]*size-.5-x,cy=uv[2*c+1]*size-.5-y
    const det=bx*cy-by*cx
    if(Math.abs(det)<1e-8)continue
    const left=Math.max(0,Math.ceil(x+Math.min(0,bx,cx)))
    const right=Math.min(size-1,x+Math.max(0,bx,cx))
    const top=Math.max(0,Math.ceil(y+Math.min(0,by,cy)))
    const bottom=Math.min(size-1,y+Math.max(0,by,cy))
    for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
      const u=((i-x)*cy-(j-y)*cx)/det,v=((j-y)*bx-(i-x)*by)/det
      if(u>=0&&v>=0&&u+v<=1)mask[j*size+i]=1
    }
  }
  return mask
}

export function knitRoughness(v,u=0){
  const h=1.04*(1-v)
  if(h>.666)return .86
  if(h>.634)return .73
  return .52+.024*Math.cos(h*65)+.04*Math.cos(u*2*Math.PI*84)
}

// A feathered footprint on a shallow plane stays readable in a front-on
// orthographic preview and from above, without a real-world floor scan.
export function footprint(){
  const pos=[],rgba=[],indices=[],steps=24
  for(const [x,rx,rz,opacity] of [[0,.326,.19,.14],[-.092,.109,.151,.24],[.092,.109,.151,.24]]){
    const base=pos.length/3
    for(let ring=0;ring<=6;ring++){
      const r=ring/6
      for(let i=0;i<(ring?steps:1);i++){
        const t=2*Math.PI*i/steps
        const z=r*rz*Math.sin(t)
        pos.push(x+rx*r*Math.cos(t),.001+Math.max(0,-z)*.16,.264+z)
        rgba.push(255,255,255,Math.round(255*opacity*(1-r*r)**3))
        if(!ring)continue
        const a=base+1+(ring-1)*steps+i,b=base+1+(ring-1)*steps+(i+1)%steps
        if(ring===1)indices.push(base,b,a)
        else indices.push(a-steps,b,a,a-steps,b-steps,b)
      }
    }
  }
  return {pos,rgba,indices}
}
