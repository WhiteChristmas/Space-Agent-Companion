// Local portrait audit, using the same bind coordinates and dependencies
// as check_vrm_motion. No renderer, camera access or animation playback.
import assert from "node:assert/strict"
import * as T from "../build/seatqa/node_modules/three/build/three.module.js"
import {MeshBVH} from "../build/seatqa/node_modules/three-mesh-bvh/src/index.js"
import {irisProbes} from "./whale_profile.mjs"

// A tip can poke through a closed lid even with the entire pupil hidden.
// Include each vertex, each unique edge midpoint and every face centre.
function samples(pos,indices){
  const points=[],edges=new Set()
  const vertex=i=>new T.Vector3().fromArray(pos,i*3)
  for(const i of new Set(indices))points.push(vertex(i))
  for(let i=0;i<indices.length;i+=3){
    const centre=new T.Vector3()
    for(let k=0;k<3;k++){
      const a=indices[i+k],b=indices[i+(k+1)%3]
      centre.add(vertex(a))
      const key=Math.min(a,b)*pos.length+Math.max(a,b)
      if(edges.has(key))continue
      edges.add(key)
      points.push(vertex(a).lerp(vertex(b),.5))
    }
    points.push(centre.multiplyScalar(1/3))
  }
  return points
}

export function checkGaze(doc,arrays,nodes,inverseBind){
  const mesh=doc.meshes[doc.nodes.find(n=>n.name==="Head").mesh]
  const face=mesh.primitives.find(p=>doc.materials[p.material].name==="WhaleFace")
  const iris=doc.meshes.find(m=>m.name==="WhaleIris")?.primitives[0]
  assert.ok(face&&iris,"Expected the painted portrait study")
  const base=arrays[face.attributes.POSITION],indices=arrays[face.indices]
  const colors=arrays[face.attributes.COLOR_0],uv=arrays[face.attributes.TEXCOORD_0]
  const whites=[],lids=[]
  for(let i=0;i<indices.length;i+=3){
    // Sclera uses the white band of the face map with pale vertex tint.
    // Never use it to occlude itself or to count a hidden iris as covered.
    const v=indices[i]
    const group=uv[2*v+1]<.1&&colors[4*v+2]>120?whites:lids
    group.push(indices[i],indices[i+1],indices[i+2])
  }
  assert.ok(whites.length&&lids.length,"Missing eye surface")
  const surface=(pos,triangles)=>new MeshBVH(new T.BufferGeometry()
    .setAttribute("position",new T.BufferAttribute(pos,3)).setIndex(triangles.slice()))
  const open=surface(base,Array.from(indices))
  const closed=["EA_blink","EA_blink_L","EA_blink_R"].map(name=>{
    const delta=arrays[face.targets[mesh.extras.targetNames.indexOf(name)].POSITION]
    const pos=base.map((v,i)=>v+delta[i])
    return {name,tree:surface(pos,lids),white:samples(pos,whites)}
  })
  const views=[]
  for(const yaw of [-28,0,28])for(const pitch of [-15,0,15])for(const side of [-1,1]){
    views.push(new T.Vector3(.032*side,0,.65)
      .applyEuler(new T.Euler(pitch*Math.PI/180,yaw*Math.PI/180,0))
      .add(new T.Vector3(0,1.505,.325)))
  }
  const ray=new T.Ray()
  function visible(tree,p,view){
    ray.origin.copy(p)
    ray.direction.subVectors(view,p).normalize()
    return !tree.raycastFirst(ray,T.DoubleSide,0,.18)
  }

  const tracks=new Map()
  for(const name of ["gazeLevel","gazePitch"]){
    const clip=doc.animations.find(c=>c.name===name)
    assert.equal(clip?.channels.length,2,"Missing "+name)
    for(const {target,sampler} of clip.channels){
      const s=clip.samplers[sampler]
      assert.deepEqual([...arrays[s.input]],[0,.5,1])
      assert.equal(s.interpolation??"LINEAR","LINEAR")
      tracks.set(target.node+":"+target.path,arrays[s.output])
    }
  }
  const rest=arrays[iris.attributes.POSITION],disc=samples(rest,arrays[iris.indices])
  const probes=irisProbes(rest,arrays[iris.attributes.TEXCOORD_0])
  const joints=arrays[iris.attributes.JOINTS_0],weights=arrays[iris.attributes.WEIGHTS_0]
  const levels=[-1,-.5,0,.5,1]
  let whiteLeaks=0,irisLeaks=0,openChecks=0,minVisible=9
  for(const side of [-1,1]){
    const inEye=p=>Math.sign(p.x)===side
    const ring=probes.filter(p=>p.side===side)
    const joint=joints[4*ring[0].vertex],id=doc.skins[0].joints[joint]
    for(let i=0;i<rest.length/3;i++)if(Math.sign(rest[3*i])===side){
      assert.ok(joints[4*i]===joint&&weights[4*i]===1,"Iris must follow a single eye joint")
    }
    const translation=tracks.get(id+":translation"),rotation=tracks.get(id+":rotation")
    assert.ok(translation&&rotation,"Missing eye transform")
    if(doc.asset.extras.proportions54){
      const neutral=new T.Vector3().fromArray(translation,3)
      assert.ok(neutral.distanceTo(nodes[id].position)<1e-6,"Neutral gaze must match the new eye bind")
    }
    const blink=closed.filter(l=>l.name==="EA_blink"||l.name===(side>0?"EA_blink_L":"EA_blink_R"))
    for(const lid of blink)for(const p of lid.white.filter(inEye))for(const view of views){
      if(visible(lid.tree,p,view))whiteLeaks++
    }
    for(const x of levels)for(const y of levels){
      // Reproduce glTF LINEAR translation and quaternion interpolation
      // without changing the node state used by the motion tests.
      const t=new T.Vector3().fromArray(translation,3)
        .lerp(new T.Vector3().fromArray(translation,x<0?0:6),Math.abs(x))
      const q=new T.Quaternion().fromArray(rotation,4)
        .slerp(new T.Quaternion().fromArray(rotation,y<0?0:8),Math.abs(y))
      const transform=new T.Matrix4().compose(t,q,nodes[id].scale)
        .premultiply(nodes[id].parent.matrixWorld).multiply(inverseBind[joint])
      const points=ring.map(p=>new T.Vector3().fromArray(rest,p.vertex*3).applyMatrix4(transform))
      const centre=ring.findIndex(p=>p.centre)
      const shift=points[centre].clone().sub(new T.Vector3().fromArray(rest,ring[centre].vertex*3))
      assert.ok(!x||shift.x*x>.0005,"Horizontal gaze stuck or reversed")
      assert.ok(!y||shift.y*y>.0005,"Vertical gaze stuck or reversed")
      for(const view of views){
        const seen=points.map(p=>visible(open,p,view))
        assert.ok(seen[centre],`Pupil occluded at ${side} / ${x},${y}`)
        minVisible=Math.min(minVisible,seen.filter(Boolean).length)
        openChecks++
      }
      for(const sample of disc.filter(inEye)){
        const p=sample.clone().applyMatrix4(transform)
        for(const lid of blink)for(const view of views)if(visible(lid.tree,p,view))irisLeaks++
      }
    }
  }
  console.log("Eye coverage",{openChecks,minVisible,irisLeaks,whiteLeaks})
  assert.ok(minVisible>=6,"Too much of the open iris is hidden")
  assert.equal(irisLeaks+whiteLeaks,0,"Eye surface visible through a closed lid")
}
