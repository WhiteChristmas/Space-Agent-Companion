// Offline desktop playback of a local delivery model. No headset or live session.
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import {fileURLToPath} from "node:url"
import {parseArgs} from "node:util"
import * as T from "../desktop/node_modules/three/build/three.module.js"
import {clone} from "../desktop/node_modules/three/examples/jsm/utils/SkeletonUtils.js"
import {WhaleDynamics} from "../desktop/dynamics.mjs"
import {GazeExpressionController} from "../desktop/gazeController.mjs"
import * as behavior from "../desktop/whaleBehavior.mjs"
import {loadPlayback} from "./whale_playback.mjs"
import {reviewGlb} from "./whale_pico_channels.mjs"

const sequences=[
  {name:"抬手",at:.4},{name:"停留",at:1.2},{name:"收手",at:2},
  ...[2.5,2.55,2.75,3,4,5,6,7,7.25,7.45,7.5].map(at=>({name:"跪坐 "+at+" 秒",seat:true,at}))
]
const modes=["combined","fade","inertia"]
const deps={T,clone,WhaleDynamics,GazeExpressionController,behavior}

// Both the numerical check and the viewer run this fixed-step player. Keep
// Avatar.jsx's order: restore overrides, move paused exit, mix, then inertia.
function player({T,clone,WhaleDynamics,GazeExpressionController,behavior},glb,seq,hz,mode){
  const {WhaleMotionLibrary,WhaleTouches,PreviewSpeech,previewVowels,whaleRest,seatExitSeconds}=behavior
  const model=clone(glb.scene),mixer=new T.AnimationMixer(model)
  const clips=new Map(glb.animations.map(clip=>[clip.name,clip]))
  const library=new WhaleMotionLibrary(clips),taps=new WhaleTouches()
  const bones=new Map(),faces=[]
  const rawNames=new Map(glb.json.nodes.map(n=>[T.PropertyBinding.sanitizeNodeName(n.name||""),n.name]))
  model.traverse(o=>{
    if(o.isBone)bones.set(rawNames.get(o.name)??o.name,o)
    if(o.morphTargetDictionary?.EA_blink!=null)faces.push(o)
  })
  const dynamics=new WhaleDynamics(bones)
  if(mode==="fade")dynamics.turns=[] // Cloth and hair remain active in every mode.
  const head=bones.get("head"),base=head.quaternion.clone()
  const gaze=new GazeExpressionController({anchorBody:true}),speech=new PreviewSpeech()
  const gazeLayers=["gazeLevel","gazePitch"].map(name=>{
    const layer=mixer.clipAction(clips.get(name)).play()
    layer.paused=true
    return layer
  })
  const frames=t=>Math.round(t*hz)
  const start=frames(seq.seat?2.2:.6),cut=start+(seq.seat?Math.ceil(seq.at*hz):frames(seq.at))
  const answer=seq.seat?null:cut+frames(.8)
  const end=(answer??cut)+frames(seq.seat?1.4:1.2)
  let active,exit,frame=0
  const events=[],overrides=[]
  function act(name,once=false){
    if(active?.getClip().name==="sitSeiza"&&active.time>0&&active.time<10&&name!=="sitSeiza"){
      active.paused=true
      exit={at:active.time,elapsed:0,name,once}
      return
    }
    const clip=clips.get((once?null:library.next(name))||name)
    if(!clip)throw new Error("Missing clip "+name)
    const next=mixer.clipAction(clip)
    const blend=behavior.whaleBlendSeconds(active?.getClip().name,clip.name)
    if(active&&active!==next){
      if(mode==="inertia")active.stop()
      else active.fadeOut(blend)
    }
    next.reset()
    if(mode!=="inertia")next.fadeIn(blend)
    next.setLoop(once?T.LoopOnce:T.LoopRepeat,once?1:Infinity).play()
    active=next
    events.push({frame,name:clip.name})
  }
  function touch(){
    const e={pointerId:1,isPrimary:true,button:0,clientX:100,clientY:100}
    taps.begin(e)
    taps.release({...e,type:"pointerup"})
    return taps.accept(0,-.32,{clip:active.getClip().name,time:active.time,blocked:!!exit})
  }
  function step(){
    // Put the fractional step at the start of the sit. This keeps the
    // interrupted frame and both neighbours exactly 1/hz apart at 2.55 s.
    const dt=seq.seat&&frame===start?seq.at-(cut-start-1)/hz:1/hz
    if(frame===start)act(seq.seat?whaleRest(clips,0):"wave",true)
    if(frame===cut){
      if(seq.seat){
        if(Math.abs(active.time-seq.at)>1e-9)throw new Error("Missed seated interruption")
        active.time=seq.at // Remove accumulated rounding at the inclusive touch boundaries.
        const response=touch()
        if(!response)throw new Error("Seated touch rejected")
        act(response,true)
      }else act("listen")
    }
    if(frame===answer)act("talk")
    for(const [weights,i,value] of overrides)weights[i]=value
    overrides.length=0
    dynamics.restore()
    head.quaternion.copy(base)
    const clip=active.getClip().name,talking=clip==="talk",attending=clip==="listen"
    const gs=gaze.step(dt,{clip,talking,pointing:talking||attending})
    gazeLayers[0].time=(gs.eyeX+1)/2
    gazeLayers[1].time=(gs.eyeY+1)/2
    if(exit){
      exit.elapsed+=dt
      active.time=seatExitSeconds(exit.at,exit.elapsed)
      if(active.time===0||active.time===10){
        const {name,once}=exit
        exit=null
        act(name,once)
      }
    }
    mixer.update(dt)
    // The scripted requests all precede clip completion. A shorter replacement
    // clip must not be measured as a frozen pose or an unplanned idle return.
    if(!exit&&!active.isRunning())throw new Error("Unexpected end of "+active.getClip().name)
    const vowels=speech.step(dt,talking,attending)
    for(const obj of faces){
      const weights=obj.morphTargetInfluences
      function overlay(name,value,force=false){
        const i=obj.morphTargetDictionary[name]
        if(i==null||(!force&&value<=weights[i]))return
        overrides.push([weights,i,weights[i]])
        weights[i]=value
      }
      overlay("EA_blink",gs.blink)
      overlay("EA_brow_surprised",gs.browLift)
      overlay("EA_brow_relaxed",gs.browRelax)
      overlay("EA_happy_mouth",gs.microSmile)
      previewVowels.forEach((key,i)=>overlay(key,vowels[i],talking||attending||speech.release>0))
    }
    base.copy(head.quaternion)
    head.quaternion.multiply(new T.Quaternion().setFromEuler(new T.Euler(gs.headPitch,gs.headYaw,gs.headRoll)))
    dynamics.step(dt,active.getClip().name)
    model.updateMatrixWorld(true)
    frame++
  }
  act("idle")
  return {model,bones,start,cut,answer,end,events,step,get frame(){return frame},
    get weight(){return active.getEffectiveWeight()},
    get action(){return exit?"起身":active.getClip().name}}
}

