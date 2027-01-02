// Offline triangle tests for the local DeepSeek VRM export. Same dependencies as check_whale_seat.
import {deliveryVersions,groundedStudies} from "./whale_mobile.mjs"
import {skirtWeights} from "./whale_seated_tracks.mjs"
import {restorePicoChannels} from "./whale_pico_channels.mjs"
import {WhaleDynamics} from "../desktop/dynamics.mjs"
import {checkProfile,headLandmarks,irisProbes} from "./whale_profile.mjs"
import {checkGaze} from "./whale_gaze.mjs"
import {GazeExpressionController} from "../desktop/gazeController.mjs"
import assert from "node:assert/strict"
import {inflateSync} from "node:zlib"
import {canPullHem,vrmHemJoints} from "../desktop/hem.mjs"
import fs from "node:fs"
import * as T from "../build/seatqa/node_modules/three/build/three.module.js"
import {MeshBVH} from "../build/seatqa/node_modules/three-mesh-bvh/src/index.js"

const file=process.argv[2]||"app/src/main/assets/whale-portrait.glb"
const data=fs.readFileSync(file),end=20+data.readUInt32LE(12)
const j=JSON.parse(data.toString("utf8",20,end))
restorePicoChannels(j)
assert.equal(j.asset.extras?.vrm,true,"Expected the VRM whale export")
const arrays=j.accessors.map(a=>{
  if(a.bufferView==null)return
  const v=j.bufferViews[a.bufferView]
  assert.ok(!v.byteStride,"Expected packed VRM accessors")
  const C={5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array}[a.componentType]
  if(C)return new C(data.buffer,data.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),
    a.count*({SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[a.type]))
})
if(process.argv.includes("--face")){
  console.log("Chin to cheek L/R (mm), rest + 23 morphs checked",checkProfile(j,arrays,true))
  checkClosedLashes()
}

// Scan the actual front surface, so a dark lash folded inside the eyelid
// cannot pass by retaining its original colour or vertex count.
function checkClosedLashes(){
  const point=headLandmarks(j)
  const mesh=j.meshes[j.nodes.find(n=>n.name==="Head").mesh]
  const skin=mesh.primitives.find(p=>j.materials[p.material].name==="WhaleFace")
  if(!skin)return // Earlier studies used the original painted lids.
  const pos=arrays[skin.attributes.POSITION],color=arrays[skin.attributes.COLOR_0]
  const ray=new T.Ray(new T.Vector3(),new T.Vector3(0,0,-1))
  let samples=0
  for(const [name,sides] of [["EA_blink",[-1,1]],["EA_blink_L",[1]],["EA_blink_R",[-1]]]){
    const delta=arrays[skin.targets[mesh.extras.targetNames.indexOf(name)].POSITION]
    const geometry=new T.BufferGeometry()
    geometry.setAttribute("position",new T.BufferAttribute(pos.map((x,i)=>x+delta[i]),3))
    // The BVH is allowed to reorder only this copy of the triangles.
    geometry.setIndex(new T.BufferAttribute(arrays[skin.indices].slice(),1))
    const tree=new MeshBVH(geometry)
    for(const side of sides)for(let mm=24;mm<=64;mm+=5){
      let streak=0,longest=0
      for(let y=1496;y<=1510;y+=.5){
        const [x,h]=point(side*mm,y)
        ray.origin.set(x/1000,h/1000,.45)
        const hit=tree.raycastFirst(ray,T.DoubleSide,0,.16)
        // Eyeliner is the only dark vertex colour in this band.
        streak=hit&&color[4*hit.face.a]<32?streak+1:0
        longest=Math.max(longest,streak)
      }
      assert.ok(longest>=3,`${name}: lash hidden at ${side*mm} mm`)
      samples++
    }
    geometry.dispose()
  }
  console.log("Visible closed lash sections",samples)
}
const nodes=j.nodes.map(n=>{
  const o=new T.Object3D()
  if(n.translation)o.position.fromArray(n.translation)
  if(n.rotation)o.quaternion.fromArray(n.rotation)
  if(n.scale)o.scale.fromArray(n.scale)
  if(n.scale)o.scale.fromArray(n.scale)
  return o
})
j.nodes.forEach((n,i)=>n.children?.forEach(k=>nodes[i].add(nodes[k])))
const roots=nodes.filter(o=>!o.parent)
const skin=j.skins[0],names=skin.joints.map(i=>j.nodes[i].name)
const inv=skin.joints.map((_,i)=>new T.Matrix4().fromArray(arrays[skin.inverseBindMatrices],16*i))
const mats=inv.map(()=>new T.Matrix4())
// The headset fast path targets Body and Spring_59_skirt only. Validate
// ancestor influence too, including hands, sleeves and all child folds.
const owner=skin.joints.map(i=>{
  for(let o=nodes[i];o;o=o.parent){
    const name=j.nodes[nodes.indexOf(o)].name
    if(/^shoulder\./.test(name))return "Body"
    if(/^DS_skirt/.test(name))return "Spring_59_skirt"
  }
})
for(const node of j.nodes.filter(n=>n.skin!=null)){
  for(const p of j.meshes[node.mesh].primitives){
    const joints=arrays[p.attributes.JOINTS_0], weights=arrays[p.attributes.WEIGHTS_0]
    for(let i=0;i<joints.length;i++){
      const target=owner[joints[i]]
      if(target&&weights[i]>0)assert.equal(node.name,target,"Revisit the scoped VRM pose writes")
    }
  }
}
// Check both halves of the generated RGB atlas relative to the actual knee.
const knee=inv[names.indexOf("lower_leg.L")].clone().invert().elements[13]
const material=j.materials.find(m=>m.name==="WhaleStockingsBriefs")
const tex=j.textures[material.pbrMetallicRoughness.baseColorTexture.index]
const view=j.bufferViews[j.images[tex.source].bufferView]
const png=data.subarray(end+8+view.byteOffset,end+8+view.byteOffset+view.byteLength)
assert.equal(png.readUInt32BE(16),1024)
const raw=inflateSync(png.subarray(41,41+png.readUInt32BE(33)))
for(const x of [256,768]){
  const pixel=y=>1+x*3+Math.round((1-y/1.04)*1023)*(1+1024*3)
  for(const h of [0,.05,.085])assert.ok(raw[pixel(knee+h)+2]>240,"White knit missing")
  assert.ok(raw[pixel(knee+.099)]<raw[pixel(knee+.085)]-10,"Missing cuff edge")
  assert.ok(raw[pixel(knee+.12)+2]<220,"Cuff too high")
}
const groups={}
const meshes=[]
// V37+ includes sleeves even in forced overlays. Keep --sleeves for old exports.
const overlays=process.argv.includes("--overlays")
const checkGrip=process.argv.includes("--grip")
if(checkGrip)assert.ok(overlays&&j.asset.extras.greetingFold,"--grip requires --overlays and a gathered greeting")
const follow=process.argv.includes("--follow")
assert.ok(!follow||!overlays,"Use either the desktop gaze controller or the forced overlay sweep")
const checkSleeves=!!j.asset.extras.shoulderSupport||(!!j.asset.extras.reach&&!overlays)||follow||process.argv.includes("--sleeves")
for(const m of j.meshes)for(const p of m.primitives){
  if(j.materials[p.material].name==="ContactShadow")continue
  const {POSITION,JOINTS_0,WEIGHTS_0}=p.attributes
  const pos=arrays[POSITION],joint=arrays[JOINTS_0],w=arrays[WEIGHTS_0],idx=arrays[p.indices]
  const offset=meshes.reduce((n,x)=>n+x.pos.length/3,0)
  const fold=m.extras?.targetNames?.indexOf("KneeFold")??-1
  const knee=fold<0?null:arrays[p.targets[fold].POSITION]
  const settle=m.extras?.targetNames?.indexOf("SeatedDrape")??-1
  const drape=settle<0?null:arrays[p.targets[settle].POSITION]
  const carry=m.extras?.targetNames?.indexOf("GreetingFold")??-1
  const gather=carry<0?null:arrays[p.targets[carry].POSITION]
  if(gather){
    assert.ok(drape&&gather.length===pos.length&&gather.some(v=>v!==0))
    assert.equal(arrays[p.targets[carry].NORMAL].length,pos.length)
  }
  const unwind=m.extras?.targetNames?.indexOf("ApronEase")??-1
  const apron=unwind<0?null:arrays[p.targets[unwind].POSITION]
  if(apron){
    assert.ok(drape&&apron.length===pos.length)
    assert.equal(arrays[p.targets[unwind].NORMAL].length,pos.length)
  }
  const lift=m.extras?.targetNames?.indexOf("TailLift")??-1
  const tail=lift<0?null:arrays[p.targets[lift].POSITION]
  if(drape||tail){
    assert.equal((drape??tail).length,pos.length)
    assert.equal(arrays[p.targets[drape?settle:lift].NORMAL].length,pos.length)
  }
  meshes.push({pos,joint,w,offset,primitive:p,knee,drape,apron,gather,tail})
  const sleeves=checkSleeves&&j.materials[p.material].name==="Material_upper_body"
  const labels=Array.from({length:pos.length/3},(_,i)=>{
    let k=i*4
    for(let t=k+1;t<i*4+4;t++)if(w[t]>w[k])k=t
    const b=names[joint[k]]
    if(sleeves&&b.startsWith("upper_arm."))return "sleeve"
    if(/^(lower_arm|hand|index_|thumb_|little_|ring_|middle_)/.test(b))return b.slice(-1)
    if(b.startsWith("DS_skirt"))return "skirt"
    if(/leg|foot|toes/.test(b))return "legs"
    if(j.materials[p.material].name==="Material_hair")return "hair"
    if(b==="head")return "head"
    if(/^(chest|spine|hips|neck)$/.test(b))return "body"
  })
  for(let i=0;i<idx.length;i+=3){
    const key=labels[idx[i]]
    // Use the same whole-triangle boundary as Blender's sleeve_faces.
    if(sleeves&&(key==="sleeve"||labels[idx[i+1]]==="sleeve"||labels[idx[i+2]]==="sleeve"))
      (groups.sleeve??=[]).push(offset+idx[i],offset+idx[i+1],offset+idx[i+2])
    else if(key&&key===labels[idx[i+1]]&&key===labels[idx[i+2]])
      (groups[key]??=[]).push(offset+idx[i],offset+idx[i+1],offset+idx[i+2])
  }
}
const coords=new Float32Array(meshes.reduce((n,x)=>n+x.pos.length,0))
const attr=new T.BufferAttribute(coords,3)
const study=j.asset.extras.remaster
const liftedTail=study==="Whale portrait study 24.60"||/^Whale portrait study 2[5-9]$/.test(study)||
  deliveryVersions.some(version=>study==="Whale portrait study "+version)
