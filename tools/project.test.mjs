import {test} from "node:test"
import assert from "node:assert/strict"
import {execFileSync} from "node:child_process"
import {readFileSync, existsSync} from "node:fs"
import {fileURLToPath} from "node:url"
import {dirname,resolve} from "node:path"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const read = f => readFileSync(resolve(root,f),"utf8")
test("release metadata matches both clients, project guidance and changelog",()=>{
  const android=read("app/build.gradle.kts")
  const version=android.match(/versionName = "([^"]+)"/)[1]
  const code=android.match(/versionCode = (\d+)/)[1]
  assert.equal(read("vibelab.yaml").match(/^version:\s*\r?\n  name: "([^"]+)"/m)?.[1],version)
  for(const file of ["bridge/pyproject.toml","bridge/uv.lock"]){
    assert.equal(read(file).match(/^name = "pico-vr-voice-bridge"\r?\nversion = "([^"]+)"/m)?.[1],version,file)
  }
  const lock=JSON.parse(read("desktop/package-lock.json"))
  for(const v of [lock.version,lock.packages[""].version,JSON.parse(read("desktop/package.json")).version]){
    assert.equal(v,version)
  }
  const line=read("AGENTS.md").split("\n").find(x=>x.includes("Current Version"))
  assert.ok(line.includes(version)&&line.includes("versionCode = "+code))
  assert.ok(read("CHANGELOG.md").includes("## "+version+" "))
})

test("contributor documentation links resolve locally",()=>{
  for(const file of ["README.md","CONTRIBUTING.md","DEVELOPMENT.md","ROADMAP.md","ASSETS.md","SECURITY.md","CHANGELOG.md","TASKS.md","CHARACTER_ART.md","docs/WHALE_PLAN.md"]){
    for(const [,link] of read(file).matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)){
      if(!/^[a-z]+:/i.test(link))assert.ok(existsSync(resolve(root,dirname(file),link)),file+" → "+link)
    }
  }
})

test("private assets, configuration and generated packages stay out of Git",()=>{
  const files=execFileSync("git",["ls-files","-z"],{cwd:root,encoding:"utf8"}).split("\0")
  const privatePath=/(^|\/)(\.env(?!\.example$)(\.|$)|local\.properties$|[^/]+\.(apk|jks|keystore|sqlite3|pem|pfx)$)|^bridge\/(data|models|\.venv)\/|^app\/src\/main\/assets\/(.+-portrait\.glb|naiwa-animated.*\.glb|naiwa-refined\.glb|nailong-laugh\.mp3)$/i
  assert.deepEqual(files.filter(f=>privatePath.test(f)),[])
})

test("original dragon wings, locks and tail are skinned and loop in all body clips",()=>{
  const buf=readFileSync(resolve(root,"app/src/main/assets/dragon.glb"))
  const end=20+buf.readUInt32LE(12)
  const doc=JSON.parse(buf.toString("utf8",20,end))
  const attr=doc.meshes[0].primitives[0].attributes
  function values(id,Type){
    const a=doc.accessors[id],view=doc.bufferViews[a.bufferView]
    assert.equal(a.type,"VEC4")
    assert.equal(a.componentType,Type===Float32Array?5126:5123)
    return new Type(buf.buffer,buf.byteOffset+end+8+(view.byteOffset||0)+(a.byteOffset||0),a.count*4)
  }
  const joints=values(attr.JOINTS_0,Uint16Array),weights=values(attr.WEIGHTS_0,Float32Array)
  for(const part of ["armL","armR","elbowL","elbowR","handL","handR"]){
    const joint=doc.skins[0].joints.findIndex(i=>doc.nodes[i].name===part)
    assert.ok(joint>=0 && joints.some((j,i)=>j===joint && weights[i]>0),part)
  }
  const bones=["wingL","wingR","lockL","lockR","tail","tip"]
  const controls=new Set(["jawLevel","blinkLevel","gazeLevel"])
  const actions=doc.animations.filter(a=>!controls.has(a.name))
  assert.equal(actions.length,41)
  for(const name of bones){
    const node=doc.nodes.findIndex(n=>n.name===name)
    const joint=doc.skins[0].joints.indexOf(node)
    assert.ok(joint>=0 && joints.some((j,i)=>j===joint && weights[i]>0),name)
    for(const a of actions){
      const track=a.channels.find(c=>c.target.node===node && c.target.path==="rotation")
      assert.ok(track,a.name+" "+name)
      const q=values(a.samplers[track.sampler].output,Float32Array)
      assert.ok(q.some((x,i)=>i%4!==3 && Math.abs(x)>.001),a.name+" "+name)
      for(let i=0;i<4;i++)assert.ok(Math.abs(q[i]-q[q.length-4+i])<1e-5)
      for(let i=0;i<q.length;i+=4)assert.ok(Math.abs(Math.hypot(...q.subarray(i,i+4))-1)<1e-5)
    }
  }
})

for(const role of ["whale","dragon"]){
  test(role+" original or optional local model has valid animation and texture data",()=>{
    const base=resolve(root,"app/src/main/assets",role)
    const local=existsSync(base+"-portrait.glb")
    const buf=readFileSync(base+(local?"-portrait":"")+".glb")
    assert.equal(buf.toString("ascii",0,4),"glTF")
    assert.equal(buf.readUInt32LE(8),buf.length)
    const end=20+buf.readUInt32LE(12)
    const doc=JSON.parse(buf.toString("utf8",20,end))
    const prim=doc.meshes[0].primitives[0]
    if(local){
      assert.ok(doc.images[0].mimeType.startsWith("image/"))
      const indices=doc.accessors[prim.indices].count
      assert.ok(indices>0 && indices%3===0)
      if(role==="dragon")assert.ok(indices<=360000)
      assert.ok(read("desktop/index.html").includes("connect-src 'self' blob:"))
      if(role==="dragon"&&!doc.animations?.length)return // older local static export
    }
    const animations=new Set(doc.animations.map(a=>a.name))
    for(const name of ["idle","talk","listen","think","wave","jawLevel"])assert.ok(animations.has(name),name)
    if(!local){
      for(const [clipName,nodes,path] of [
        ["blinkLevel",["eyeL","eyeR"],"scale"],
        ["gazeLevel",["pupilL","pupilR"],"translation"],
      ]){
        const clip=doc.animations.find(a=>a.name===clipName)
        assert.ok(clip,role+" "+clipName)
        for(const nodeName of nodes){
          const target=clip.channels.find(c=>doc.nodes[c.target.node]?.name===nodeName&&c.target.path===path)
          assert.ok(target,role+" "+clipName+" "+nodeName+" "+path)
        }
      }
    }
    const weights=doc.accessors[prim.attributes.WEIGHTS_0]
    const view=doc.bufferViews[weights.bufferView]
    const offset=end+8+(view.byteOffset||0)+(weights.byteOffset||0)
    assert.equal(weights.componentType,5126)
    for(let i=0;i<weights.count;i++){
      let sum=0
      for(let j=0;j<4;j++)sum+=buf.readFloatLE(offset+16*i+4*j)
      assert.ok(Math.abs(1-sum)<.0001)
    }
  })
}
