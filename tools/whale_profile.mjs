import assert from "node:assert/strict"

// Review landmarks in mm on the exported 04 bind mesh, from chin to cheek.
// These are regression limits, not measurements of a drawing or a headset.
const sections=[[1424,25],[1436,42],[1448,54],[1460,63],[1472,67]]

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

export function checkProfile(doc,arrays){
  const mesh=doc.meshes[doc.nodes.find(n=>n.name==="Head").mesh]
  const names=mesh.extras.targetNames
  const skin=mesh.primitives.find(p=>doc.materials[p.material].name.startsWith("Material_head"))
  const line=mesh.primitives.find(p=>doc.materials[p.material].name==="WhaleJawLine")
  assert.ok(skin&&line,"Expected study 04 face and jaw line")
  assert.equal(names.length,23)
  for(const p of [skin,line])assert.equal(p.targets.length,names.length)
  const rows=[]
  for(const i of [-1,...names.keys()]){
    const [face,ink]=[skin,line].map(p=>{
      const base=arrays[p.attributes.POSITION]
      if(i===-1)return base
      const delta=arrays[p.targets[i].POSITION]
      assert.equal(delta.length,base.length)
      return base.map((x,k)=>x+delta[k])
    })
    for(const [height,width] of sections){
      const cheeks=profileAt(face,arrays[skin.indices],height)
      const outline=profileAt(ink,arrays[line.indices],height)
      for(const [side,x] of cheeks.entries()){
        const where=`${names[i]??"rest"} at ${height} mm (${side?"right":"left"})`
        assert.ok(Math.abs(x-width)<1,`${where}: half width ${x} mm`)
        const gap=outline[side]-x
        assert.ok(gap>.15&&gap<2.5,`${where}: outline offset ${gap} mm`)
      }
      if(i===-1)rows.push(cheeks.map(v=>v.toFixed(1)).join("/"))
    }
  }
  return rows
}