const seatedDrape=liftedTail||["24.57","24.58"].some(v=>study==="Whale portrait study "+v)
const fittedBelt=seatedDrape||study==="Whale portrait study 24.56"
const roundedHem=fittedBelt||study==="Whale portrait study 24.55"
const kneeFold=roundedHem||study==="Whale portrait study 24.54"
const fittedFeet=kneeFold||["24.31","24.32","24.4","24.41","24.42","24.5","24.51","24.52","24.53"].some(v=>study==="Whale portrait study "+v)
// Use the node as well as the material: the tail root shares skirt fabric.
function waistClearance(){
  const surface=(nodeName,material,min=.90,max=1.25)=>{
    const node=j.nodes.find(n=>n.name===nodeName)
    const p=j.meshes[node.mesh].primitives.find(p=>j.materials[p.material].name===material)
    const {offset,pos}=meshes.find(m=>m.primitive===p)
    const indices=arrays[p.indices], subset=[]
    // Keep triangles crossing either boundary of the rest-space band.
    for(let i=0;i<indices.length;i+=3){
      const tri=[indices[i],indices[i+1],indices[i+2]]
      if(tri.every(v=>pos[v*3+1]<min)||tri.every(v=>pos[v*3+1]>max))continue
      for(const v of tri)subset.push(v+offset)
    }
    assert.ok(subset.length,`No triangles for ${material} in requested band`)
    const geometry=new T.BufferGeometry().setAttribute("position",attr).setIndex(subset)
    let tree
    return ()=>{
      if(tree)tree.refit()
      else tree=new MeshBVH(geometry)
      return tree
    }
  }
  const waist=surface("Body","Whale waist foundation")
  const foot=fittedFeet
    ? surface("Body","WhaleStockingsBriefs",-.01,.16):null
  const shoe=foot&&surface("Body","Material_lower_body",-.01,.16)
  const garment=[
    ["bodice",surface("Body","Material_upper_body")],
    ["skirt",surface("Spring_59_skirt","Material_lower_body")],
    ["lining",surface("Spring_59_skirt","Whale satin lining")],
  ]
  return (clip,frame)=>{
    if(foot&&foot().bvhcast(shoe(),identity,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)}))
      assert.fail(`Foot intersects shoe at ${clip} frame ${frame}`)
    const torso=waist()
    for(const [name,layer] of garment){
      const hit=torso.bvhcast(layer(),identity,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)})
      if(hit)assert.fail(`Waist intersects ${name} at ${clip} frame ${frame}`)
    }
  }
}
const checkWaist=fittedFeet||["24.2","24.21","24.3"].some(v=>study==="Whale portrait study "+v) ? waistClearance() : null
const foundation=Boolean(checkWaist)||j.asset.extras.remaster==="Whale portrait study 24.1"
const seams=foundation||["Whale portrait study 23","Whale portrait study 24"].includes(j.asset.extras.remaster)
  ? prepareSeams() : null
