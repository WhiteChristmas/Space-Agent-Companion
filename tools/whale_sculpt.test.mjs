import test from "node:test"
import assert from "node:assert/strict"
import {face,fringe,curl,back,hand,fluke,irisPalette,closeLid,neckline,silhouette} from "./whale_sculpt.mjs"
import {createPaint,skinColor} from "./whale_face_paint.mjs"
import {makeTrim,refineHands,removeOldTrim} from "./whale_trim.mjs"
import {inkHull,strandColor,wisps} from "./whale_ink.mjs"
import {profileAt,checkProfile,checkLips,speechProfiles,irisProbes,headLandmarks} from "./whale_profile.mjs"

test("lace clears the chin without flattening the pearl or shifting the sleeves",()=>{
  const lace=neckline([0,1.429,.28])
  assert.ok(1.415-lace[1]>.010)
  const pearl=[[0,1.366,.313],[.017,1.405,.341]]
  for(const p of pearl){
    const [x,y,z]=neckline(p)
    assert.equal(x,p[0])
    assert.ok(Math.abs(y-p[1]+.016)<1e-7&&Math.abs(z-p[2]-.00768)<1e-7)
  }
  for(const p of [[.15,1.389,.23],[-.39,1.42,.25],[0,1.24,.36]])assert.deepEqual(neckline(p),p)
  for(let y=1.29;y<1.44;y+=.001){
    assert.ok(neckline([0,y+.001,.28])[1]>neckline([0,y,.28])[1])
  }
})

test("both lids cover the outer iris without moving the opposite eye during a wink",()=>{
  for(const side of [1,-1]){
    const point=[side*.058,1.4995,.324]
    const wink=side>0?"EA_blink_L":"EA_blink_R"
    const other=side>0?"EA_blink_R":"EA_blink_L"
    const upper=closeLid("skin",wink,1.515,point)
    const lower=closeLid("skin",wink,1.484,point)
    assert.ok(upper[1]<point[1]&&lower[1]>point[1])
    assert.ok(upper[2]>point[2]+.002&&lower[2]===upper[2])
    assert.deepEqual(upper,closeLid("skin","EA_blink",1.515,point))
    for(const part of ["liner","skin","white"]){
      assert.deepEqual(closeLid(part,other,1.515,point),point)
      assert.deepEqual(closeLid(part,"EA_aa",1.515,point),point)
    }
    const corner=[side*.066,1.503,.311]
    const white=closeLid("white",wink,1.49,corner)
    assert.ok(Math.abs(white[0])<.064)
    assert.deepEqual(white.slice(1),corner.slice(1))
  }
})

test("blink correction stays off the back of the head, mouth and accessories",()=>{
  const behind=[.056,1.501,.27],lip=[.016,1.456,.35],bow=[.136,1.535,.27]
  assert.deepEqual(closeLid("skin","EA_blink",1.51,behind),behind)
  assert.deepEqual(closeLid("skin","EA_blink",1.456,lip),lip)
  assert.deepEqual(closeLid("ribbon","EA_blink",1.51,bow),bow)
})

test("iris visibility probes distinguish the two eyes even with shared UVs",()=>{
  const pos=[],uv=[]
  for(let i=0;i<=8;i++){
    const angle=i*Math.PI/4,radius=i===8?0:.2
    for(const side of [1,-1]){
      pos.push(side*.042,1.505,.325)
      uv.push(.5+radius*Math.cos(angle),.5+radius*Math.sin(angle))
    }
  }
  const points=irisProbes(pos,uv)
  assert.equal(points.length,18)
  assert.deepEqual(points.filter(p=>p.centre).map(p=>p.vertex),[17,16])
  for(const p of points)assert.equal(Math.sign(pos[p.vertex*3]),p.side)
  assert.throws(()=>irisProbes(pos.map(Math.abs),uv),/Missing iris probe/)
  assert.throws(()=>irisProbes(pos,uv.map(()=>.5)),/Missing iris probe/)
})

