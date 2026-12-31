import test from "node:test"
import assert from "node:assert/strict"
import {face,fringe,curl,back} from "./whale_sculpt.mjs"

test("cheeks remain symmetric, chin lifts, orbit opens and ears stay fixed",()=>{
  const mirror=([x,y,z])=>[-x,y,z]
  for(const p of [[.041,1.5,.327],[.038,1.455,.32],[.01,1.42,.33]]){
    assert.deepEqual(face(mirror(p)),mirror(face(p)))
  }
  assert.ok(face([.038,1.455,.32])[0]>.042)
  const lift=face([0,1.42,.33])[1]-1.42
  assert.ok(lift>.0025 && lift<.0055)
  assert.ok(face([.041,1.517,.327])[1]>1.518)
  assert.deepEqual(face([.13,1.5,.32]),[.13,1.5,.32])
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
