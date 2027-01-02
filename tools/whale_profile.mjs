import assert from "node:assert/strict"
import {PreviewSpeech,previewVowels} from "../desktop/whaleBehavior.mjs"

// Review landmarks in mm on the exported bind meshes, from chin to cheek.
// These are regression limits, not measurements of a drawing or a headset.
const legacy=[[1424,25],[1436,42],[1448,54],[1460,63],[1472,67]]
const tapered=[[1424,18],[1436,36.4],[1448,50],[1460,61],[1472,66.3]]
const sculpted=[[1424,20],[1436,36.7],[1448,51.9],[1460,62.4],[1472,66.7]]

// Project the original landmarks through the same chin-anchored similarity.
// Reject missing V54 calibration instead of measuring at the wrong latitude.
export function headLandmarks(doc){
  const version=Number(doc.asset?.extras?.remaster?.split(" ").at(-1))
  const scale=version>=54 ? doc.asset.extras.proportions54?.headScale : 1
  if(version>=54)assert.equal(scale,1.067,"Missing V54 head scale")
  return (x,y)=>[x*scale,1415+(y-1415)*scale]
}

// Both irises share an atlas. Select the centre and eight points on the
// inner colour ring independently on each disc, before skinning.
export function irisProbes(pos,uv){
  const probes=[]
  for(const side of [-1,1]){
    for(let i=0;i<9;i++){
      const a=(i-1)*Math.PI/4,r=i===0?0:.2
      const u=.5+r*Math.cos(a),v=.5+r*Math.sin(a)
      let best=Infinity,vertex
      for(let k=0;k<pos.length/3;k++){
        if(side*pos[k*3]<=0)continue
        const gap=Math.hypot(uv[2*k]-u,uv[2*k+1]-v)
        if(gap<best){best=gap;vertex=k}
      }
      assert.ok(best<.06,"Missing iris probe on side "+side)
      probes.push({side,vertex,centre:i===0})
    }
  }
  assert.equal(new Set(probes.map(p=>p.vertex)).size,18,"Duplicate iris probe")
  return probes
}

// Intersect triangle edges rather than choosing the closest vertex, which
// would change the measurement when a cheek is subdivided. Ignore the neck
// and back of the head. Return unsigned distances from the midline in mm.
export function profileAt(pos,indices,height){
  const y=height/1000
  let left=0,right=0
  for(let i=0;i<indices.length;i++){
    const a=3*indices[i],b=3*indices[i%3===2?i-2:i+1]
    const ya=pos[a+1],yb=pos[b+1]
    if(ya===yb||y<Math.min(ya,yb)||y>Math.max(ya,yb))continue
    const t=(y-ya)/(yb-ya)
    if(pos[a+2]+t*(pos[b+2]-pos[a+2])<.245)continue
    const x=1000*(pos[a]+t*(pos[b]-pos[a]))
    left=Math.max(left,-x)
    right=Math.max(right,x)
  }
  assert.ok(left>0&&right>0,`Missing face section at ${height} mm`)
  return [left,right]
}

// Overlay the desktop phrase on each exported talk key. Force the eyelids
// through three stages at each time to cover collisions with short vowels
// independently of the random blink timer.
export function* speechProfiles(doc,arrays,names){
  const clip=doc.animations.find(c=>c.name==="talk")
  const track=clip?.channels.find(c=>c.target.path==="weights"&&doc.nodes[c.target.node].name==="Head")
  assert.ok(track,"Missing talk weights for Head")
  const sampler=clip.samplers[track.sampler]
  assert.equal(sampler.interpolation??"LINEAR","LINEAR")
  const times=arrays[sampler.input],data=arrays[sampler.output]
  assert.equal(data.length,times.length*names.length)
  assert.ok(times.length>1&&times[0]===0&&times.every((t,i)=>Number.isFinite(t)&&(!i||t>times[i-1])),
    "Invalid talk timeline")
  assert.ok(data.every(Number.isFinite),"Invalid talk weights")
  const speech=new PreviewSpeech()
  const index=name=>{
    const i=names.indexOf(name)
    assert.ok(i>=0,`Missing expression ${name}`)
    return i
  }
  const blink=index("EA_blink"),channels=previewVowels.map(index)
  for(let i=0;i<times.length;i++){
    const base=data.slice(i*names.length,(i+1)*names.length)
    const vowels=speech.step(times[i]-(times[i-1]??0),true)
    channels.forEach((k,j)=>{base[k]=Math.max(base[k],vowels[j])})
    for(const amount of [0,.5,1]){
      const weights=base.slice()
      weights[blink]=Math.max(weights[blink],amount)
      yield {label:`talk key ${i}, blink ${amount}`,weights}
    }
  }
}