const joints=["shoulder","hand","foot"].flatMap(part=>[".L",".R"].map(side=>part+side))
const round=x=>Math.round(x*1000)/1000
function measure(glb,seq,hz,mode){
  const p=player(deps,glb,seq,hz,mode)
  const result={name:seq.name,hz,mode,shoulderDegS:0,wristDegS:0,stepMm:0,firstMm:0,
    residualMm:0,ankleMm:0,ankleStepMm:0,requestMm:0,peakFrame:0,
    reverseMm:0,reverseJoint:null,reverseFrame:null,shoulderDropMm:0,shoulderTurnMm:0}
  function peak(key,value){
    assert.ok(Number.isFinite(value),"Invalid "+key)
    result[key]=Math.max(result[key],value)
  }
  const last=new Map(),feet=new Map()
  const heights=[]
  for(let f=0;f<p.end;f++){
    p.step()
    if(f<p.start-1)continue
    if(p.events.at(-1).frame===f)assert.ok(p.weight>0,"New action absent on its first frame")
    for(const key of joints){
      const bone=p.bones.get(key)
      assert.ok(bone,"Missing joint "+key)
      const pos=bone.getWorldPosition(new T.Vector3()).multiplyScalar(1000)
      const q=bone.getWorldQuaternion(new T.Quaternion()).normalize()
      const prior=last.get(key)
      const delta=prior&&pos.clone().sub(prior.pos)
      last.set(key,{pos,q,delta})
      const ankle=key.startsWith("foot")
      if(ankle){
        if(!prior)feet.set(key,pos)
        // Measure landing relative to the same foot in idle. The feet are
        // intentionally free while sitting and throughout the rise.
        if(!seq.seat||p.action==="wave")peak("ankleMm",pos.distanceTo(feet.get(key)))
      }
      if(key==="hand.R"&&Math.abs(f-(p.cut-1))<=1)heights.push(pos.y)
      if(f<p.cut)continue
      if(ankle)peak("ankleStepMm",delta.length())
      else{
        if(key.startsWith("shoulder")){
          // A vertical rebound can coincide with forward travel. Track it
          // independently of the angle test and of the worst joint's name.
          peak("shoulderDropMm",-delta.y)
          peak("shoulderTurnMm",Math.min(prior.delta.y,-delta.y))
        }
        peak(key.startsWith("hand")?"wristDegS":"shoulderDegS",q.angleTo(prior.q)*180/Math.PI*hz)
        if(delta.length()>result.stepMm)result.peakFrame=f-p.cut
        peak("stepMm",delta.length())
      }
      // A single-frame out-and-back spike can be much smaller than the
      // intentional upward travel. Check for reversals throughout the run.
      if(delta.dot(prior.delta)<-Math.SQRT1_2*delta.length()*prior.delta.length()){
        const travel=Math.min(delta.length(),prior.delta.length())
        if(travel>result.reverseMm)Object.assign(result,{reverseMm:travel,reverseJoint:key,reverseFrame:f-p.cut})
      }
      if(f===p.cut||f===p.answer||p.events.at(-1).frame===f){
        if(f===p.cut)peak("requestMm",delta.length())
        peak("firstMm",delta.length())
        peak("residualMm",delta.clone().sub(prior.delta).length())
      }
    }
  }
  assert.deepEqual(p.events.map(e=>e.name),seq.seat?["idle","sitSeiza","wave"]:["idle","wave","listen","talk"])
  if(seq.seat){
    const frames=p.events.at(-1).frame-p.cut+1
    assert.ok(frames>1&&frames<=Math.ceil(.35*hz),"Unexpected seat exit time")
    result.exitMs=frames*1000/hz
  }else result.liftMmS=(heights[1]-heights[0])*hz
  return result
}

