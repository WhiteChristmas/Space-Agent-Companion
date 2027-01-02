// Local, offline turntable. No desktop or headset services are needed.
import {strict as assert} from "node:assert"
import {readFileSync, mkdirSync, writeFileSync} from "node:fs"
import {reviewGlb} from "./whale_pico_channels.mjs"
import {dirname,join,resolve} from "node:path"
import {fileURLToPath} from "node:url"
import {chromium} from "../build/portraits/node_modules/playwright-core/index.mjs"
import esbuild from "../desktop/node_modules/esbuild/lib/main.js"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const [target, reference] = process.argv.slice(2)
assert(target,"Pass a V34 or later GLB and optionally its pre-finish GLB")
const out = join(dirname(resolve(target)),"finish34")
const poses = {
  face:["idle",29,0,3.14,.665],
  half:["hello",31,.27,1.50,.60],
  full:["idle",29,0,.92,0],
  turn:["idle",29,2.68,1.46,.40],
  bow:["bow",34,1.18,1.38,.26],
  rise:["sitSeiza",202,2.4,1.26,-.10]
}

function reviewPage(report) {
  const titles = {face:"脸部与领针",half:"招手",full:"全身",turn:"转身",bow:"鞠躬",rise:"起身"}
  const columns = {"after-solid":"轮廓","after-paint":"底色"}
  if(report.before)columns["before-final"]="原版着色"
  columns["after-final"]="当前着色"
  const intro = report.after.mode==="desktop"?"桌面分层着色":"头显文件 · 电脑端标准 glTF 预览"
  const rows = Object.entries(poses).map(([name,[clip,frame]])=>{
    const images = Object.entries(columns).map(([key,label])=>{
      const [phase,mode] = key.split("-")
      const tags = ["light","dark"].map(t=>{
        const src = [phase,name,mode,t].join("-")+".png"
        return `<a class="${t}" href="${src}"><img alt="${titles[name]} ${label}" src="${src}"></a>`
      })
      return `<div><small>${label}</small>${tags.join("")}</div>`
    })
    return `<section><h2>${titles[name]} <small>${clip} · ${frame}/24 s</small></h2><div class="grid">${images.join("")}</div></section>`
  })
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <title>大肥鱼 · 材质对照</title><style>
    body{font:16px system-ui,sans-serif;color:#dfeaff;background:#11152a;margin:2vw}
    h1,h2{font-weight:550}h1{font-size:24px}h2{font-size:18px}small{color:#adbedc;font-size:14px}
    .grid{display:grid;grid-template-columns:repeat(${Object.keys(columns).length},1fr);gap:1vw}
    label,a{cursor:pointer}a{display:block;margin-top:8px}img{width:100%;border-radius:10px}
    #day:checked~section .dark,#night:checked~section .light{display:none}
    @media(max-width:760px){.grid{grid-template-columns:1fr 1fr}}</style>
    <h1>大肥鱼 · ${intro}</h1><p>固定动作和机位，点击查看原图。画面只供离线比对，双眼体验需在头显上确认。</p>
    <input name="bg" type="radio" id="day" checked><label for="day">浅色背景</label>
    <input name="bg" type="radio" id="night"><label for="night">深色背景</label>
    ${rows.join("")}`
}

function read(file) {
  const bytes = readFileSync(file)
  const end = 20+bytes.readUInt32LE(12)
  const doc = JSON.parse(bytes.toString("utf8",20,end))
  return {doc,binary:bytes.subarray(end+8),bytes:bytes.length}
}

const candidate = read(target)
const names = ["Material_hair","Material_upper_body","Material_lower_body",
  "Material_accessories","WhalePearlTrim","Whale satin lining"].sort()
assert.deepEqual(candidate.doc.materials.filter(m=>m.extras?.whaleFinish===34).map(m=>m.name).sort(),names)
assert.equal(candidate.doc.asset.extras.whaleLighting,1)
const specular = "KHR_materials_specular"
assert(candidate.doc.extensionsUsed.includes(specular))
assert(!candidate.doc.extensionsRequired?.includes(specular))
for(const m of candidate.doc.materials.filter(m=>names.includes(m.name) && m.emissiveTexture)){
  const factor=m.extensions?.[specular]?.specularFactor
  assert(factor>=0 && factor<1,m.name+" specular response")
}
const report = {poses,bytes:candidate.bytes}
if(reference){
  const parent = read(reference)
  assert(!parent.doc.materials.some(m=>m.extras?.whaleFinish===34),"Reference already uses V34")
  assert.equal(candidate.doc.asset.extras.profile,parent.doc.asset.extras.profile)
  assert(parent.binary.equals(candidate.binary),"GLB data differs. Use the immediate pre-finish export")
  const protectedDoc = ({asset:{extras:{remaster,...extras},...asset},materials,extensionsUsed,...rest})=>({...rest,
    asset:{...asset,extras},
    extensionsUsed:extensionsUsed.filter(ext=>ext!==specular),
    materials:materials.filter(m=>!names.includes(m.name))})
  assert.deepEqual(protectedDoc(parent.doc),protectedDoc(candidate.doc))
  for(const [i,m] of candidate.doc.materials.entries()){
    const old = parent.doc.materials[i]
    assert.equal(m.name,old.name)
    if(!names.includes(m.name))continue
    assert.deepEqual(m.pbrMetallicRoughness.baseColorTexture,old.pbrMetallicRoughness.baseColorTexture)
    assert.deepEqual(m.emissiveTexture,old.emissiveTexture)
    const paint = x => (x.pbrMetallicRoughness.baseColorFactor??[1,1,1,1])
      .map((c,k)=>c+(x.emissiveFactor?.[k]??0))
    const colors = paint(old)
    assert(paint(m).every((c,k)=>Math.abs(c-colors[k])<1e-6),m.name+" paint changed")
  }
  report.deltaBytes = candidate.bytes-parent.bytes
}

// Match the orthographic camera, key, rim and hemisphere of desktop/Avatar.jsx.
// Pose directly in the mixer, keeping gaze, speech and wall-clock time fixed.
async function setup(THREE,GLTFLoader,applyWhaleLighting) {
  const gltf = await new GLTFLoader().loadAsync("/model.glb")
  const {profile,whaleLighting} = gltf.parser.json.asset.extras
  const headset = profile==="headset"
  const model = gltf.scene
  const renderer = new THREE.WebGLRenderer({alpha:true,antialias:true})
  renderer.setSize(720,720)
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1,1,1,-1,.01,100)
  const key = new THREE.DirectionalLight(0xfff7ed,2.2)
  const rim = new THREE.DirectionalLight(0xe1ddff,2)
  key.position.set(3,5,5)
  rim.position.set(-4,3,-3)
  scene.add(model,key,rim,new THREE.HemisphereLight(0xfffaff,0xffdbcd,1.8))
  const box = new THREE.Box3().setFromObject(model,true)
  const scale = 1.92/box.getSize(new THREE.Vector3()).y
  model.scale.setScalar(scale)
  model.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-scale)
  const mixer = new THREE.AnimationMixer(model)
  const meshes = [], finishes = new Set()
  model.traverse(o=>{
    if(!o.isMesh)return
    o.frustumCulled=false
    const final = o.material
    if(final.name==="ContactShadow"){
      final.depthWrite=false
      final.forceSinglePass=true
    }
    for(const map of [final.map,final.normalMap,final.roughnessMap]){
      if(map)map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy())
    }
    if(!headset)applyWhaleLighting(final,whaleLighting)
    if(headset ? final.userData.whaleFinish===34 : final.customProgramCacheKey().startsWith("whale-light-34-")){
      finishes.add(final.name)
    }
    const color = final.color.clone()
    if(final.emissiveMap && final.emissiveMap.source===final.map?.source)color.add(final.emissive)
    const flags = {side:final.side,transparent:final.transparent,alphaTest:final.alphaTest,opacity:final.opacity}
    const paint = new THREE.MeshBasicMaterial({...flags,color,map:final.map,vertexColors:final.vertexColors})
    const solid = new THREE.MeshBasicMaterial({...flags,color:0x7888ba})
    meshes.push({o,final,paint,solid})
  })
  const images = await Promise.all(gltf.parser.json.textures.map(async(_,i)=>{
    const {width,height} = (await gltf.parser.getDependency("texture",i)).image
    return [width,height]
  }))
  window.diagnostics = {images,finish:[...finishes].sort(),mode:headset?"glTF only":"desktop"}
  window.renderFrame = ([pose,mode,dark])=>{
    const [name,frame,yaw,zoom,y] = pose
    mixer.stopAllAction()
    const clip = THREE.AnimationClip.findByName(gltf.animations,name)
    if(!clip || frame>clip.duration*24)throw Error("Missing pose: "+name+" "+frame)
    const action = mixer.clipAction(clip).reset().setLoop(THREE.LoopOnce,1).play()
    action.clampWhenFinished=true
    action.paused=true
    action.time=frame/24
    mixer.update(0)
    model.rotation.y=yaw
    camera.position.set((zoom>2.4?.285:.135)*Math.sin(yaw),y,15)
    camera.zoom=zoom
    camera.updateProjectionMatrix()
    for(const row of meshes){
      row.o.material=row[mode]
      row.o.visible=mode==="final" || row.final.name!=="ContactShadow"
    }
    renderer.setClearColor(dark?0x20243c:0xf4f6fb,1)
    renderer.render(scene,camera)
    const {triangles,calls}=renderer.info.render
    const png=renderer.domElement.toDataURL().split(",")[1]
    return {png,triangles,calls}
  }
  window.timeFrame=()=>{
    const gl=renderer.getContext()
    const pixel=new Uint8Array(4)
    const times=[]
    for(let i=0;i<36;i++){
      const t=performance.now()
      renderer.render(scene,camera)
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      if(i>=5)times.push(Math.round((performance.now()-t)*1000)/1000)
    }
    const info=gl.getExtension("WEBGL_debug_renderer_info")
    return {renderer:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):"unknown",
      medianMs:times.sort((a,b)=>a-b)[15],samplesMs:times}
  }
}

const js = esbuild.buildSync({stdin:{contents:`
  import * as THREE from "three"
  import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js"
  import {applyWhaleLighting} from "./whaleLighting.mjs"
  window.ready=(${setup})(THREE,GLTFLoader,applyWhaleLighting)
`,resolveDir:join(root,"desktop")},bundle:true,write:false}).outputFiles[0].text
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({channel:"msedge",headless:true,args:["--enable-unsafe-swiftshader","--no-first-run"]})
try{
  for(const [label,file] of [["before",reference],["after",target]]){
    if(!file)continue
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror",e=>errors.push(e.message))
    page.on("console",e=>{if(e.type()==="error")errors.push(e.text())})
    await page.route("**/*",route=>route.request().url()==="https://local.invalid/model.glb"
      ?route.fulfill({body:reviewGlb(readFileSync(file)),contentType:"model/gltf-binary"})
      :route.fulfill({contentType:"text/html",body:"<main/>"}))
    await page.goto("https://local.invalid/")
    await page.addScriptTag({content:js})
    await page.evaluate(()=>window.ready)
    const stats = report[label] = await page.evaluate(()=>window.diagnostics)
    if(label==="after")assert.deepEqual(stats.finish,names)
    for(const [pose,args] of Object.entries(poses)){
      for(const mode of label==="before"?["final"]:["solid","paint","final"]){
        for(const dark of [false,true]){
          const {png,triangles,calls} = await page.evaluate(t=>window.renderFrame(t),[args,mode,dark])
          assert.deepEqual(errors,[])
          const name = [label,pose,mode,dark?"dark":"light"].join("-")+".png"
          writeFileSync(join(out,name),Buffer.from(png,"base64"))
          if(pose==="full" && mode==="final" && dark){
            Object.assign(stats,{triangles,calls},await page.evaluate(()=>window.timeFrame()))
          }
        }
      }
    }
    await page.close()
    console.log(label,stats.mode,stats.triangles,"triangles",stats.calls,"draws",stats.medianMs,"ms")
  }
  if(reference){
    for(const key of ["triangles","calls","images"])assert.deepEqual(report.after[key],report.before[key])
    report.deltaMedianMs = Number((report.after.medianMs-report.before.medianMs).toFixed(3))
  }
  writeFileSync(join(out,"review.json"),JSON.stringify(report,null,2)+"\n")
  writeFileSync(join(out,"index.html"),reviewPage(report))
}finally{await browser.close()}