test("talk samples retain authored expressions while vowels overlap an automatic blink",()=>{
  const names=["EA_happy_mouth","EA_oh","EA_aa","EA_ee","EA_ih","EA_ou","EA_blink"]
  const clip={name:"talk",channels:[{target:{path:"weights",node:0},sampler:0}],
    samplers:[{input:0,output:1}]}
  const doc={animations:[clip],nodes:[{name:"Head"}]}
  const times=[0,.09,.15],data=times.flatMap(()=>[.25,0,0,0,0,0,0])
  const samples=[...speechProfiles(doc,[times,data],names)]
  assert.equal(samples.length,9)
  assert.deepEqual(samples.slice(6).map(s=>s.weights[6]),[0,.5,1])
  for(const {weights} of samples.slice(6)){
    assert.equal(weights[0],.25)
    assert.ok(weights[2]>0&&weights[4]>0)
  }
  assert.equal(data[6],0)
  assert.throws(()=>[...speechProfiles(doc,[[0,.09,.09],data],names)],/timeline/)
  data[8]=NaN
  assert.throws(()=>[...speechProfiles(doc,[times,data],names)],/Invalid talk weights/)
})

test("lip centre rejects blink displacement and missing vowel movement",()=>{
  const pos=[0,1.45,.35, 0,1.448,.35, .025,1.465,.34]
  const blink=[0,0,0, 0,0,0, 0,.001,0]
  const vowels=[["EA_ih",[0,.003,0, 0,-.002,0, 0,0,0]]]
  checkLips(pos,blink,vowels)
  assert.throws(()=>checkLips(pos,blink,[["EA_ih",blink]]),/EA_ih/)
  blink[2]=.0002
  assert.throws(()=>checkLips(pos,blink,vowels),/Blink moves lip/)
})

test("face sections interpolate both edges and exclude the back of the head",()=>{
  const pos=[-.04,1,.30, .06,1,.30, 0,2,.30, -.095,1,.18, .095,1,.18, 0,2,.18]
  assert.deepEqual(profileAt(pos,[0,1,2,3,4,5],1500),[20,30])
  assert.deepEqual(profileAt(pos,[2,1,0],1000),[40,60])
  assert.throws(()=>profileAt(pos,[3,4,5],1500),/Missing face section/)
})

test("V54 measures the same jaw and eyelash landmarks around the fixed chin",()=>{
  const doc={asset:{extras:{remaster:"Whale portrait study 53"}}}
  assert.deepEqual(headLandmarks(doc)(-40,1500),[-40,1500])
  doc.asset.extras.remaster="Whale portrait study 54"
  assert.throws(()=>headLandmarks(doc),/head scale/)
  doc.asset.extras.proportions54={headScale:1.067}
  const point=headLandmarks(doc)
  assert.deepEqual(point(0,1415),[0,1415])
  const [x,y]=point(-40,1500)
  assert.ok(Math.abs(x+42.68)<1e-6 && Math.abs(y-1505.695)<1e-6)
  doc.asset.extras.proportions54.headScale=1
  assert.throws(()=>headLandmarks(doc),/head scale/)
})

test("export checks catch one drifting jaw key even when the rest pose passes",()=>{
  const names=Array.from({length:23},(_,i)=>"key"+i)
  const vertices=[],indices=[]
  for(const [h,w] of [[1424,25],[1436,42],[1448,54],[1460,63],[1472,67]]){
    const i=vertices.length/3
    vertices.push(-w/1000,h/1000,.30,w/1000,h/1000,.30,0,(h+1)/1000,.30)
    indices.push(i,i+1,i+2)
  }
  const outline=vertices.map((x,i)=>i%3?x:x+Math.sign(x)*.001)
  const zero=vertices.map(()=>0)
  const arrays=[vertices,outline,indices,zero,zero.slice()]
  const primitives=[0,1].map(material=>({material,attributes:{POSITION:material},
    indices:2,targets:names.map(()=>({POSITION:3}))}))
  const doc={nodes:[{name:"Head",mesh:0}],meshes:[{extras:{targetNames:names},primitives}],
    materials:[{name:"Material_head.001"},{name:"WhaleJawLine"}]}
  assert.equal(checkProfile(doc,arrays).length,5)
  primitives[1].targets[22].POSITION=4
  arrays[4][3]=-.002
  assert.throws(()=>checkProfile(doc,arrays),/key22 at 1424 mm \(right\): outline offset/)
})

test("outline reverses winding, skips unpainted faces and preserves skin weights",()=>{
  const p={
    POSITION:[0,0,0, 1,0,0, 0,1,0, 1,1,0],
    NORMAL:Array(4).fill([0,0,1]).flat(),
    JOINTS_0:[1,2,3,4].flatMap(i=>[i,7,0,0]),
    WEIGHTS_0:Array(4).fill([.75,.25,0,0]).flat(),
  }
  const {ids,points,triangles,joints,weights}=inkHull(p,[0,1,2,2,1,3],(x,y)=>x||y?0:.01)
  assert.equal(ids.size,3)
  assert.deepEqual(triangles,[ids.get(0),ids.get(2),ids.get(1)])
  assert.deepEqual(points,[0,0,.01,0,1,0,1,0,0])
  for(const [src,dst] of ids){
    assert.deepEqual(joints.slice(4*dst,4*dst+4),[src+1,7,0,0])
    assert.deepEqual(weights.slice(4*dst,4*dst+4),[.75,.25,0,0])
  }
})