function prepareSeams(){
  const node=j.nodes.find(n=>n.name==="Spring_59_skirt")
  const [primitive]=j.meshes[node.mesh].primitives
  const {pos,offset}=meshes.find(m=>m.primitive===primitive)
  const index=arrays[primitive.indices]
  const original=8541, cut=13388*3
  assert.equal(index.length,cut+44*3)
  assert.equal(pos.length,(original+48)*3)
  const key=i=>pos.slice(3*i,3*i+3).join(",")
  const byPos=new Map()
  for(let i=0;i<original;i++){
    const k=key(i)
    byPos.set(k,byPos.has(k)?null:i)
  }
  const sources=new Map()
  for(const i of index.subarray(cut)){
    const source=byPos.get(key(i))
    assert.ok(i>=original&&source!=null,`Ambiguous or missing skirt seam vertex ${i}`)
    sources.set(i,source)
  }
  assert.equal(sources.size,48)
  const edges=new Map()
  for(let i=0;i<index.length;i+=3)for(let k=0;k<3;k++){
    const a=index[i+k], b=index[i+(k+1)%3]
    const u=sources.get(a)??a, v=sources.get(b)??b
    const id=Math.min(u,v)*original+Math.max(u,v)
    const edge=edges.get(id)??{old:0,added:0,winding:0}
    edge[i<cut?"old":"added"]++
    edge.winding+=u<v?1:-1
    edges.set(id,edge)
  }
  const joins=[...edges.values()].filter(e=>e.old&&e.added)
  assert.equal(joins.length,44)
  assert.ok(joins.every(e=>e.old===1&&e.added===1&&!e.winding),"Broken skirt seam winding")
  const pairs=[...sources].map(([a,b])=>[3*(a+offset),3*(b+offset)])
  const liningPairs=[]
  if(foundation||j.asset.extras.remaster==="Whale portrait study 24"){
    const lining=j.meshes[node.mesh].primitives[1]
    const layer=meshes.find(m=>m.primitive===lining)
    const anchors=j.asset.extras.liningAnchors
    assert.equal(anchors.length,2357)
    assert.equal(layer.pos.length,anchors.length*3)
    assert.equal(arrays[lining.indices].length,4283*3)
    const inside=new Map()
    for(const [i,a] of anchors.entries()){
      assert.ok(Number.isInteger(a)&&a>=0&&a<original)
      for(const name of ["JOINTS_0","WEIGHTS_0"]){
        const out=arrays[primitive.attributes[name]], inner=arrays[lining.attributes[name]]
        for(let k=0;k<4;k++)assert.equal(inner[4*i+k],out[4*a+k])
      }
      if(i<1442)inside.set(a,i)
      else if(i<1631)liningPairs.push([3*(layer.offset+i),3*(offset+a)])
      else if(i<1873&&(i-1631)%2===0)liningPairs.push([3*(layer.offset+i),3*(layer.offset+inside.get(a))])
    }
    assert.equal(inside.size,1442)
    assert.equal(liningPairs.length,310)
  }
  const waistPairs=[]
  if(foundation){
    const named=name=>meshes.find(m=>j.materials[m.primitive.material].name===name)
    const torso=named("Whale waist foundation")
    const lower=named("WhaleStockingsBriefs")
    const waist=j.asset.extras.waistAnchors
    assert.equal(torso.pos.length,160*3)
    assert.equal(new Set(waist).size,20)
    assert.equal(waist.length,20)
    for(const [i,v] of waist.entries()){
      assert.ok(Number.isInteger(v)&&v>=0&&v<lower.pos.length/3)
      waistPairs.push([3*(torso.offset+i),3*(lower.offset+v)])
    }
  }
  const beltPairs=[]
  if(fittedBelt){
    const upper=j.nodes.find(n=>n.name==="Body")
    const bodice=meshes.find(m=>m.primitive===j.meshes[upper.mesh].primitives[0])
    const anchors=j.asset.extras.beltAnchors
    assert.equal(anchors.length,25)
    for(const axis of [0,1])assert.equal(new Set(anchors.map(p=>p[axis])).size,25)
    for(const [a,b] of anchors){
      assert.ok(Number.isInteger(a)&&a>=0&&a<pos.length/3)
      assert.ok(Number.isInteger(b)&&b>=0&&b<bodice.pos.length/3)
      beltPairs.push([3*(offset+a),3*(bodice.offset+b)])
    }
  }
  const allPairs=pairs.concat(liningPairs,waistPairs,beltPairs)
  let maxGap=0
  return {
    sample(clip,frame){
      for(const [a,b] of allPairs){
        const gap=Math.hypot(coords[a]-coords[b],coords[a+1]-coords[b+1],coords[a+2]-coords[b+2])
        if(!(gap<=1e-6))assert.fail(`Garment seam opened at ${clip} frame ${frame}, gap ${gap} m`)
        maxGap=Math.max(maxGap,gap)
      }
    },
    report(){console.log("Garment seams",{edges:joins.length,pairs:pairs.length,lining:liningPairs.length,waist:waistPairs.length,belt:beltPairs.length,maxGapMm:maxGap*1000})},
  }
}
const trees={}
function update(fold=0,settle=0,lift=0,unfold=0,carry=0){
  roots.forEach(o=>o.updateMatrixWorld(true))
  skin.joints.forEach((n,i)=>mats[i].multiplyMatrices(nodes[n].matrixWorld,inv[i]))
  for(const {pos,joint,w,offset,knee,drape,apron,gather,tail} of meshes){
    const delta=drape??tail??knee,amount=drape?settle:tail?lift:fold
    for(let i=0,k=0;i<pos.length;i+=3,k+=4){
      const o=i+offset*3
      const x=pos[i]+(delta?amount*delta[i]:0)+(apron?unfold*apron[i]:0)+(gather?carry*gather[i]:0)
      const y=pos[i+1]+(delta?amount*delta[i+1]:0)+(apron?unfold*apron[i+1]:0)+(gather?carry*gather[i+1]:0)
      const z=pos[i+2]+(delta?amount*delta[i+2]:0)+(apron?unfold*apron[i+2]:0)+(gather?carry*gather[i+2]:0)
      let X=0,Y=0,Z=0
      for(let a=k;a<k+4;a++){
        if(!w[a])continue
        const e=mats[joint[a]].elements
        X+=w[a]*(e[0]*x+e[4]*y+e[8]*z+e[12])
        Y+=w[a]*(e[1]*x+e[5]*y+e[9]*z+e[13])
        Z+=w[a]*(e[2]*x+e[6]*y+e[10]*z+e[14])
      }
      coords[o]=X;coords[o+1]=Y;coords[o+2]=Z
    }
  }
  for(const [key,indices] of Object.entries(groups)){
    if(trees[key])trees[key].refit()
    else trees[key]=new MeshBVH(new T.BufferGeometry().setAttribute("position",attr).setIndex(indices))
  }
}
const identity=new T.Matrix4()
const pairs=[["L","R"],["legs","skirt"],...["L","R"].flatMap(s=>["hair","head","body","skirt","legs"].map(k=>[s,k]))]
if(checkSleeves){
  assert.ok(groups.sleeve?.length&&groups.hair?.length)
  pairs.push(["sleeve","hair"])
}
const idle=j.animations.find(a=>a.name==="idle")
const rest=new Map(idle.channels.map(({target:t,sampler:s})=>[
  t.node+":"+t.path,arrays[idle.samplers[s].output]
]))
// Only some gestures animate the lock roots. Blend from bind and release
// these channels even when a sparse sweep ends before the final key.
const optionalRoots=new Map()
for(const name of new Set(Object.values(j.asset.extras.reach??{}).flat())){
  if(!name.startsWith("DS_hair_"))continue
  const i=j.nodes.findIndex(n=>n.name===name)
  const bind=j.nodes[i].rotation??[0,0,0,1]
  assert.ok(!rest.has(i+":rotation"))
  rest.set(i+":rotation",bind)
  optionalRoots.set(nodes[i],bind)
}
let total=0,bad=0,floor=Infinity,maxFloorGap=-Infinity
const clips=j.animations.filter(a=>!["jawLevel","blinkLevel","gazeLevel","gazePitch"].includes(a.name))
assert.ok(clips.length>=33)
roots.forEach(o=>o.updateMatrixWorld(true))
const head=nodes[j.nodes.findIndex(n=>n.name==="head")],rad=Math.PI/180
const spec=vrmHemJoints.map(([name,p,l,d,r])=>{
  const bone=nodes[j.nodes.findIndex(n=>n.name===name)]
  const rest=bone.getWorldQuaternion(new T.Quaternion())
  return {bone,rest,inverse:rest.clone().invert(),p,l,d,r}
})
// Local tracking delta followed by bind-space arm and skirt corrections.
function overlay([yaw,pitch,lift,side]){
  head.quaternion.multiply(new T.Quaternion().setFromEuler(new T.Euler(pitch*rad,yaw*rad,0)))
  for(const {bone,rest,inverse,p,l,d,r} of spec){
    const roll=d===0?r*side:d*(l*lift+r*Math.max(0,d*side))
    const delta=new T.Quaternion().setFromEuler(new T.Euler(-p*lift*rad,0,roll*rad))
    bone.quaternion.multiply(delta.premultiply(inverse).multiply(rest))
  }
}
const tracking=[[28,15,0,0],[-28,15,0,0],[28,-15,0,0],[-28,-15,0,0]]
const pulls=[[0,0,.25,0],[0,0,.5,0],[0,0,.75,0],[0,0,1,0],
  [28,15,1,1],[-28,15,1,-1],[0,0,.5,-1],[0,0,.5,1],[0,0,0,1],[0,0,0,-1]]
// The little finger can pass through the pleat before the usual 25% pull.
// Include the approach and release, even outside the nonzero fold weights.
const lightPulls=[
  ...Array.from({length:31},(_,i)=>[0,0,(i+1)/100,0]),
  ...Array.from({length:22},(_,i)=>[0,0,0,-(i+1)/40]),
]
let gripSamples=0
const simulate=process.argv.includes("--dynamics")
const dynamics=simulate?new WhaleDynamics(new Map(j.nodes.map((n,i)=>[n.name,nodes[i]]))):null
if(simulate){
  assert.equal(dynamics.points.length,23)
  assert.equal(dynamics.segments.length,20)
}
const torso=follow?nodes[j.nodes.findIndex(n=>n.name==="chest")]:null
const checkStance=process.argv.includes("--stance")
const checkArms=process.argv.includes("--arms")
const checkFingers=process.argv.includes("--fingers")
const checkExpr=process.argv.includes("--expression")
const checkPhysics=process.argv.includes("--physics")
for(const flag of ["--lap","--hem","--digits","--stance","--arms","--fingers","--expression","--physics"])if(process.argv.includes(flag))
  assert.ok(!overlays&&clips.some(c=>c.name==="sitSeiza"),flag+" requires base motion run without --overlays")

const footVerts=[]
const soleVerts=[]
const stanceBones=checkStance?{
  hips:nodes[j.nodes.findIndex(n=>n.name==="hips")],
  spine:nodes[j.nodes.findIndex(n=>n.name==="spine")],
  chest:nodes[j.nodes.findIndex(n=>n.name==="chest")],
  uLegL:nodes[j.nodes.findIndex(n=>n.name==="upper_leg.L")],
  lLegL:nodes[j.nodes.findIndex(n=>n.name==="lower_leg.L")],
  footL:nodes[j.nodes.findIndex(n=>n.name==="foot.L")],
  uLegR:nodes[j.nodes.findIndex(n=>n.name==="upper_leg.R")],
  lLegR:nodes[j.nodes.findIndex(n=>n.name==="lower_leg.R")],
  footR:nodes[j.nodes.findIndex(n=>n.name==="foot.R")],
}:null
const stanceRestQ=checkStance?Object.fromEntries(
  Object.entries(stanceBones).map(([k,n])=>[k,n.getWorldQuaternion(new T.Quaternion())])
):null
if(checkStance){
  for(const {pos,joint,w,offset} of meshes){
    for(let i=0;i<pos.length/3;i++){
      let k=i*4
      for(let t=k+1;t<i*4+4;t++)if(w[t]>w[k])k=t
      if(/^(foot|toes)\.[LR]$/.test(names[joint[k]])){
        footVerts.push(offset+i)
        if(pos[i*3+1]<=.055)soleVerts.push(offset+i)
      }
    }
  }
  assert.ok(footVerts.length>100&&soleVerts.length>50,"Expected foot/sole vertices for --stance")
}
function worldRollDeg(key){
  const q=stanceBones[key].getWorldQuaternion(new T.Quaternion())
  q.multiply(stanceRestQ[key].clone().invert())
  const up=new T.Vector3(0,1,0).applyQuaternion(q)
  return Math.atan2(-up.x,up.y)/rad
}

