// Offline QA for the private two-tier builds. Never export the supplied assets.
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {readFileSync} from "node:fs"

const hash=b=>createHash("sha256").update(b).digest("hex")
for(const role of ["whale","dragon"]){
  const mobile=readFileSync("app/src/main/assets/"+role+"-portrait.glb")
  const path="build/portraits/"+role+"-desktop.glb"
  const pc=readFileSync(path)
  assert.equal(readFileSync(path+".sha256","utf8").trim(),hash(mobile)+" "+hash(pc))
  let texture,clips
  for(const [target,b,limit] of [["headset",mobile,120000],["desktop",pc,320000]]){
    const end=20+b.readUInt32LE(12)
    const doc=JSON.parse(b.toString("utf8",20,end))
    assert.equal(b.readUInt32LE(8),b.length)
    const prim=doc.meshes[0].primitives[0],attr=prim.attributes
    function bytes(i){
      const v=doc.bufferViews[i],start=end+8+(v.byteOffset||0)
      assert.ok(start+v.byteLength<=b.length)
      return b.subarray(start,start+v.byteLength)
    }
    const map=hash(bytes(doc.images[0].bufferView))
    const names=(doc.animations||[]).map(a=>a.name)
    texture??=map
    clips??=names
    assert.equal(map,texture)
    assert.deepEqual(names,clips)
    const pos=doc.accessors[attr.POSITION],idx=doc.accessors[prim.indices]
    assert.equal(idx.componentType,5125)
    assert.ok(idx.count%3===0&&idx.count<=limit*3)
    const data=bytes(idx.bufferView)
    let max=0
    for(let i=0;i<idx.count;i++)max=Math.max(max,data.readUInt32LE(4*i))
    assert.equal(max,idx.max[0])
    assert.ok(max<pos.count)
    const xyz=bytes(pos.bufferView),normals=bytes(doc.accessors[attr.NORMAL].bufferView)
    let face=0
    for(let i=0;i<pos.count;i++){
      const p=i*12,x=xyz.readFloatLE(p),y=xyz.readFloatLE(p+4),z=xyz.readFloatLE(p+8)
      assert.ok(Number.isFinite(x+y+z))
      if(Math.abs(x+(role==="whale" ? .026 : 0))<.06&&y>.806&&y<.899&&z>.055)face++
      assert.ok(Math.abs(Math.hypot(normals.readFloatLE(p),normals.readFloatLE(p+4),normals.readFloatLE(p+8))-1)<.005)
    }
    assert.equal(names.length,role==="whale" ? 33 : 34)
    if(role==="dragon"){
      const skin=doc.skins[doc.nodes[0].skin]
      const bones=skin.joints.map(i=>doc.nodes[i].name)
      assert.equal(bones.length,15)
      const joints=bytes(doc.accessors[attr.JOINTS_0].bufferView)
      const weights=bytes(doc.accessors[attr.WEIGHTS_0].bufferView)
      const mass=new Float64Array(bones.length)
      const seams=new Map()
      for(let i=0;i<pos.count;i++){
        let sum=0
        for(let j=4*i;j<4*i+4;j++){
          const id=joints.readUInt16LE(j*2),w=weights.readFloatLE(j*4)
          assert.ok(id<bones.length&&w>=0&&w<=1)
          mass[id]+=w
          sum+=w
        }
        assert.ok(Math.abs(sum-1)<1e-5)
        const key=xyz.toString("hex",12*i,12*i+12)
        const prev=seams.get(key)
        if(prev!==undefined){
          assert.ok(joints.subarray(8*prev,8*prev+8).equals(joints.subarray(8*i,8*i+8)))
          assert.ok(weights.subarray(16*prev,16*prev+16).equals(weights.subarray(16*i,16*i+16)))
        }
        seams.set(key,i)
      }
      bones.forEach((name,i)=>assert.ok(mass[i]>1,"unbound "+name))
      for(const anim of doc.animations){
        const jaw=anim.name==="jawLevel"
        assert.equal(anim.channels.length,jaw?1:bones.length)
        for(const {target,sampler} of anim.channels){
          if(jaw)assert.equal(doc.nodes[target.node].name,"Lip")
          const out=doc.accessors[anim.samplers[sampler].output]
          const values=bytes(out.bufferView),width=target.path==="rotation"?4:3
          for(let j=0;j<width;j++){
            const first=values.readFloatLE(4*j),last=values.readFloatLE(4*((out.count-1)*width+j))
            if(!jaw)assert.ok(Math.abs(first-last)<1e-5,anim.name+" discontinuity")
            else if(j===1)assert.ok(last>first)
          }
        }
      }
    }
    if(target==="headset"){
      // Fixed sampling boxes for the two pinned source models.
      assert.ok(face>=(role==="whale" ? 4400 : 3600),role+" facial detail regression")
      const m=doc.materials[prim.material],p=m.pbrMetallicRoughness
      assert.equal(m.emissiveTexture.index,p.baseColorTexture.index)
      assert.ok(m.emissiveFactor.every((v,i)=>Math.abs(v+p.baseColorFactor[i]-1)<1e-6))
      if(role==="dragon"){
        const color=doc.accessors[attr.COLOR_0]
        assert.equal(color.count,pos.count)
        assert.equal(color.type,"VEC4")
        assert.equal(color.componentType,5121)
        assert.equal(color.normalized,true)
        const rgba=bytes(color.bufferView)
        assert.equal(rgba.length,pos.count*4)
        let shaded=0,lit=0
        for(let i=0;i<rgba.length;i+=4){
          assert.ok(rgba[i]===rgba[i+1]&&rgba[i]===rgba[i+2]&&rgba[i+3]===255)
          if(rgba[i]<180)shaded++
          if(rgba[i]>240)lit++
        }
        assert.ok(shaded>1000&&lit>1000,"missing light or shade")
      }
    }
    console.log(role,target,{triangles:idx.count/3,faceVertices:face,clips:names.length})
  }
}