test("fine hair tapers to closed rings and follows only the head joint",()=>{
  const p={POSITION:[],NORMAL:[],TEXCOORD_0:[],COLOR_0:[],JOINTS_0:[],WEIGHTS_0:[]}
  const indices=[]
  wisps(p,indices,19)
  const count=p.POSITION.length/3
  assert.equal(count,570)
  assert.equal(indices.length,1080*3)
  assert.ok(indices.every(i=>i>=0&&i<count))
  assert.ok(p.POSITION.every(Number.isFinite))
  const diameter=i=>Math.hypot(...[0,1,2].map(k=>p.POSITION[3*i+k]-p.POSITION[3*i+9+k]))
  for(let i=0;i<count;i++){
    if(i%114===0)assert.ok(diameter(i+108)<.06*diameter(i))
    assert.ok(Math.abs(Math.hypot(...p.NORMAL.slice(3*i,3*i+3))-1)<1e-6)
    assert.deepEqual(p.JOINTS_0.slice(4*i,4*i+4),[19,0,0,0])
    assert.deepEqual(p.WEIGHTS_0.slice(4*i,4*i+4),[1,0,0,0])
  }
})

test("crown glints, warm fringe ends and blue lower locks remain distinct",()=>{
  assert.ok(strandColor(-4,1586)[1]>strandColor(-4,1545)[1]+50)
  assert.ok(strandColor(0,1504)[0]>strandColor(60,1504)[0]+40)
  assert.ok(strandColor(0,1100)[2]>strandColor(0,1300)[2])
  for(let y=960;y<=1760;y+=7)for(let x=-160;x<=160;x+=7){
    assert.ok(strandColor(x,y).every(c=>Number.isInteger(c)&&c>=0&&c<=255))
  }
})

test("temple wisps stay outside the near iris as the face turns",()=>{
  const attrs={POSITION:[],NORMAL:[],TEXCOORD_0:[],COLOR_0:[],JOINTS_0:[],WEIGHTS_0:[]}
  wisps(attrs,[],19)
  const sides=new Set()
  for(let i=0;i<attrs.POSITION.length;i+=3){
    const [x,y,z]=attrs.POSITION.slice(i,i+3)
    if(Math.abs(x)<.055||y>1.518)continue
    sides.add(Math.sign(x))
    // Orthographic projection relative to the near eye in the rest mesh.
    for(const angle of [0,22,45,72]){
      const yaw=angle*Math.PI/180
      const gap=(Math.abs(x)-.041)*Math.cos(yaw)+(.33-z)*Math.sin(yaw)
      assert.ok(gap>.020,`Temple strand at ${x},${y},${z} approaches iris at ${angle} degrees`)
    }
  }
  assert.equal(sides.size,2)
})

test("trim has continuous pleats and no mixed forearm or head influences",()=>{
  const {pos,indices,joints,weights,normals,colors}=makeTrim(31,44,9)
  const count=pos.length/3
  assert.equal(colors.length,count*4)
  assert.equal(normals.length,count*3)
  assert.equal(weights.length,count*4)
  const edges=new Map()
  for(let i=0;i<indices.length;i+=3){
    const tri=indices.slice(i,i+3)
    assert.equal(new Set(tri).size,3)
    for(let k=0;k<3;k++){
      const a=tri[k],b=tri[(k+1)%3]
      assert.ok(a>=0&&a<count)
      assert.equal(joints[a*4],joints[b*4])
      const key=Math.min(a,b)*count+Math.max(a,b)
      edges.set(key,(edges.get(key)||0)+1)
    }
  }
  assert.ok([...edges.values()].every(n=>n===1||n===2))
  // Two open seams per cuff and one at the hidden back of the stone.
  assert.equal([...edges.values()].filter(n=>n===1).length,432)
  for(let i=0;i<count;i++){
    const x=pos[3*i]
    assert.equal(joints[4*i],x>.5?31:x<-.5?44:9)
    assert.deepEqual(weights.slice(4*i,4*i+4),[1,0,0,0])
    assert.ok(Math.abs(Math.hypot(...normals.slice(3*i,3*i+3))-1)<1e-5)
  }
})