// Measure four regions independently so one low fold can't hide a floating back.
function checkHem(){
  if(seatedDrape){
    // Include both materials, even vertices whose dominant weight isn't a skirt joint.
    const sectors=Array(36).fill(Infinity)
    for(const {offset,pos,drape} of meshes){
      if(!drape)continue
      for(let i=offset;i<offset+pos.length/3;i++){
        const angle=Math.atan2(attr.getX(i),attr.getZ(i)-.277)
        const sector=Math.floor((angle/Math.PI+1)*18)%36
        sectors[sector]=Math.min(sectors[sector],attr.getY(i)*1000)
      }
    }
    console.log("Seated 36-sector gaps (mm)",{min:Math.min(...sectors),max:Math.max(...sectors)})
    assert.ok(Math.min(...sectors)>=0&&Math.max(...sectors)<=26,"Hem outside floor contact band")
  }
  const gaps={front:Infinity,back:Infinity,left:Infinity,right:Infinity}
  const point=new T.Vector3()
  let tip=-Infinity,edge=-Infinity
  for(const i of groups.skirt){
    const {x,y,z}=point.fromBufferAttribute(attr,i)
    const region=z>.65?"front":z<-.15?"back":x>0?"left":"right"
    gaps[region]=Math.min(gaps[region],y*1000)
    // Same center section as whale_seated_views.py, in glTF's Y-up axes.
    if(Math.abs(x)<.065&&z>.7){
      if(y<.05)tip=Math.max(tip,z)
      if(y>=.06&&y<=.085)edge=Math.max(edge,z)
    }
  }
  if(roundedHem){
    const projection=(tip-edge)*1000
    console.log("Seated center hem projection (mm)",projection)
    assert.ok(projection>=0&&projection<=10,"Front hem turned under or too pointed")
  }
  console.log("Seated hem gaps (mm)",gaps)
  for(const [region,gap] of Object.entries(gaps))
    assert.ok(gap>=0&&gap<12,`Seated ${region} hem outside 0–12 mm: ${gap}`)
}
if(process.argv.includes("--gaze"))checkGaze(j,arrays,nodes,inv)
if(process.argv.includes("--turns"))checkTurns()
if(checkArms)runArmsCheck()
if(checkFingers)runFingersCheck()
if(checkExpr)runExpressionCheck()
if(checkPhysics)runPhysicsCheck()

function runPhysicsCheck(){
  const sim=new WhaleDynamics(new Map(j.nodes.map((n,i)=>[n.name,nodes[i]])))
  const mids=sim.points.filter(p=>p.hair&&p.layer==="mid")
  const tips=sim.points.filter(p=>p.hair&&p.layer==="tip")
  const cloths=sim.points.filter(p=>!p.hair)
  assert.equal(mids.length,8,"Expected 8 mid-strand hair springs")
  assert.equal(tips.length,8,"Expected 8 tip-strand hair springs")
  assert.equal(cloths.length,7,"Expected 7 coupled cloth springs")
  assert.equal(sim.segments.length,20,"Expected 20 body capsules (4 torso + 16 limb)")
  // Head turn test: tip strand must deflect further than mid strand.
  const saved=nodes.map(o=>[o.position.clone(),o.quaternion.clone()])
  sim.step(1/60,"idle")
  const hQ0=head.quaternion.clone()
  let midMax=0,tipMax=0
  for(let f=0;f<12;f++){
    sim.restore()
    head.quaternion.copy(hQ0).multiply(new T.Quaternion().setFromEuler(new T.Euler(0,22*rad,0)))
    sim.step(1/60,"idle")
    for(const p of mids)midMax=Math.max(midMax,p.lastOffset.length())
    for(const p of tips)tipMax=Math.max(tipMax,p.lastOffset.length())
  }
  // Pleat neighbor coupling test: seed displacement on C_LowerL and confirm L_Lower responds.
  const front=sim.pointByName.get("DS_skirtFold_C_LowerL")
  const left=sim.pointByName.get("DS_skirtFold_L_Lower")
  assert.ok(front&&left,"Missing skirt fold springs")
  front.lastOffset.set(0,.008,.014)
  left.lastOffset.set(0,0,0)
  left.position=null
  left.velocity.set(0,0,0)
  const leftAnc=new T.Vector3()
  left.bone.getWorldPosition(leftAnc)
  const before=left.lastOffset.length()
  let after=0
  for(let f=0;f<6;f++)after=left.step(leftAnc,1/60,[],front.lastOffset.clone(),null,left.restLen).length()
  sim.restore()
  nodes.forEach((o,i)=>{o.position.copy(saved[i][0]);o.quaternion.copy(saved[i][1])})
  update()
  console.log("Physics check:",{hairMid:mids.length,hairTip:tips.length,cloth:cloths.length,capsules:sim.segments.length,midMaxMm:+(midMax*1000).toFixed(2),tipMaxMm:+(tipMax*1000).toFixed(2),pleatCoupleMm:+(after*1000).toFixed(2)})
  assert.ok(tipMax>midMax*1.15,`Expected tip deflection (${tipMax}) > mid * 1.15 (${midMax*1.15})`)
  assert.ok(after>before+.0005,`Expected neighbor pleat coupling (${after} vs ${before})`)
}

function runExpressionCheck(){
  const headMesh=j.meshes[j.nodes.find(n=>n.name==="Head").mesh]
  const tNames=headMesh.extras.targetNames
  const idxOf=n=>tNames.indexOf(n)
  for(const cn of ["idle","listen","talk"]){
    const c=j.animations.find(a=>a.name===cn)
    const wCh=c.channels.find(ch=>ch.target.path==="weights"&&j.nodes[ch.target.node].name==="Head")
    assert.ok(wCh,`Missing Head weights in ${cn}`)
    const vals=arrays[c.samplers[wCh.sampler].output]
    const nF=vals.length/tNames.length
    let maxBrow=0,maxBlink=0
    for(let f=0;f<nF;f++){
      const o=f*tNames.length
      maxBrow=Math.max(maxBrow,vals[o+idxOf("EA_brow_relaxed")],vals[o+idxOf("EA_brow_happy")],vals[o+idxOf("EA_brow_surprised")])
      maxBlink=Math.max(maxBlink,vals[o+idxOf("EA_blink")])
      if(f===0||f===nF-1){
        // Loop endpoint check
        if(f===nF-1)assert.ok(Math.abs(vals[o+idxOf("EA_happy_mouth")]-vals[idxOf("EA_happy_mouth")])<1e-5,`${cn} mouth loop mismatch`)
      }
    }
    assert.ok(maxBrow>=.12,`${cn}: brow micro-expression too weak (${maxBrow.toFixed(3)})`)
    if(cn==="talk")assert.equal(maxBlink,0,"talk clip must never bake EA_blink")
  }
  const ctl=new GazeExpressionController()
  for(let i=0;i<48;i++)ctl.step(1/60,{x:0,y:0,pointing:true,clip:"idle"})
  let s
  for(let i=0;i<4;i++)s=ctl.step(.015,{x:.9,y:.7,pointing:true,clip:"idle"})
  const ef=s.eyeX/.9,hf=s.headYaw/(.9*.16),bf=s.bodyYaw/(.9*.16*.34)
  assert.ok(ef>hf&&hf>bf&&bf>0,`Invalid Eyes->Head->Body lag order: ${ef}, ${hf}, ${bf}`)
  console.log("Expression check:",{eyeFrac:+ef.toFixed(3),headFrac:+hf.toFixed(3),bodyFrac:+bf.toFixed(3),browLift:+s.browLift.toFixed(3)})
}

