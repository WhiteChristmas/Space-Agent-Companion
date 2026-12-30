// All distances use the local VRM bind pose in metres.
export function faceTint(x,y,z) {
  // Keep the centre of the face neutral. Only the front outer cheeks warm up.
  const cheek=Math.exp(-(((Math.abs(x)-.05)/.026)**2+((y-1.473)/.013)**2))
    *Math.max(0,Math.min(1,(z-.284)/.025))
  return [255,Math.round(255-78*cheek),Math.round(255-36*cheek),255]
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
const shadowCenter = .264
export function footprint(){
  const pos=[],rgba=[],indices=[],steps=24
  for(const [x,rx,rz,opacity] of [[0,.326,.19,.14],[-.092,.109,.151,.24],[.092,.109,.151,.24]]){
    const base=pos.length/3
    for(let ring=0;ring<=6;ring++){
      const r=ring/6
      for(let i=0;i<(ring?steps:1);i++){
        const t=2*Math.PI*i/steps
        const z=r*rz*Math.sin(t)
        pos.push(x+rx*r*Math.cos(t),.001+Math.max(0,-z)*.16,shadowCenter+z)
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

// Approximate local occlusion from the solid angle of adjacent hair triangles.
// Sample only hair, so moving hands never leave a permanent shadow. Values
// are baked into linear vertex colours, without another runtime texture.
export function hairOcclusion(parts) {
  const radius=.043, cells=new Map()
  const key=(x,y,z)=>Math.floor(x/radius)+256*Math.floor(y/radius)+65536*Math.floor(z/radius)
  for(const {pos,indices} of parts){
    for(let t=0;t<indices.length;t+=3){
      const a=3*indices[t],b=3*indices[t+1],c=3*indices[t+2]
      const u=pos[b]-pos[a],v=pos[b+1]-pos[a+1],w=pos[b+2]-pos[a+2]
      const p=pos[c]-pos[a],q=pos[c+1]-pos[a+1],r=pos[c+2]-pos[a+2]
      const nx=v*r-w*q,ny=w*p-u*r,nz=u*q-v*p
      const x=pos[a]+(u+p)/3,y=pos[a+1]+(v+q)/3,z=pos[a+2]+(w+r)/3
      const id=key(x,y,z)
      if(!cells.has(id))cells.set(id,[])
      cells.get(id).push({x,y,z,nx,ny,nz})
    }
  }
  const offsets=[]
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)offsets.push(i+256*j+65536*k)
  return (x,y,z,nx,ny,nz)=>{
    let total=0
    const id=key(x,y,z)
    for(const offset of offsets){
      const cell=cells.get(id+offset)
      if(!cell)continue
      for(const tri of cell){
        const u=tri.x-x,v=tri.y-y,w=tri.z-z
        const d=u*u+v*v+w*w
        if(d>=radius*radius)continue
        const cosine=nx*u+ny*v+nz*w-.001
        if(cosine<=0)continue
        const area=Math.abs(tri.nx*u+tri.ny*v+tri.nz*w)
        total+=Math.min(.12,cosine*area/(2*Math.PI*(d+.000012)**2))*(1-d/(radius*radius))**2
      }
    }
    return 1-Math.exp(-total*1.8)
  }
}

// Hand-designed iris in normalized eye coordinates. Existing moving highlights
// remain separate geometry. Keep the pupil dark against the lower caustic.
export function irisColor(x,y) {
  const r=Math.hypot(x,y),a=Math.atan2(y,x)
  const mix=(c,d,t)=>c.map((v,i)=>v+(d[i]-v)*t)
  const ramp=(lo,hi,v)=>{
    const t=Math.max(0,Math.min(1,(v-lo)/(hi-lo)))
    return t*t*(3-2*t)
  }
  const lower=ramp(-.45,.65,y)
  let c=mix([47,47,111],[103,180,247],lower)
  const ring=Math.exp(-(((r-.68)/.21)**2))
  const rays=ring*(.5+.5*Math.sin(a*53+2*Math.sin(a*13)+r*7)*Math.cos(a*31-r*4))
  c=mix(c,[164,239,255],lower*ring*(.46+.38*rays))
  c=mix(c,[37,39,87],ramp(.74,1,r))
  const pupil=Math.hypot(x/.304,(y+.052)/.44)
  c=mix([30,28,70],c,ramp(.83,1.09,pupil))
  c=mix(c,[160,181,252],.34*Math.exp(-(((y+.38+x*x*.4)/.094)**2)))
  c=mix(c,[247,254,255],1-ramp(.028,.058,Math.hypot(x+.29,y-.42)))
  const light=Math.hypot(x+.33,(y+.245)*.96)
  c=mix(c,[175,206,255],.48*(1-ramp(.1,.26,light)))
  c=mix(c,[255,254,255],1-ramp(.115,.145,light))
  c=mix(c,[221,253,255],1-ramp(.045,.079,Math.hypot(x-.355,y-.29)))
  return c.map(Math.round)
}

// Offset the eyes, brow and smile in time. Leave vowels and blinking to playback.
export function conversationFace(name,u){
  const pulse=(peak,width)=>{
    const t=Math.abs(u-peak)/width
    return t>=1?0:(1+Math.cos(Math.PI*t))/2
  }
  switch(name){
    case "listen": return {
      EA_brow_surprised:.32*pulse(.24,.23), EA_relaxed_eye:.17*pulse(.63,.28),
      EA_happy_mouth:.18+.23*pulse(.56,.38),
    }
    case "think": return {
      EA_brow_sad:.24*pulse(.42,.38), EA_relaxed_eye:.29*pulse(.51,.36),
      EA_happy_mouth:.18-.12*pulse(.38,.32)+.12*pulse(.8,.19),
    }
    case "talk": return {
      EA_brow_happy:.28*pulse(.23,.21)+.16*pulse(.72,.22),
      EA_happy_eye:.13*pulse(.33,.26), EA_happy_mouth:.18+.14*pulse(.54,.39),
    }
    case "chat": return {
      EA_brow_happy:.34*pulse(.35,.31), EA_happy_eye:.24*pulse(.46,.36),
      EA_happy_mouth:.18+.28*pulse(.39,.38)+.1*pulse(.8,.18),
    }
    case "explain": return {
      EA_brow_surprised:.3*pulse(.26,.23), EA_brow_happy:.24*pulse(.66,.28),
      EA_happy_mouth:.18+.19*pulse(.74,.25),
    }
  }
}

// Keep the projection on the floor, scaling around the shoes rather than the scene origin.
export function groundShadow([x,y,z],settle=0){
  const lift=Math.max(0,Math.min(1,(y-.03)/.11))
  const depth=1+.72*settle+.12*lift
  return {
    scale:[1+.43*settle+.12*lift,1,depth],
    translation:[x*.55,0,shadowCenter*(1-depth)+z*.65],
  }
}