// Regression budgets for the V36 player. The two ablations expose the
// tradeoff between the first frame and later acceleration, not release gates.
function check(rows){
  const issues=[]
  for(const row of rows.filter(r=>r.mode==="combined")){
    const seat=row.exitMs!=null,slow=row.hz===30
    const caps=seat?{
      firstMm:slow?24:12,residualMm:slow?40:11,requestMm:5,
      ankleMm:1,ankleStepMm:slow?60:45,stepMm:slow?194:93,
      shoulderDegS:70,wristDegS:slow?1675:1810,
      shoulderDropMm:slow?19:10,shoulderTurnMm:slow?4:2,reverseMm:slow?7:2
    }:{
      firstMm:slow?55:20,residualMm:slow?38:10,ankleMm:4,
      stepMm:slow?120:55,shoulderDegS:70,wristDegS:700
    }
    const label=row.name+" "+row.hz+" Hz "
    for(const [key,limit] of Object.entries(caps)){
      if(!(row[key]<=limit))issues.push(label+key+" "+round(row[key])+" > "+limit)
    }
    if(!seat){
      const v=row.liftMmS
      if(!(row.name==="抬手"?v>300:row.name==="收手"?v< -300:Math.abs(v)<300))
        issues.push(label+"unexpected wrist velocity at interruption")
    }
  }
  return issues
}