test("trim removal keeps the entire sleeve even when it extends into the cuff",()=>{
  const p=[.511,1.28,.2,.558,1.28,.2,.55,1.27,.2,.57,1.28,.2,
    .55,1.28,.23,.58,1.3,.25,.59,1.29,.26]
  assert.deepEqual(removeOldTrim(p,[0,1,2,1,2,3,4,5,6]),[0,1,2,1,2,3])
})

test("shared hand edges split once, normals and skin weights stay normalized",()=>{
  const mesh={
    POSITION:[.61,0,0,.62,0,0,.62,.01,0,.61,.01,0],
    NORMAL:Array(4).fill([0,0,1]).flat(),TEXCOORD_0:[0,0,1,0,1,1,0,1],
    JOINTS_0:[1,2,3,4,1,2,3,4,5,6,7,8,5,6,7,8],
    WEIGHTS_0:Array(4).fill([.55,.25,.15,.05]).flat(),
  }
  const triangles=refineHands(mesh,[0,1,2,0,2,3])
  assert.equal(triangles.length,24)
  assert.equal(mesh.POSITION.length/3,9)
  for(let i=4;i<9;i++){
    assert.deepEqual(mesh.NORMAL.slice(3*i,3*i+3),[0,0,1])
    const sum=mesh.WEIGHTS_0.slice(4*i,4*i+4).reduce((s,n)=>s+n,0)
    assert.ok(Math.abs(1-sum)<1e-6)
  }
})

test("finger splay and wider flukes preserve wrist and tail attachments",()=>{
  for(const x of [-.589,.589])assert.deepEqual(hand([x,1.286,.239]),[x,1.286,.239])
  assert.ok(hand([.745,1.28,.261])[2]>.264)
  assert.ok(hand([.733,1.28,.205])[2]<.203)
  assert.deepEqual(fluke([0,.94,.18]),[0,.94,.18])
  const inner=fluke([.33,.916,-.59]),outer=fluke([.66,.942,-.22])
  assert.ok(outer[0]-inner[0]>.39 && outer[1]>inner[1])
})

test("cheeks remain symmetric and lower face keeps the portrait proportions",()=>{
  const mirror=([x,y,z])=>[-x,y,z]
  for(const p of [[.041,1.5,.327],[.038,1.455,.32],[.01,1.42,.33]]){
    assert.deepEqual(face(mirror(p)),mirror(face(p)))
  }
  assert.ok(face([.038,1.455,.32])[0]>.042)
  // Use eye spacing as the scale, independent of the camera and preview size.
  const [x,y]=face([.041,1.501,.327])
  const chin=(y-face([0,1.42,.33])[1])/(2*x)
  const lips=(y-face([0,1.452,.348])[1])/(2*x)
  assert.ok(chin>1.01&&chin<1.04)
  assert.ok(lips>.62&&lips<.73)
  assert.ok(face([.078,1.499,.314])[0]<.074)
  assert.ok(face([.041,1.517,.327])[1]>1.518)
  assert.deepEqual(face([.13,1.5,.32]),[.13,1.5,.32])
})

test("cheek volume holds below the eyes and tapers through the jaw",()=>{
  // Sample the rest mesh from cheekbone to chin, in millimetres.
  const profile=[[61,1472,301],[52,1454,315],[33,1433,315],[12,1420,325]]
  const width=profile.map(p=>face(p.map(v=>v/1000))[0]*1000)
  assert.ok(width[0]>66&&width[0]<69)
  assert.ok(width[1]>55&&width[1]<57)
  assert.ok(width[2]>32&&width[2]<34)
  assert.ok(width[3]>11&&width[3]<13)
  // Keep the front points of the two curled locks clear of the lower lid.
  for(const lock of [fringe,curl]){
    const [x,y,z]=lock([.052,1.478,.341])
    assert.ok(x>.061&&y<1.478&&z<.332)
  }
})

test("iris keeps a dark pupil and soft blue lower rim",()=>{
  const upper=irisPalette(0,-.72),lower=irisPalette(0,.72)
  assert.ok(lower[2]>upper[2]+100)
  assert.ok(irisPalette(0,0)[1]<60)
  assert.ok(irisPalette(0,.98)[2]>175)
  for(const value of [...upper,...lower])assert.ok(Number.isInteger(value)&&value>=0&&value<=255)
})