function runFingersCheck(){
  const fingers=["thumb","index","middle","ring","little"],segs=["proximal","intermediate","distal"]
  const fingerNodes=new Map()
  for(const side of ["L","R"])for(const f of fingers)for(const seg of segs){
    const name=`${f}_${seg}.${side}`
    const idx=j.nodes.findIndex(n=>n.name===name)
    assert.ok(idx>=0,`Missing finger joint ${name}`)
    fingerNodes.set(name,idx)
  }
  const saved=nodes.map(o=>[o.position.clone(),o.quaternion.clone(),o.scale.clone()])
  const qTmp=new T.Quaternion(),pA=new T.Vector3(),pB=new T.Vector3()
  let thumbMaxDeg=0,maxSpreadDeg=0,minTipGapMm=Infinity
  const tipPairs=[["index","middle"],["middle","ring"],["ring","little"]]
  for(const cn of ["idle","talk","wave","wink","shy","offerHands"]){
    const c=j.animations.find(a=>a.name===cn)
    assert.ok(c,`Missing clip ${cn}`)
    if(["idle","talk","wave","wink"].includes(cn)){
      for(const [name,ni] of fingerNodes){
        assert.ok(c.channels.some(ch=>ch.target.node===ni&&ch.target.path==="rotation"),`Missing ${name} track in ${cn}`)
      }
    }
    const count=arrays[c.samplers[0].input].length
    for(let f=0;f<count;f++){
      nodes.forEach((o,i)=>{o.position.copy(saved[i][0]);o.quaternion.copy(saved[i][1]);o.scale.copy(saved[i][2])})
      for(const {target:t,sampler:s} of c.channels){
        const v=arrays[c.samplers[s].output],o=nodes[t.node]
        if(t.path==="rotation")o.quaternion.fromArray(v,4*f)
        if(t.path==="translation")o.position.fromArray(v,3*f)
        if(t.path==="scale")o.scale.fromArray(v,3*f)
      }
      roots.forEach(o=>o.updateMatrixWorld(true))
      for(const side of ["L","R"]){
        const ti=fingerNodes.get(`thumb_proximal.${side}`)
        qTmp.copy(saved[ti][1]).invert().multiply(nodes[ti].quaternion)
        thumbMaxDeg=Math.max(thumbMaxDeg,2*Math.acos(Math.min(1,Math.abs(qTmp.w)))/rad)
        const curls=["index","middle","ring","little"].map(fn=>{
          const fi=fingerNodes.get(`${fn}_proximal.${side}`)
          qTmp.copy(saved[fi][1]).invert().multiply(nodes[fi].quaternion)
          return 2*Math.acos(Math.min(1,Math.abs(qTmp.w)))/rad
        })
        maxSpreadDeg=Math.max(maxSpreadDeg,Math.max(...curls)-Math.min(...curls))
        for(const [fa,fb] of tipPairs){
          nodes[fingerNodes.get(`${fa}_distal.${side}`)].getWorldPosition(pA)
          nodes[fingerNodes.get(`${fb}_distal.${side}`)].getWorldPosition(pB)
          minTipGapMm=Math.min(minTipGapMm,pA.distanceTo(pB)*1000)
        }
      }
    }
  }
  nodes.forEach((o,i)=>{o.position.copy(saved[i][0]);o.quaternion.copy(saved[i][1]);o.scale.copy(saved[i][2])})
  update()
  console.log("Fingers check:",{joints:fingerNodes.size,thumbMaxDeg:+thumbMaxDeg.toFixed(1),maxSpreadDeg:+maxSpreadDeg.toFixed(1),minTipGapMm:+minTipGapMm.toFixed(1)})
  assert.ok(thumbMaxDeg>=3,`Thumb motion too small: ${thumbMaxDeg.toFixed(1)} deg`)
  assert.ok(maxSpreadDeg>2,`Finger curls too uniform: ${maxSpreadDeg.toFixed(1)} deg`)
  assert.ok(minTipGapMm>=8,`Adjacent fingertips too close: ${minTipGapMm.toFixed(1)} mm`)
}