async function viewer(player,deps,GLTFLoader,applyWhaleLighting,sequences,modes){
  const {T}=deps
  const id=name=>document.getElementById(name)
  const message=id("status")
  const glb=await new GLTFLoader().parseAsync(
    Uint8Array.from(atob(id("model").textContent),c=>c.charCodeAt(0)).buffer,"")
  id("model").remove()
  glb.json=glb.parser.json
  const {remaster,profile,whaleLighting}=glb.json.asset.extras
  id("title").textContent=remaster+" · "+profile
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,30)
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true})
  const stage=id("stage")
  stage.append(renderer.domElement)
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  const key=new T.DirectionalLight(0xfff7ed,2.2),rim=new T.DirectionalLight(0xe1ddff,2)
  key.position.set(3,5,5)
  rim.position.set(-4,3,-3)
  scene.add(new T.HemisphereLight(0xfffaff,0xffdbcd,1.8),key,rim)
  const materials=new Set()
  glb.scene.traverse(obj=>{
    if(!obj.isMesh||materials.has(obj.material))return
    const mat=obj.material
    materials.add(mat)
    if(mat.name==="ContactShadow"){mat.depthWrite=false;mat.forceSinglePass=true}
    applyWhaleLighting(mat,whaleLighting)
  })
  const box=new T.Box3().setFromObject(glb.scene,true)
  const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3())
  function fit(){
    const w=stage.clientWidth,h=stage.clientHeight,angle=+id("view").value
    const aspect=w/h,top=Math.max(size.y,Math.max(size.x,size.z)/aspect)*.54
    renderer.setSize(w,h)
    camera.position.set(8*Math.sin(angle),0,8*Math.cos(angle)).add(center)
    camera.lookAt(center)
    Object.assign(camera,{left:-top*aspect,right:top*aspect,top,bottom:-top})
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
  }
  const menu=id("sequence"),slider=id("timeline"),toggle=id("pause"),mode=id("mode")
  for(const [i,seq] of sequences.entries()){
    menu.add(new Option(seq.seat?seq.name+" · 触碰后起身":"招手 · "+seq.name+"时倾听再回答",i))
  }
  for(const [i,name] of ["淡入淡出与惯性","仅淡入淡出","仅惯性"].entries())mode.add(new Option(name,modes[i]))
  let p,playing=true,pending=0,last=performance.now()
  const hz=30
  function reset(){
    if(p){
      scene.remove(p.model)
      p.model.traverse(o=>o.skeleton?.dispose())
    }
    p=player(deps,glb,sequences[+menu.value],hz,mode.value)
    slider.max=p.end
    scene.add(p.model)
    pending=0
  }
  function seek(target){
    if(target<p.frame)reset()
    while(p.frame<target)p.step()
    renderer.render(scene,camera)
    slider.value=p.frame
    const offset=p.frame-1-p.cut
    message.textContent=p.action+"   ·   "+(offset<0?"打断前 ":"打断后 ")+Math.abs(offset)+" 帧"
  }
  function pause(value){
    playing=!value
    toggle.textContent=value?"播放":"暂停"
  }
  function restart(){reset();seek(1);pause(false)}
  menu.onchange=restart
  mode.onchange=()=>{const target=p.frame;reset();seek(target)}
  id("view").onchange=fit
  toggle.onclick=()=>pause(playing)
  slider.oninput=()=>{pause(true);seek(+slider.value)}
  id("cut").onclick=()=>{pause(true);seek(p.cut+1)}
  id("back").onclick=()=>{pause(true);seek(Math.max(1,p.frame-1))}
  id("next").onclick=()=>{pause(true);seek(Math.min(p.end,p.frame+1))}
  function draw(now){
    if(playing&&!document.hidden){
      pending+=Math.min(.1,(now-last)/1000)*hz*(+id("speed").value)
      const n=Math.floor(pending)
      if(n>0){
        pending-=n
        if(p.frame===p.end)reset()
        seek(Math.min(p.end,p.frame+n))
      }
    }
    last=now
    requestAnimationFrame(draw)
  }
  fit()
  restart()
  new ResizeObserver(fit).observe(stage)
  requestAnimationFrame(draw)
}