test("cheeks match across the seam and the nose mark stays clear of the bridge",()=>{
  const base=skinColor(0,1450)
  // Allow the very end of the fringe gradient, but no dark vertical stripe.
  for(let y=1486;y<=1495;y++){
    assert.ok(skinColor(0,y).every((c,i)=>Math.abs(c-base[i])<=2))
  }
  assert.ok(skinColor(0,1414)[1]<base[1]-15)
  assert.deepEqual(skinColor(47,1473),skinColor(-47,1473))
  assert.ok(skinColor(47,1473)[1]<base[1]-35)
  assert.ok(skinColor(-1,1477)[0]<base[0]-50)
  assert.deepEqual(skinColor(2,1479),[255,255,255])
})

test("skin and lip patch share a map while trim keeps separate UVs and morph references",()=>{
  const doc={materials:[{name:"original"}],textures:[],accessors:[]}
  const append=data=>doc.accessors.push({data})-1
  const images={appendBytes:()=>0,rgbPng:(w,h,pixels)=>pixels}
  const paint=createPaint(doc,images,append)
  const p={material:0,attributes:{POSITION:15,TEXCOORD_0:16},targets:[{POSITION:17}]}
  const lips={attributes:{}}
  const pos=new Float32Array(9*3).fill(0)
  for(let i=1;i<pos.length;i+=3)pos[i]=1.45
  const labels=["skin","ribbon","spark"].flatMap(x=>[x,x,x])
  const trim=paint(p,pos,labels,[0,1,2,3,4,5,6,7,8])
  paint(lips,pos.slice(0,9))
  const data=id=>doc.accessors[id].data
  assert.deepEqual([...data(p.indices)],[0,1,2])
  assert.deepEqual([...data(trim.indices)],[3,4,5])
  assert.equal(trim.material,0)
  assert.equal(trim.attributes.TEXCOORD_0,16)
  assert.equal(lips.material,p.material)
  assert.deepEqual(data(lips.attributes.TEXCOORD_0),data(p.attributes.TEXCOORD_0).slice(0,6))
  assert.ok(doc.accessors[p.attributes.COLOR_0].normalized)
  trim.targets[0].POSITION=18
  assert.equal(p.targets[0].POSITION,17)
  assert.throws(()=>paint(p,pos,labels,[0,1,3]),/Split face island/)
})

test("hair roots remain fixed and locks clear the bib",()=>{
  for(const fn of [curl,fringe,back]){
    const root=[.08,1.61,.28]
    assert.deepEqual(fn(root),root)
  }
  assert.ok(curl([.061,1.25,.41])[1]>1.32)
  assert.ok(fringe([.01,1.5,.37])[1]>1.51)
  assert.ok(back([-.21,1.09,.1])[0]<-.34)
})

test("the inner ringlet bends below the chin and the fringe clears the upper lashes",()=>{
  for(const side of [-1,1]){
    const [x,y,z]=curl([side*.030,1.411,.38])
    assert.ok(side*x>.050&&y<1.410&&z<.350)
  }
  assert.ok(fringe([-.055,1.515,.332])[1]>1.521)
  assert.ok(fringe([.023,1.502,.351])[1]>1.520)
})

test("waist rises while the lap, collar and wrist stay anchored",()=>{
  const [x,y]=silhouette([.09,1.102,.25])
  assert.ok(x>.075&&x<.078&&Math.abs(y-1.121)<1e-6)
  for(const point of [[.15,.89,.4],[.58,1.28,.22],[0,1.41,.25]]){
    assert.ok(Math.hypot(...silhouette(point).map((v,i)=>v-point[i]))<.00001)
  }
  const sleeve=silhouette([.24,1.37,.28])
  assert.ok(sleeve[1]<1.36&&sleeve[2]<.275)
})

test("sculpt preserves local orientation in the facial, hair and clothing volumes",()=>{
  for(const [fn,start,end] of [[silhouette,.93,1.43],[face,1.42,1.55],[fringe,1.45,1.63],[back,1,1.4],[curl,1.24,1.52]]){
    const step=fn===face ? .006 : .014
    const extent=fn===silhouette ? .39 : .21
    for(let x=-extent;x<extent;x+=step)for(let y=start;y<end;y+=step)
      for(let z=.1;z<.42;z+=step){
        const p=[x,y,z],q=fn(p)
        const [a,b,c]=p.map((v,i)=>{
          const d=p.slice()
          d[i]+=.00001
          return fn(d).map((r,k)=>(r-q[k])*1e5)
        })
        const det=a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0])
        assert.ok(det>.12,fn.name+" folds at "+p)
      }
  }
})