function runArmsCheck(){
  const bodyMesh=j.meshes[j.nodes.find(n=>n.name==="Body").mesh]
  const nodeIdxByName=n=>j.nodes.findIndex(x=>x.name===n)
  for(const side of ["L","R"]){
    const tName="lower_arm_twist."+side,lName="lower_arm."+side
    const tNode=nodeIdxByName(tName),lNode=nodeIdxByName(lName)
    assert.ok(tNode>=0&&names.includes(tName),`Missing skin joint ${tName}`)
    assert.ok(j.nodes[lNode].children?.includes(tNode),`${tName} must be child of ${lName}`)
    for(const cn of ["think","sitSeiza"]){
      const c=j.animations.find(a=>a.name===cn)
      assert.ok(c?.channels.some(ch=>ch.target.node===tNode&&ch.target.path==="rotation"),`Missing ${tName} track in ${cn}`)
    }
  }
  const skinIdxOf=n=>names.indexOf(n)
  const shAllowed=new Set(["spine","chest","shoulder.L","shoulder.R","upper_arm.L","upper_arm.R"].map(skinIdxOf))
  const elbAllowed=new Set(["upper_arm.L","upper_arm.R","lower_arm.L","lower_arm.R"].map(skinIdxOf))
  const maxJump=(p,allowed,inBand)=>{
    const pos=arrays[p.attributes.POSITION],jnt=arrays[p.attributes.JOINTS_0],w=arrays[p.attributes.WEIGHTS_0],idx=arrays[p.indices]
    const okVert=i=>{
      let any=false,bad=0
      for(let a=0;a<4;a++)if(w[4*i+a]>0){any=true;if(!allowed.has(jnt[4*i+a]))bad+=w[4*i+a]}
      return any&&bad<.02
    }
    let best=0
    for(let t=0;t<idx.length;t+=3){
      const tri=[idx[t],idx[t+1],idx[t+2]]
      for(let e=0;e<3;e++){
        const a=tri[e],b=tri[(e+1)%3]
        if(!inBand(pos[3*a],pos[3*a+1])||!inBand(pos[3*b],pos[3*b+1]))continue
        if(!okVert(a)||!okVert(b))continue
        const m=new Map()
        for(let k=0;k<4;k++){
          if(w[4*a+k])m.set(jnt[4*a+k],(m.get(jnt[4*a+k])||0)+w[4*a+k])
          if(w[4*b+k])m.set(jnt[4*b+k],(m.get(jnt[4*b+k])||0)-w[4*b+k])
        }
        for(const d of m.values())best=Math.max(best,Math.abs(d))
      }
    }
    return best
  }
  const pUp=bodyMesh.primitives.find(p=>j.materials[p.material].name==="Material_upper_body")
  const pSk=bodyMesh.primitives.find(p=>j.materials[p.material].name==="Material_skin_unified")
  const shIn=(x,y)=>Math.abs(x)>=.068&&Math.abs(x)<=.215&&y>=1.18&&y<=1.44
  const elbIn=(x,y)=>Math.abs(x)>=.275&&Math.abs(x)<=.405&&y>=1.20&&y<=1.40
  const maxShJump=Math.max(maxJump(pUp,shAllowed,shIn),maxJump(pSk,shAllowed,shIn))
  const maxElbJump=Math.max(maxJump(pUp,elbAllowed,elbIn),maxJump(pSk,elbAllowed,elbIn))

  const saved=nodes.map(o=>[o.position.clone(),o.quaternion.clone(),o.scale.clone()])
  const ringR=(buf,vs)=>{
    let cx=0,cy=0,cz=0
    for(const i of vs){cx+=buf[3*i];cy+=buf[3*i+1];cz+=buf[3*i+2]}
    cx/=vs.length;cy/=vs.length;cz/=vs.length
    let r=0;for(const i of vs)r+=Math.hypot(buf[3*i]-cx,buf[3*i+1]-cy,buf[3*i+2]-cz)
    return r/vs.length
  }
  const skinBuf=(p)=>{
    const pos=arrays[p.attributes.POSITION],jnt=arrays[p.attributes.JOINTS_0],w=arrays[p.attributes.WEIGHTS_0]
    const out=new Float32Array(pos.length)
    for(let i=0,k=0;i<pos.length;i+=3,k+=4){
      const x=pos[i],y=pos[i+1],z=pos[i+2]
      let X=0,Y=0,Z=0
      for(let a=k;a<k+4;a++){if(!w[a])continue;const e=mats[jnt[a]].elements;X+=w[a]*(e[0]*x+e[4]*y+e[8]*z+e[12]);Y+=w[a]*(e[1]*x+e[5]*y+e[9]*z+e[13]);Z+=w[a]*(e[2]*x+e[6]*y+e[10]*z+e[14])}
      out[i]=X;out[i+1]=Y;out[i+2]=Z
    }
    return out
  }
  const posUp=arrays[pUp.attributes.POSITION],posSk=arrays[pSk.attributes.POSITION]
  const elbowL=[],elbowR=[],wristL=[],wristR=[]
  for(let i=0;i<posUp.length/3;i++){
    const x=posUp[3*i]
    if(Math.abs(x)>.315&&Math.abs(x)<.365&&posUp[3*i+1]>1.22)(x>0?elbowL:elbowR).push(i)
  }
  for(let i=0;i<posSk.length/3;i++){
    if(posSk[3*i]>.565&&posSk[3*i]<.595&&posSk[3*i+1]>1.22)wristL.push(i)
    if(posSk[3*i]<-.565&&posSk[3*i]>-.595&&posSk[3*i+1]>1.22)wristR.push(i)
  }
  const rElbL0=ringR(posUp,elbowL),rElbR0=ringR(posUp,elbowR)
  const rWrL0=ringR(posSk,wristL),rWrR0=ringR(posSk,wristR)
  let maxShStretch=0,maxElbStretch=0,minElbR=Infinity,minWrR=Infinity
  const shLiftByClip={}
  const evalEdge=(p,buf)=>{
    const pos=arrays[p.attributes.POSITION],idx=arrays[p.indices]
    for(let t=0;t<idx.length;t+=3){
      const tri=[idx[t],idx[t+1],idx[t+2]]
      for(let e=0;e<3;e++){
        const a=tri[e],b=tri[(e+1)%3]
        const u=Math.abs((pos[3*a]+pos[3*b])/2),y=(pos[3*a+1]+pos[3*b+1])/2
        if(y<1.18)continue
        const r0=Math.hypot(pos[3*a]-pos[3*b],pos[3*a+1]-pos[3*b+1],pos[3*a+2]-pos[3*b+2])
        if(r0<1e-4)continue
        const r1=Math.hypot(buf[3*a]-buf[3*b],buf[3*a+1]-buf[3*b+1],buf[3*a+2]-buf[3*b+2])
        if(u>=.08&&u<=.20)maxShStretch=Math.max(maxShStretch,r1/r0)
        else if(u>=.29&&u<=.39)maxElbStretch=Math.max(maxElbStretch,r1/r0)
      }
    }
  }
  const qInv=new T.Quaternion()
  const armClips=new Set(["idle","talk","wave","think","clap","explain","cheer","sitSeiza",
    ...Object.keys(j.asset.extras.reach??{})])
  for(const cn of armClips){
    const c=j.animations.find(a=>a.name===cn)
    const count=arrays[c.samplers[0].input].length
    let maxSh=0
    for(let f=0;f<count;f++){
      nodes.forEach((o,i)=>{o.position.copy(saved[i][0]);o.quaternion.copy(saved[i][1]);o.scale.copy(saved[i][2])})
      for(const {target:t,sampler:s} of c.channels){
        const v=arrays[c.samplers[s].output],o=nodes[t.node]
        if(t.path==="rotation")o.quaternion.fromArray(v,4*f)
        if(t.path==="translation")o.position.fromArray(v,3*f)
        if(t.path==="scale")o.scale.fromArray(v,3*f)
      }
      roots.forEach(o=>o.updateMatrixWorld(true))
      skin.joints.forEach((n,i)=>mats[i].multiplyMatrices(nodes[n].matrixWorld,inv[i]))
      const up=skinBuf(pUp),sk=skinBuf(pSk)
      evalEdge(pUp,up);evalEdge(pSk,sk)
      minElbR=Math.min(minElbR,ringR(up,elbowL)/rElbL0,ringR(up,elbowR)/rElbR0)
      minWrR=Math.min(minWrR,ringR(sk,wristL)/rWrL0,ringR(sk,wristR)/rWrR0)
      for(const sName of ["shoulder.L","shoulder.R"]){
        const si=nodeIdxByName(sName)
        qInv.copy(saved[si][1]).invert().multiply(nodes[si].quaternion)
        maxSh=Math.max(maxSh,2*Math.acos(Math.min(1,Math.abs(qInv.w)))/rad)
      }
    }
    shLiftByClip[cn]=+maxSh.toFixed(1)
  }
  // Synthetic ±90° wrist pronation/supination stress test with 55% twist bone.
  const hLi=nodeIdxByName("hand.L"),tLi=nodeIdxByName("lower_arm_twist.L")
  const handAxis=new T.Vector3().fromArray(j.nodes[hLi].translation).normalize()
  let stressWrR=Infinity
  for(const deg of [-90,90]){
    nodes.forEach((o,i)=>{o.position.copy(saved[i][0]);o.quaternion.copy(saved[i][1]);o.scale.copy(saved[i][2])})
    nodes[tLi].quaternion.copy(saved[tLi][1]).multiply(new T.Quaternion().setFromAxisAngle(handAxis,deg*.55*rad))
    nodes[hLi].quaternion.copy(new T.Quaternion().setFromAxisAngle(handAxis,deg*rad)).multiply(saved[hLi][1])
    roots.forEach(o=>o.updateMatrixWorld(true))
    skin.joints.forEach((n,i)=>mats[i].multiplyMatrices(nodes[n].matrixWorld,inv[i]))
    stressWrR=Math.min(stressWrR,ringR(skinBuf(pSk),wristL)/rWrL0)
  }
  nodes.forEach((o,i)=>{o.position.copy(saved[i][0]);o.quaternion.copy(saved[i][1]);o.scale.copy(saved[i][2])})
  update()
  console.log("Arms check:",{
    joints:skin.joints.length,
    maxShJump:+maxShJump.toFixed(3),maxElbJump:+maxElbJump.toFixed(3),
    maxShStretch:+maxShStretch.toFixed(2),maxElbStretch:+maxElbStretch.toFixed(2),
    minElbR:+minElbR.toFixed(3),minWrR:+minWrR.toFixed(3),stressWrR:+stressWrR.toFixed(3),
    shLift:shLiftByClip,
  })
  assert.ok(maxShJump<.45,`Shoulder seam jump ${maxShJump.toFixed(3)} >= 0.45`)
  assert.ok(maxElbJump<.45,`Elbow seam jump ${maxElbJump.toFixed(3)} >= 0.45`)
  assert.ok(maxShStretch<6.5,`Shoulder edge stretch ${maxShStretch.toFixed(2)}x >= 6.5x`)
  assert.ok(maxElbStretch<2.2,`Elbow edge stretch ${maxElbStretch.toFixed(2)}x >= 2.2x`)
  assert.ok(minElbR>=.85,`Elbow radius ratio ${minElbR.toFixed(3)} < 0.85`)
  assert.ok(minWrR>=.87,`Wrist radius ratio ${minWrR.toFixed(3)} < 0.87`)
  assert.ok(stressWrR>=.92,`±90° wrist stress radius ${stressWrR.toFixed(3)} < 0.92`)
  assert.ok(shLiftByClip.wave>=6&&shLiftByClip.cheer>=6,`Clavicle lift too low: ${JSON.stringify(shLiftByClip)}`)
}

// A frilled cuff can be close to the apron even when the hand floats.
// Check independently skinned parts in the settled pose, in millimetres.
function checkLap(){
  const digits=process.argv.includes("--digits")
  const clearances=new Map(),point=new T.Vector3()
  for(const {primitive,joint,w,offset} of meshes){
    const mat=j.materials[primitive.material].name
    if(!["Material_skin_unified","WhalePearlTrim"].includes(mat))continue
    for(const i of new Set(arrays[primitive.indices])){
      let k=4*i
      for(let t=k+1;t<i*4+4;t++)if(w[t]>w[k])k=t
      const bone=names[joint[k]],side=bone.split(".").at(-1)
      if(!["L","R"].includes(side))continue
      const digit=bone.match(/^(thumb|index|middle|ring|little)_/)?.[1]
      const part=mat==="WhalePearlTrim"?"cuff":bone.startsWith("hand.")?"palm":digits?digit:
        /^(index|middle|ring|little)_/.test(bone)?"fingers":null
      if(!part)continue
      const key=side+" "+part
      point.fromBufferAttribute(attr,offset+i)
      const distance=trees.skirt.closestPointToPoint(point).distance*1000
      clearances.set(key,Math.min(clearances.get(key)??Infinity,distance))
    }
  }
  const limits=digits?[["cuff",15],["palm",18],["thumb",10],["index",10],["middle",10],["ring",10],["little",10]]:
    [["cuff",15],["palm",30],["fingers",10]]
  for(const side of ["L","R"])for(const [part,max] of limits){
    const key=side+" "+part,d=clearances.get(key)
    assert.ok(d>2&&d<max,`${key} clearance outside 2–${max} mm: ${d}`)
    console.log(key,"clearance (mm)",d.toFixed(1))
  }
}