// At the centre of the lips the blink key should not modify articulation.
// A morph adds the same delta at every speech weight, so check it directly.
export function checkLips(pos,blink,vowels){
  const centres=[]
  for(let i=0;i<pos.length;i+=3){
    if(Math.abs(pos[i])>.001)continue
    centres.push(i)
    const shift=1000*Math.hypot(blink[i],blink[i+1],blink[i+2])
    assert.ok(shift<.1,`Blink moves lip centre by ${shift} mm`)
  }
  assert.ok(centres.length,"Missing lip centre")
  for(const [name,delta] of vowels){
    const dy=centres.map(i=>1000*delta[i+1])
    assert.ok(Math.min(...dy)<-1&&Math.max(...dy)>1,`Missing lip movement for ${name}`)
  }
}

export function checkProfile(doc,arrays,includeSpeech=false){
  const point=headLandmarks(doc)
  const version=Number(doc.asset?.extras?.remaster?.split(" ").at(-1))
  // The two archived V31 experiments carry a draft tag and the earlier outline.
  const weight=doc.asset?.extras?.silhouette?.jawWeight??1
  assert.ok(weight>=0&&weight<=1,"Invalid jaw weight")
  const sections=version>=31&&!doc.asset.extras.draft
    ?sculpted.map(([h,x],i)=>[h,tapered[i][1]+weight*(x-tapered[i][1])])
    :version>=13?tapered:legacy
  const mesh=doc.meshes[doc.nodes.find(n=>n.name==="Head").mesh]
  const names=mesh.extras.targetNames
  const skin=mesh.primitives.find(p=>doc.materials[p.material].name==="WhaleFace")
    ??mesh.primitives.find(p=>doc.materials[p.material].name.startsWith("Material_head"))
  const line=mesh.primitives.find(p=>doc.materials[p.material].name==="WhaleJawLine")
  assert.ok(skin&&line,"Expected a portrait study with both face skin and jaw line")
  assert.equal(names.length,23)
  for(const p of [skin,line])assert.equal(p.targets.length,names.length)
  const rows=[]
  function check(label,weights){
    const [face,ink]=[skin,line].map(p=>{
      const base=arrays[p.attributes.POSITION]
      const positions=base.slice()
      weights.forEach((w,i)=>{
        if(w===0)return
        const delta=arrays[p.targets[i].POSITION]
        assert.equal(delta.length,base.length)
        for(let k=0;k<positions.length;k++)positions[k]+=w*delta[k]
      })
      return positions
    })
    for(const [y,x] of sections){
      const [width,height]=point(x,y)
      const cheeks=profileAt(face,arrays[skin.indices],height)
      const outline=profileAt(ink,arrays[line.indices],height)
      for(const [side,x] of cheeks.entries()){
        const where=`${label} at ${height} mm (${side?"right":"left"})`
        assert.ok(Math.abs(x-width)<1,`${where}: half width ${x} mm`)
        const gap=outline[side]-x
        assert.ok(gap>.15&&gap<2.5,`${where}: outline offset ${gap} mm`)
      }
      if(label==="rest")rows.push(cheeks.map(v=>v.toFixed(1)).join("/"))
    }
  }
  check("rest",[])
  names.forEach((name,i)=>check(name,names.map((_,k)=>Number(i===k))))
  if(includeSpeech){
    const lips=mesh.primitives.find(p=>p!==skin&&doc.materials[p.material].name==="WhaleFace")
      ??mesh.primitives.find(p=>doc.materials[p.material].name==="DeepSeek_Mouth_LipSkin")
    assert.ok(lips,"Missing lip skin")
    const delta=name=>{
      const target=lips.targets[names.indexOf(name)]
      assert.ok(target,`Missing lip expression ${name}`)
      return arrays[target.POSITION]
    }
    checkLips(arrays[lips.attributes.POSITION],delta("EA_blink"),previewVowels.map(name=>[name,delta(name)]))
    let count=0
    for(const {label,weights} of speechProfiles(doc,arrays,names)){
      check(label,weights)
      count++
    }
    console.log("Combined talk and blink samples",count)
  }
  return rows
}
