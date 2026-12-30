import {handRig} from "./whale_hands.mjs"
import {portraitRig,profiles,rot} from "./portrait_rig.mjs"
import {seatRig} from "./whale_seat.mjs"
import {EYELID_PIVOTS} from "./whale_eyelids.mjs"

// Helper: accumulate bone weights multiplicatively, then keep top-4 normalized to 1.0.
function writeTop4(i, map, joints, weights) {
  const entries = []
  for (const [id, w] of map) {
    if (w > 1e-6) entries.push([id, w])
  }
  if (!entries.length) {
    joints.set([0, 0, 0, 0], 4 * i)
    weights.set([1, 0, 0, 0], 4 * i)
    return
  }
  entries.sort((a, b) => b[1] - a[1])
  const top = entries.slice(0, 4)
  let sum = 0
  for (const [, w] of top) sum += w
  const k = 4 * i
  for (let s = 0; s < 4; s++) {
    if (s < top.length) {
      joints[k + s] = top[s][0]
      weights[k + s] = top[s][1] / sum
    } else {
      joints[k + s] = 0
      weights[k + s] = 0
    }
  }
}

// Skeleton calibrated to the supplied front view. Coordinates are normalized by standing height.
export function rigWhale(doc, xyz, indices, add, legTags=null){
  const {bone,bind,clip,eyes}=portraitRig(doc,add)
  const root=bone("Root",null,-.026,.43,.04)
  const spine=bone("Spine",root,-.026,.51,.04)
  const chest=bone("Chest",spine,-.026,.62,.04)
  const head=bone("Head",chest,-.026,.78,.04)
  const tail=bone("Fluke",root,.05,.39,-.13)
  const backHairL=bone("BackHairL",chest,-.095,.73,-.075)
  const backHairR=bone("BackHairR",chest,.045,.73,-.075)
  const left=bone("LeftSleeve",chest,-.11,.715,.05)
  const leftElbow=bone("LeftElbow",left,-.131,.605,.060)
  const leftHand=bone("LeftHand",leftElbow,-.195,.515,.059)
  const right=bone("RightSleeve",chest,.056,.715,.05)
  const rightElbow=bone("RightElbow",right,.081,.605,.060)
  const rightHand=bone("RightHand",rightElbow,.145,.515,.059)
  const hands=handRig(bone,[leftHand,rightHand])
  // The mouth is painted into a continuous surface. Scale around the lip seam
  // so that closing does not move the chin or pull the corners apart.
  const width=bone("LipWidth",head,-.027,.831,.096)
  const lips=["UpperLip","LowerLip","LeftCorner","RightCorner"].map(
    name=>bone(name,width,-.027,.831,.096))
  // Narrow at a small opening, broaden near full voice.
  const lipTracks=amount=>[
    [width,"scale",(t,u)=>{
      const a=amount(t,u)
      return [1-.18*Math.sin(Math.PI*a)+.1*a,1,1]
    }],
    ...lips.map((id,i)=>[id,"scale",(t,u)=>{
      const open=amount(t,u)
      return [1,[.18,.13,.19,.19][i]+open*[.79,1.09,.68,.68][i],1]
    }])
  ]
  const ahoge=bone("Ahoge",head,-.035,.955,.085)
  const eyelidL=bone("EyelidL",head,...EYELID_PIVOTS.left)
  const eyelidR=bone("EyelidR",head,...EYELID_PIVOTS.right)
  const seat=seatRig(xyz,indices,bone,root,legTags)
  const count=xyz.length/3,joints=new Uint16Array(count*4),weights=new Float32Array(count*4)
  const ramp=(a,b,v)=>{const t=Math.min(1,Math.max(0,(v-a)/(b-a)));return t*t*(3-2*t)}

  // Follow connected surfaces below the elbow. Spatial thresholds alone pull
  // fingers towards the skirt and stretch the cuff across unrelated triangles.
  const parents=Uint32Array.from({length:count},(_,i)=>i)
  const seen=new Map()
  const find=i=>parents[i]===i?i:(parents[i]=find(parents[i]))
  const join=(a,b)=>{parents[find(a)]=find(b)}
  for(let i=0;i<count;i++){
    const key=xyz.subarray(3*i,3*i+3).join(",")
    if(seen.has(key))join(i,seen.get(key))
    seen.set(key,i)
  }
  for(let k=0;k<indices.length;k+=3){
    const a=indices[k],b=indices[k+1],c=indices[k+2]
    if(Math.max(xyz[3*a+1],xyz[3*b+1],xyz[3*c+1])<.68){join(a,b);join(b,c)}
  }
  const sleeves=new Set()
  for(let i=0;i<count;i++){
    const u=Math.abs(xyz[3*i]+.026),y=xyz[3*i+1],z=xyz[3*i+2]
    if(y>.46&&y<.55&&u>.176&&z>.023)sleeves.add(find(i))
  }

  const clothMask=new Uint8Array(count)
  const acc=new Map()
  const addW=(id,w)=>{if(w>1e-6)acc.set(id,(acc.get(id)||0)+w)}
  const scaleAcc=factor=>{
    if(factor>=1)return
    if(factor<=0){acc.clear();return}
    for(const [id,w] of acc)acc.set(id,w*factor)
  }

  for(let i=0;i<count;i++){
    const tag=legTags?legTags[i]:0
    if(Math.abs(tag)===5){hands.skin(i,Math.sign(tag),xyz,joints,weights);continue}
    if(tag===3){joints.set([eyelidL,0,0,0],4*i);weights.set([1,0,0,0],4*i);continue}
    if(tag===4){joints.set([eyelidR,0,0,0],4*i);weights.set([1,0,0,0],4*i);continue}
    if(seat.legSkin(i,joints,weights))continue

    const x=xyz[3*i], y=xyz[3*i+1], z=xyz[3*i+2], u=Math.abs(x+.026)
    // Smooth wide-ramp overlay factors (ZERO hard cliffs across waist, tail, shoulder, or wrist).
    const fluke=ramp(.36,.46,y)*ramp(.055,.145,x)*ramp(-.035,-.105,z)*ramp(.61,.50,y)
    const upper=ramp(.042+.28*(.70-y),.092+.28*(.70-y),u)*ramp(.013,.038,z)*ramp(.76,.65,y)
    const blend=ramp(.616,.68,y)
    const arm=blend*upper+(1-blend)*Number(sleeves.has(find(i)))
    const backHair=ramp(-.035,-.075,z)*ramp(.535,.585,y)*ramp(.815,.765,y)*(1-arm)*(1-fluke)
    const dx=x+.027
    const lip=ramp(.026,.011,Math.abs(dx))*ramp(.017,.007,Math.abs(y-.831))*ramp(.072,.086,z)

    // 1. Base continuous skirt + spine/chest/head/ahoge chain
    acc.clear()
    const {entries:skEntries,skirtW,rem}=seat.skirtWeights(x,y,z)
    for(const [id,w] of skEntries)addW(id,w)
    if(rem>0){
      const sBlend=ramp(.43,.55,y)
      const cBlend=ramp(.51,.67,y)
      const neck=ramp(.735,.805,y)
      const ahogeW=ramp(.952,.972,y)
      addW(root,rem*(1-sBlend))
      addW(spine,rem*sBlend*(1-cBlend))
      const torsoUpper=rem*sBlend*cBlend
      addW(chest,torsoUpper*(1-neck))
      const headTotal=torsoUpper*neck
      addW(head,headTotal*(1-ahogeW))
      addW(ahoge,headTotal*ahogeW)
    }

    // 2. Multiplicative tail overlay (smoothly blends Fluke into Root/SkirtRight/Spine)
    if(fluke>0){
      scaleAcc(1-fluke)
      addW(tail,fluke)
    }

    // 3. Multiplicative back-hair secondary sway overlay
    if(backHair>0){
      scaleAcc(1-backHair)
      const hr=ramp(-.045,-.005,x)
      addW(backHairL,backHair*(1-hr))
      addW(backHairR,backHair*hr)
    }

    // 4. Multiplicative arm chain (Sleeve -> Elbow -> Hand -> Fingers)
    if(arm>0){
      scaleAcc(1-arm)
      const isLeft=x<-.026
      const sId=isLeft?left:right
      const eId=isLeft?leftElbow:rightElbow
      const hId=isLeft?leftHand:rightHand
      const fore=ramp(.63,.575,y)
      const wrist=ramp(-.024,-.002,.6*(u-.17)-.8*(y-.515))
      const wSleeve=1-fore
      const wElbow=fore*(1-wrist)
      const wHand=fore*wrist
      addW(sId,arm*wSleeve)
      addW(eId,arm*wElbow)
      addW(hId,arm*wHand)
    }

    // 5. Multiplicative painted lip overlay
    if(lip>0){
      scaleAcc(1-lip)
      const corner=ramp(.004,.011,Math.abs(dx))
      const up=ramp(.829,.833,y)
      addW(lips[0],lip*(1-corner)*up)
      addW(lips[1],lip*(1-corner)*(1-up))
      addW(lips[dx<0?2:3],lip*corner)
    }

    writeTop4(i,acc,joints,weights)

    if(tag===0&&((skirtW>.05&&arm<.25&&fluke<.25&&backHair<.25)||(y>=.52&&y<.69&&z>.028&&Math.abs(x+.025)<.085&&arm<.25&&fluke===0))){
      clothMask[i]=1
    }
  }

  const gaze=eyes("whale",head,xyz,joints,weights)
  bind(joints,weights)
  const {sin,cos}=Math

  for(const [name,duration,pitch,turn,tilt,swing,lift,tailMul=1,ahogeAmp=6,asymmetric=true] of profiles){
    const beat=t=>(1-cos(t))*.5
    const perk=name==="think"||name==="puzzle"||name==="surprise"||name==="shake"
    const torsoX=t=>name==="bow"?10*beat(t):1.8*sin(t)
    const torsoY=t=>name==="shake"?5*sin(2*t):2.3*sin(t)
    const torsoZ=t=>Math.min(swing*.45,4.2)*sin(t)
    const hairTurn=t=>name==="shake"?turn*.35*sin(2*t-.55):turn*.22*sin(t-.55)
    const hairPitch=name==="bow"?5.5:1.4
    const wave=name==="wave"||name==="hello"
    const phase=(u,delay)=>ramp(delay,.32+delay,u)*ramp(.92+delay,.69+delay,u)
    const flick=u=>Math.sin((u-.28)*Math.PI*8)*ramp(.25,.36,u)*ramp(.77,.66,u)
    clip(name,duration,[
      [spine,"rotation",t=>rot(torsoX(t)*.45,torsoY(t)*.45,torsoZ(t)*.45)],
      [chest,"rotation",t=>rot(torsoX(t)*.55,torsoY(t)*.55,torsoZ(t)*.55)],
      [head,"rotation",t=>rot(
        pitch*beat(t),
        name==="shake"?turn*sin(2*t):turn*sin(t),
        tilt*beat(t))],
      [tail,"rotation",t=>rot(3*tailMul*sin(2*t),12*tailMul*sin(t),10*tailMul*sin(t)-3*tailMul*sin(2*t))],
      [backHairL,"rotation",t=>rot(hairPitch*beat(t),hairTurn(t),2.2*sin(t-.5)-Math.min(3,swing*.2)*sin(t-.4))],
      [backHairR,"rotation",t=>rot(hairPitch*beat(t),hairTurn(t),2.2*sin(t-.5)+Math.min(3,swing*.2)*sin(t-.4))],
      ...[left,right].flatMap((shoulder,i)=>{
        const s=i?1:-1
        const greet=wave&&i===1
        const raise=wave?1:lift*(asymmetric&&!i ? .45 : .85)
        const spread=wave?1:Math.min(11,swing*.45+raise*.25)
        const present=i&&["explain","chat","talk"].includes(name)
        const emphatic=["cheer","jump","stretch"].includes(name)
        // The elbow follows the shoulder, then the wrist settles last.
        const p=(u,lag)=>ramp(.02+lag,.43+lag,u)*ramp(.98,.53+lag,u)
        return [
          [shoulder,"rotation",(t,u)=>{
            const a=greet?phase(u,0):p(u,0)
            const z=greet?29:emphatic?30:spread-5
            return rot(-5+(greet?-15:-raise*.75)*a,-s*(greet?8:3)*a,s*(-5+(z+5)*a))
          }],
          [i?rightElbow:leftElbow,"rotation",(t,u)=>{
            const a=greet?phase(u,.035):p(u,.045)
            const bend=greet?96:emphatic?52:present?15:-4-raise*.25
            return rot(5+(greet?-13:present?-35:-raise)*a,-s*15*(1-(greet?1:.25)*a),
              s*(-4+(bend+4)*a+(greet?3*flick(u):0)))
          }],
          [i?rightHand:leftHand,"rotation",(t,u)=>{
            const a=greet?phase(u,.055):p(u,.08)
            return rot(21+(greet?-9:present?-16:2)*a,-s*21*(1-(greet?1:.35)*a),
              s*(-7+(greet?25:present?14:2)*a+(greet?13*flick(u):0)))
          }]
        ]
      }),
      ...hands.tracks(name),
      [ahoge,"rotation",t=>rot(
        perk?ahogeAmp*sin(2*t):ahogeAmp*.7*sin(t),
        ahogeAmp*.35*sin(t),
        ahogeAmp*0.9*sin(perk?2*t:t))],
      ...seat.standTracks(),
      ...seat.swayTracks(name,swing,lift),
      ...lipTracks(t=>{
        if(["talk","chat","explain","gaga"].includes(name))return .1+.8*beat(6*t)
        if(["laugh","cheer","surprise","wave"].includes(name))return .12+.78*beat(t)
        return .04+.04*beat(t)
      })
    ])
  }

  clip("sitSeiza",10,[
    ...seat.tracks(),
    [spine,"rotation",(t,u)=>{
      const p=u<.5?ramp(.02,.22,u):ramp(.92,.75,u)
      return rot((4*p+1.2*sin(2*t))*.45,1.5*.45*sin(t),1.4*.45*sin(2*t))
    }],
    [chest,"rotation",(t,u)=>{
      const p=u<.5?ramp(.02,.22,u):ramp(.92,.75,u)
      return rot((4*p+1.2*sin(2*t))*.55,1.5*.55*sin(t),1.4*.55*sin(2*t))
    }],
    [head,"rotation",t=>rot(2*sin(3*t),6*sin(2*t),3*sin(t))],
    [tail,"rotation",(t,u)=>{
      const p=u<.5?ramp(.02,.22,u):ramp(.92,.75,u)
      return rot(-22*p+3*sin(2*t),14*sin(2*t),8*sin(2*t))
    }],
    [backHairL,"rotation",(t,u)=>{
      const p=u<.5?ramp(.02,.22,u):ramp(.92,.75,u)
      return rot(6*p+1.2*sin(2*t-.5),1.5*sin(2*t-.5),1.5*sin(t-.4))
    }],
    [backHairR,"rotation",(t,u)=>{
      const p=u<.5?ramp(.02,.22,u):ramp(.92,.75,u)
      return rot(6*p+1.2*sin(2*t-.5),1.5*sin(2*t-.5),1.5*sin(t-.4))
    }],
    ...[left,right].map((id,i)=>{
      const s=i?1:-1
      return [id,"rotation",(_,u)=>{
        const p=u<.5?ramp(.01,.20,u):ramp(.92,.75,u)
        return rot(-5-10*p-9*sin(Math.PI*p),-s*16*p,s*(7*sin(Math.PI*p)-5-7*p))
      }]
    }),
    ...[leftElbow,rightElbow].map((id,i)=>{
      const s=i?1:-1
      return [id,"rotation",(_,u)=>{
        const p=u<.5?ramp(.01,.20,u):ramp(.92,.75,u)
        return rot(5-25*p,-s*(15+p),-s*(4+13*p))
      }]
    }),
    ...[leftHand,rightHand].map((id,i)=>{
      const s=i?1:-1
      return [id,"rotation",(_,u)=>{
        const p=u<.5?ramp(.01,.20,u):ramp(.92,.75,u)
        return rot(21-7*p,-s*(21-11*p),-s*(7-p))
      }]
    }),
    ...hands.tracks("sitSeiza"),
    [ahoge,"rotation",t=>rot(0,0,5*sin(4*t))],
    ...lipTracks(()=>.05)
  ])
  clip("jawLevel",1,lipTracks((_,u)=>u))
  clip("blinkLevel",1,[
    [eyelidL,"scale",(_,u)=>[1,.04+.96*u,1]],
    [eyelidR,"scale",(_,u)=>[1,.04+.96*u,1]],
  ])
  gaze()
  return clothMask
}