function checkTurns(){
  const iris=meshes.find(m=>j.materials[m.primitive.material].name==="WhaleIris")
  const line=meshes.find(m=>j.materials[m.primitive.material].name==="WhaleFringeLine")
  assert.ok(iris&&line,"Expected a portrait study with skinned irises and fringe outline")
  groups.fringe=Array.from(arrays[line.primitive.indices],i=>i+line.offset)
  const probes=irisProbes(iris.pos,arrays[iris.primitive.attributes.TEXCOORD_0])
  const saved=nodes.map(o=>[o.position.clone(),o.quaternion.clone()])
  const point=new T.Vector3(),ray=new T.Ray()
  const start=head.quaternion.clone()
  const gaze=j.animations.find(a=>a.name==="gazeLevel")
  assert.equal(gaze?.channels.length,2,"Expected two gaze tracks")
  let sampled=0,hits=0,centres=0,maxBlocked=0,firstHit
  for(const pitch of [-15,0,15]){
    const motion=new WhaleDynamics(new Map(j.nodes.map((n,i)=>[n.name,nodes[i]])))
    for(let frame=0;frame<=60;frame++){
      motion.restore()
      // Sweep through the tracking range, reverse, then settle at rest.
      const amount=frame<48?Math.sin(Math.PI*frame/12):0
      head.quaternion.copy(start).multiply(new T.Quaternion().setFromEuler(new T.Euler(pitch*rad,28*rad*amount,0)))
      for(const {target,sampler} of gaze.channels){
        const values=arrays[gaze.samplers[sampler].output]
        nodes[target.node].position.fromArray(values,3).lerp(point.fromArray(values,amount>0?0:6),Math.abs(amount))
      }
      motion.step(1/60,"idle")
      update()
      for(const x of [-.032,.032]){
        ray.origin.set(x,1.505,.975)
        const blocked=[0,0]
        for(const {side,vertex,centre} of probes){
          point.fromArray(coords,3*(iris.offset+vertex))
          ray.direction.subVectors(point,ray.origin).normalize()
          sampled++
          const far=ray.origin.distanceTo(point)
          assert.ok(Number.isFinite(far)&&far>.3&&far<1,"Invalid skinned iris position")
          const hit=trees.hair.raycastFirst(ray,T.DoubleSide,0,far)
            ??trees.fringe.raycastFirst(ray,T.FrontSide,0,far)
          if(!hit)continue
          firstHit??={pitch,frame,x,side,vertex}
          hits++
          if(centre)centres++
          blocked[side<0?0:1]++
        }
        maxBlocked=Math.max(maxBlocked,...blocked)
      }
    }
    motion.restore()
  }
  delete groups.fringe
  delete trees.fringe
  nodes.forEach((o,i)=>{o.position.copy(saved[i][0]);o.quaternion.copy(saved[i][1])})
  update()
  console.log("Hair across irises",{sampled,hits,centres,maxBlocked,firstHit})
  assert.equal(hits,0,"Hair obscures the iris during a turn")
}

