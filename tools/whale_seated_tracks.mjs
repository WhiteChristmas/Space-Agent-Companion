import assert from "node:assert/strict"

// glTF interleaves the curves on a single skirt node. The seated and
// greeting clips must never drive one another's corrections.
const targets=["SeatedDrape","ApronEase","GreetingFold"]
export function skirtWeights(names,values,count,clip="sitSeiza"){
  const width=names.length
  assert.ok(width>0&&width<=targets.length&&count>2)
  assert.deepEqual(names,targets.slice(0,width))
  const greeting=clip==="tailGreeting"
  assert.ok(greeting?width===3:clip==="sitSeiza")
  assert.equal(values.length,count*width)
  const tracks=names.map((name,k)=>{
    const keys=values.filter((_,i)=>i%width===k)
    const pinch=name==="GreetingFold"
    if(pinch!==greeting){
      assert.ok(keys.every(v=>v===0),name+" should be inactive in "+clip)
      return
    }
    if(pinch){
      assert.ok(keys.every(x=>Number.isFinite(x)&&x>=0&&x<=1))
      assert.ok(keys[0]===0&&keys.at(-1)===0&&Math.max(...keys)===1)
      const peak=keys.indexOf(1)
      assert.ok(peak>count*.35&&peak<count*.6)
      for(let i=1;i<count;i++)assert.ok(i<=peak?keys[i]>=keys[i-1]:keys[i]<=keys[i-1])
      return keys
    }
    assert.ok(keys.every((v,i)=>v>=0&&v<=1&&Math.abs(v-keys[count-1-i])<1e-5),name)
    assert.ok(keys[0]===0&&keys.at(-1)===0&&Math.max(...keys)===1,name)
    for(let i=1;i<=Math.floor((count-1)/2);i++)assert.ok(keys[i]>=keys[i-1],name)
    return keys
  })
  if(greeting)return {gather:tracks[2]}
  const [drape,apron]=tracks
  // LINEAR interpolation starts changing the drape on the preceding key.
  if(apron)assert.ok(drape.every((w,i)=>w===0||
    (apron[i-1]===1&&apron[i]===1&&apron[i+1]===1)),"Apron must unfold before knee support")
  return {drape,apron}
}