async function saveViewer(input,output){
  const root=fileURLToPath(new URL("../",import.meta.url))
  const privateDir=fs.realpathSync(path.join(root,"build/portraits"))
  const dir=fs.realpathSync(path.dirname(output))
  assert.ok((dir===privateDir||dir.startsWith(privateDir+path.sep))&&output.endsWith(".html"),
    "Keep the embedded private portrait in an existing build/portraits/ directory")
  if(fs.existsSync(output))assert.ok(fs.lstatSync(output).isFile()&&fs.statSync(output).nlink===1)
  const {build}=await import("../desktop/node_modules/esbuild/lib/main.js")
  const source=[
    'import * as T from "three"',
    'import {clone} from "three/addons/utils/SkeletonUtils.js"',
    'import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js"',
    'import {WhaleDynamics} from "./dynamics.mjs"',
    'import {GazeExpressionController} from "./gazeController.mjs"',
    'import * as behavior from "./whaleBehavior.mjs"',
    'import {applyWhaleLighting} from "./whaleLighting.mjs"',
    player.toString(),viewer.toString(),
    'viewer(player,{T,clone,WhaleDynamics,GazeExpressionController,behavior},GLTFLoader,applyWhaleLighting,'
      +JSON.stringify(sequences)+','+JSON.stringify(modes)+')',
    '.catch(e=>{document.getElementById("status").textContent="加载失败，请检查 WebGL";console.error(e)})'
  ].join("\n")
  const bundle=await build({stdin:{contents:source,resolveDir:path.join(root,"desktop")},
    bundle:true,write:false,platform:"browser",format:"iife",minify:true,target:"es2022"})
  const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; connect-src blob:">
<title>大肥鱼 · 连续动作复看</title>
<style>
*{box-sizing:border-box}
body{margin:0;height:100dvh;display:flex;flex-direction:column;background:white;color:#172e54;font:15px "Segoe UI","Microsoft YaHei UI",sans-serif}
header,footer,nav{padding:12px 20px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
header,footer{justify-content:space-between}
header{font-weight:600}
small{color:#536785;font-weight:400}
select,button{font:inherit;color:inherit;border:1px solid #c7d5eb;background:#f6f9ff;border-radius:8px;padding:6px 9px;cursor:pointer}
button:hover,select:hover{border-color:#4671b9}
#pause{background:#2057bb;color:white}
#stage{min-height:0;flex:1;background:radial-gradient(ellipse,#fff,#e3edff)}
#timeline{flex:1;min-width:130px}
output{font-variant-numeric:tabular-nums}
</style>
<header><span id="title">大肥鱼 · 连续动作复看</span><small>仅限本地 · 页面内含私有模型 · 30 帧/秒</small></header>
<nav><select id="sequence" aria-label="动作"></select><select id="mode" aria-label="过渡"></select>
<select id="view" aria-label="机位"><option value="0">正面</option><option value="-.78">斜侧</option><option value="-1.57">侧面</option></select>
<select id="speed" aria-label="速度"><option value="1">1×</option><option value=".25">0.25×</option></select></nav>
<main id="stage"></main>
<footer><button id="pause">暂停</button><button id="back">上一帧</button><button id="next">下一帧</button>
<button id="cut">打断首帧</button><input id="timeline" type="range" min="1" aria-label="播放进度"><output id="status">正在加载本地模型…</output></footer>
<script type="application/octet-stream" id="model">${reviewGlb(fs.readFileSync(input)).toString("base64")}</script>
<script>${bundle.outputFiles[0].text}</script></html>`
  fs.writeFileSync(output,html)
}

const {positionals,values}=parseArgs({allowPositionals:true,options:{html:{type:"string"},json:{type:"boolean"}}})
assert.equal(positionals.length,1,"Usage: node tools/check_whale_interruptions.mjs <delivery.glb> [--html build/portraits/review.html] [--json]")
const input=positionals[0]
const glb=await loadPlayback(input)
const {profile,remaster}=glb.json.asset.extras
assert.ok(["desktop","headset"].includes(profile),"Expected a delivery model")
assert.equal(glb.animations.find(a=>a.name==="sitSeiza")?.duration,10)
const raw=[30,72].flatMap(hz=>modes.flatMap(mode=>sequences.map(seq=>measure(glb,seq,hz,mode))))
const issues=check(raw)
const rows=raw.map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==="number"?round(v):v])))
if(values.html)await saveViewer(input,values.html)
if(values.json)console.log(JSON.stringify({profile,remaster,rows,issues},null,2))
else{
  console.log(remaster,profile)
  console.table(rows)
}
if(issues.length){
  console.error(issues.join("\n"))
  process.exitCode=1
}