// Conservative envelope: apply all WhaleSpeechMotion peaks simultaneously,
// even though the headset staggers them. Sample only the three speaking clips.
const emphasis=process.argv.includes("--emphasis")
const speaking=["talk","chat","explain"]
const accents=emphasis?[["spine",.45],["chest",.7],["neck",1.3],["hand.L",3.2]].map(([name,deg])=>{
  const bone=nodes[j.nodes.findIndex(n=>n.name===name)]
  assert.ok(bone,"Missing voice joint "+name)
  const axis=name==="hand.L"?new T.Vector3(0,0,1):new T.Vector3(1,0,0)
  return [bone,new T.Quaternion().setFromAxisAngle(axis,deg*rad)]
}):[]
if(emphasis)assert.ok(speaking.every(name=>clips.some(c=>c.name===name)),"Missing speaking clip")
for(const clip of clips){
  for(const [root,bind] of optionalRoots)root.quaternion.fromArray(bind)
  const times=arrays[clip.samplers[0].input],count=times.length
  const gaze=follow?new GazeExpressionController({anchorBody:true}):null
  const issues={}
  const kneeTrack=clip.channels.find(c=>c.target.path==="weights"&&j.nodes[c.target.node].name==="Body"&&
    j.meshes[j.nodes[c.target.node].mesh].extras?.targetNames?.[0]==="KneeFold")
  const foldKeys=kneeTrack&&arrays[clip.samplers[kneeTrack.sampler].output]
  const drapeTrack=clip.channels.find(c=>c.target.path==="weights"&&j.nodes[c.target.node].name==="Spring_59_skirt")
  const {drape:drapeKeys,apron:apronKeys,gather:gatherKeys}=drapeTrack?skirtWeights(
    j.meshes[j.nodes[drapeTrack.target.node].mesh].extras.targetNames,
    arrays[clip.samplers[drapeTrack.sampler].output],count,clip.name):{}
  const tailTrack=clip.channels.find(c=>c.target.path==="weights"&&j.nodes[c.target.node].name==="Spring_60_whale_tail")
  const tailKeys=tailTrack&&arrays[clip.samplers[tailTrack.sampler].output]
  if(liftedTail&&clip.name==="sitSeiza"){
    assert.equal(meshes.filter(m=>m.tail).length,1)
    assert.equal(tailKeys?.length,count)
    assert.ok(tailKeys.every((v,i)=>v>=0&&v<=1&&Math.abs(v-tailKeys[count-1-i])<1e-5))
    assert.ok(tailKeys[0]===0&&tailKeys.at(-1)===0&&Math.max(...tailKeys)===1)
  }else if(liftedTail)assert.ok(!tailTrack,"Unexpected tail lift outside sitSeiza")
  if(seatedDrape&&clip.name==="sitSeiza"){
    assert.equal(meshes.filter(m=>m.drape).length,2)
    assert.equal(drapeKeys?.length,count)
    if(j.asset.extras.silhouette)assert.ok(apronKeys&&meshes.filter(m=>m.apron).length===2)
  }else if(clip.name==="tailGreeting"&&j.asset.extras.greetingFold){
    assert.equal(meshes.filter(m=>m.gather).length,2)
    assert.equal(gatherKeys?.length,count)
  }else if(seatedDrape)assert.ok(!drapeTrack,"Unexpected drape outside sitSeiza")
  if(clip.name==="sitSeiza"&&kneeFold){
    assert.equal(foldKeys?.length,count)
    assert.ok(foldKeys[0]===0&&foldKeys.at(-1)===0&&Math.max(...foldKeys)>.99)
  }
  const trackStance=checkStance&&!overlays&&["idle","listen","talk"].includes(clip.name)
  const stanceStat=trackStance?{
    ref:null,maxSoleSlideMm:0,maxCollarSlideMm:0,minSoleY:Infinity,
    hipMinX:Infinity,hipMaxX:-Infinity,
    kneeMinDeg:Infinity,kneeMaxDeg:-Infinity,
    kneeFlipCount:0,counterSamples:0,counterBad:0,
  }:null
  const soleSet=trackStance?new Set(soleVerts):null
  const _pH=new T.Vector3(),_pK=new T.Vector3(),_pA=new T.Vector3(),_v1=new T.Vector3(),_v2=new T.Vector3()
  for(const {target:t,sampler:s} of clip.channels){
    if(t.path!=="scale")continue
    const values=arrays[clip.samplers[s].output]
    assert.ok(values.slice(0,3).every(v=>v===1)&&values.slice(-3).every(v=>v===1),"Gather must release before exiting")
  }
  const q=new T.Quaternion(),vec=new T.Vector3()
  // Negative indices sample a crossfade from idle into the first four frames.
  const cases=overlays?(canPullHem(clip.name,true)?tracking.concat(pulls):tracking):[null]
  // Include both edges of the short interval when the hand carries the fabric.
  const greetingFold=clip.name==="tailGreeting" && j.asset.extras.greetingFold
  if(checkGrip&&greetingFold){
    cases.push(...lightPulls)
    gripSamples+=(2*count-1)*lightPulls.length
  }
  const step=overlays&&!greetingFold?Math.max(1,Math.floor((count-1)/8)):.5
  for(let f=overlays?0:-4;f<=count-1;f+=step)for(const test of cases){
    dynamics?.restore()
    const weight=f<0?(f+4)/4:1
    const at=f<0?weight*4:f
    const frame=Math.floor(at),mix=at-frame
    for(const {target:t,sampler:s} of clip.channels){
      const v=arrays[clip.samplers[s].output],o=nodes[t.node]
      const base=rest.get(t.node+":"+t.path)
      if(t.path==="rotation"){
        o.quaternion.fromArray(v,4*frame)
        if(mix)o.quaternion.slerp(q.fromArray(v,4*(frame+1)),mix)
        if(weight<1&&base)o.quaternion.slerp(q.fromArray(base),1-weight)
      }
      if(t.path==="scale"){
        o.scale.fromArray(v,3*frame)
        if(mix)o.scale.lerp(vec.fromArray(v,3*(frame+1)),mix)
        if(weight<1)o.scale.lerp(vec.set(1,1,1),1-weight)
      }
      if(t.path==="translation"){
        o.position.fromArray(v,3*frame)
        if(mix)o.position.lerp(vec.fromArray(v,3*(frame+1)),mix)
        if(weight<1&&base)o.position.lerp(vec.fromArray(base),1-weight)
      }
    }
    const sampleKey=keys=>keys?weight*(keys[frame]+(mix?(keys[frame+1]-keys[frame])*mix:0)):0
    const foldWeight=sampleKey(gatherKeys)
    const grip=j.asset.extras.greetingGrip?.length?foldWeight:0
    if(test)overlay(test)
    if(!gaze)dynamics?.step(1/60,clip.name,grip)
    if(emphasis&&speaking.includes(clip.name))
      for(const [bone,delta] of accents)bone.quaternion.multiply(delta)
    // Trace a continuous pointer path through the desktop controller. Its
    // limits and easing differ from the discontinuous ±28° stress inputs.
    if(gaze){
      const dt=times.at(-1)*step/(count-1)
      const time=times[frame]+(mix?(times[frame+1]-times[frame])*mix:0)
      const g=gaze.step(dt,{clip:clip.name,pointing:true,x:Math.sin(2.1*time),y:Math.sin(3.2*time)})
      torso.quaternion.multiply(q.setFromEuler(new T.Euler(g.bodyPitch,g.bodyYaw,0)))
      head.quaternion.multiply(q.setFromEuler(new T.Euler(g.headPitch,g.headYaw,g.headRoll)))
      dynamics?.step(dt,clip.name,grip)
    }
    update(sampleKey(foldKeys),sampleKey(drapeKeys),sampleKey(tailKeys),sampleKey(apronKeys),foldWeight)
    seams?.sample(clip.name,f)
    checkWaist?.(clip.name,f)
    total++
    if(!overlays && clip.name==="sitSeiza" && f===Math.floor(count/2)){
      if(process.argv.includes("--lap")||process.argv.includes("--digits"))checkLap()
      if(process.argv.includes("--hem"))checkHem()
      const hem=new T.Box3(),vertex=new T.Vector3()
      for(const i of groups.skirt)hem.expandByPoint(vertex.fromBufferAttribute(attr,i))
      console.log("Seated hem (m)",hem.min.toArray(),hem.max.toArray())
      assert.ok(hem.max.x-hem.min.x<1.08&&hem.max.z<.96&&hem.min.y<.05,"Seated hem must settle within the stage")
      for(const side of ["L","R"]){
        let gap=Infinity
        for(const i of new Set(groups[side])){
          const point=new T.Vector3().fromBufferAttribute(attr,i)
          gap=Math.min(gap,trees.skirt.closestPointToPoint(point).distance)
        }
        console.log(side,"lap clearance (mm)",(gap*1000).toFixed(1))
        assert.ok(gap>.002&&gap<.015,"Forearm cuff should settle just above the apron")
      }
    }
    if(clip.name==="sitSeiza"){
      // A clip-wide minimum alone would pass even if the character floated
      // between lifting the shoes and bringing the folded skirt to the floor.
      let lowest=Infinity
      for(let k=1;k<coords.length;k+=3)lowest=Math.min(lowest,coords[k])
      floor=Math.min(floor,lowest)
      maxFloorGap=Math.max(maxFloorGap,lowest)
    }
    if(stanceStat&&f>=0){
      if(!stanceStat.ref){
        stanceStat.ref=new Float32Array(footVerts.length*3)
        for(let j0=0;j0<footVerts.length;j0++){
          const vi=footVerts[j0]*3
          stanceStat.ref[j0*3]=coords[vi];stanceStat.ref[j0*3+1]=coords[vi+1];stanceStat.ref[j0*3+2]=coords[vi+2]
        }
      }
      for(let j0=0;j0<footVerts.length;j0++){
        const vi=footVerts[j0]*3
        const x=coords[vi],y=coords[vi+1],z=coords[vi+2]
        const dx=x-stanceStat.ref[j0*3],dy=y-stanceStat.ref[j0*3+1],dz=z-stanceStat.ref[j0*3+2]
        const dMm=Math.hypot(dx,dy,dz)*1000
        if(soleSet.has(footVerts[j0]))stanceStat.maxSoleSlideMm=Math.max(stanceStat.maxSoleSlideMm,dMm)
        else stanceStat.maxCollarSlideMm=Math.max(stanceStat.maxCollarSlideMm,dMm)
        stanceStat.minSoleY=Math.min(stanceStat.minSoleY,y)
      }
      const hx=stanceBones.hips.getWorldPosition(_pH).x
      stanceStat.hipMinX=Math.min(stanceStat.hipMinX,hx)
      stanceStat.hipMaxX=Math.max(stanceStat.hipMaxX,hx)
      for(const [uK,lK,fK] of [["uLegL","lLegL","footL"],["uLegR","lLegR","footR"]]){
        stanceBones[uK].getWorldPosition(_pH)
        stanceBones[lK].getWorldPosition(_pK)
        stanceBones[fK].getWorldPosition(_pA)
        _v1.subVectors(_pK,_pH).normalize()
        _v2.subVectors(_pA,_pK).normalize()
        const deg=Math.acos(Math.max(-1,Math.min(1,_v1.dot(_v2))))/rad
        stanceStat.kneeMinDeg=Math.min(stanceStat.kneeMinDeg,deg)
        stanceStat.kneeMaxDeg=Math.max(stanceStat.kneeMaxDeg,deg)
        if(_pK.z<Math.min(_pH.z,_pA.z)-.005||deg<1||deg>30)stanceStat.kneeFlipCount++
      }
      const hRoll=worldRollDeg("hips"),sRoll=worldRollDeg("chest")-hRoll
      if(Math.abs(hRoll)>.5){
        stanceStat.counterSamples++
        if(hRoll*sRoll>=0)stanceStat.counterBad++
      }
    }
    let fail=false
    for(const [a,b] of pairs){
      if(trees[a].bvhcast(trees[b],identity,{intersectsTriangles:(u,v)=>u.intersectsTriangle(v)})){
        ;(issues[a+"-"+b+(test?"@"+test:"")]??=[]).push(f)
        fail=true
      }
    }
    if(fail)bad++
  }
  if(stanceStat){
    const shiftMm=(stanceStat.hipMaxX-stanceStat.hipMinX)*1000
    console.log(`Stance ${clip.name}: shift=${shiftMm.toFixed(1)} mm, maxSoleSlide=${stanceStat.maxSoleSlideMm.toFixed(3)} mm, maxCollarSlide=${stanceStat.maxCollarSlideMm.toFixed(2)} mm, minSoleY=${(stanceStat.minSoleY*1000).toFixed(2)} mm, kneeAngle=${stanceStat.kneeMinDeg.toFixed(1)}..${stanceStat.kneeMaxDeg.toFixed(1)} deg, kneeFlips=${stanceStat.kneeFlipCount}, counter=${stanceStat.counterSamples-stanceStat.counterBad}/${stanceStat.counterSamples}`)
    assert.ok(stanceStat.maxSoleSlideMm<.5,`${clip.name}: sole slide ${stanceStat.maxSoleSlideMm.toFixed(3)} mm >= 0.5 mm`)
    assert.ok(stanceStat.maxCollarSlideMm<2.5,`${clip.name}: collar slide ${stanceStat.maxCollarSlideMm.toFixed(2)} mm >= 2.5 mm`)
    assert.ok(stanceStat.minSoleY>=-.001,`${clip.name}: sole floor dip ${(stanceStat.minSoleY*1000).toFixed(2)} mm`)
    assert.ok(shiftMm>=15,`${clip.name}: lateral hip shift ${shiftMm.toFixed(1)} mm < 15.0 mm`)
    assert.equal(stanceStat.kneeFlipCount,0,`${clip.name}: knee flip/hyperextension detected`)
    assert.ok(stanceStat.counterSamples>0&&stanceStat.counterBad===0,`${clip.name}: missing or inverted torso counter-balance`)
  }
  if(Object.keys(issues).length)console.log(clip.name,Object.entries(issues).map(([k,v])=>k+"="+v.length+"["+v[0]+".."+v.at(-1)+"]").join(" "))
}
if(dynamics){
  for(const hair of [true,false]){
    const contacts=dynamics.points.filter(p=>p.hair===hair).reduce((sum,p)=>sum+p.contacts,0)
    console.log(hair?"Hair contacts":"Cloth contacts",contacts)
    assert.ok(contacts>0,"No contact response in sampled poses")
  }
}
seams?.report()
if(checkGrip){
  assert.ok(gripSamples>0)
  console.log("Additional light pulls",gripSamples)
}
console.log({total,bad,floor,maxFloorGap})
if(groundedStudies.has(study))assert.ok(Number.isFinite(maxFloorGap)&&maxFloorGap<.006,
  `Seated transition leaves the floor by ${maxFloorGap*1000} mm`)
if(bad||!Number.isFinite(floor)||floor < -.001)process.exitCode=1
