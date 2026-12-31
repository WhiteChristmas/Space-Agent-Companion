import test from "node:test"
import assert from "node:assert/strict"
import {face,fringe,curl,back,hand,fluke,irisPalette,noseUV} from "./whale_sculpt.mjs"
import {makeTrim,refineHands,removeOldTrim} from "./whale_trim.mjs"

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
  assert.ok(chin>1.04&&chin<1.16)
  assert.ok(lips>.62&&lips<.73)
  assert.ok(face([.078,1.499,.314])[0]<.074)
  assert.ok(face([.041,1.517,.327])[1]>1.518)
  assert.deepEqual(face([.13,1.5,.32]),[.13,1.5,.32])
})

test("iris keeps a dark pupil and soft blue lower rim",()=>{
  const upper=irisPalette(0,-.72),lower=irisPalette(0,.72)
  assert.ok(lower[2]>upper[2]+100)
  assert.ok(irisPalette(0,0)[1]<60)
  assert.ok(irisPalette(0,.98)[2]>175)
  for(const value of [...upper,...lower])assert.ok(Number.isInteger(value)&&value>=0&&value<=255)
})

test("nose UV correction stays inside both cheeks and off the lips",()=>{
  const a=noseUV([.001,1.479,.365],[.002,.86])
  const b=noseUV([-.001,1.479,.365],[.31,.70])
  assert.ok(a[0]>.002&&a[1]<.86&&b[0]>.31&&b[1]>.70)
  for(const p of [[0,1.452,.35],[.041,1.501,.33],[.03,1.478,.36]]){
    assert.deepEqual(noseUV(p,[.5,.5]),[.5,.5])
  }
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

test("sculpt preserves local orientation in the facial and hair volumes",()=>{
  for(const [fn,start,end] of [[face,1.42,1.55],[fringe,1.45,1.63],[back,1,1.4],[curl,1.24,1.52]]){
    const step=fn===face ? .006 : .014
    for(let x=-.21;x<.21;x+=step)for(let y=start;y<end;y+=step)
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
