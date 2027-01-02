import assert from "node:assert/strict"

// glTF weight outputs interleave the targets per frame. The two shape
// curves start at different times, even though the skirt is a single node.
export function skirtWeights(names,values,count){
  const width=names.length
  assert.deepEqual(names,width===1?["SeatedDrape"]:["SeatedDrape","ApronEase"])
  assert.equal(values.length,count*width)
  const tracks=names.map((name,k)=>{
    const keys=values.filter((_,i)=>i%width===k)
    assert.ok(keys.every((v,i)=>v>=0&&v<=1&&Math.abs(v-keys[count-1-i])<1e-5),name)
    assert.ok(keys[0]===0&&keys.at(-1)===0&&Math.max(...keys)===1,name)
    for(let i=1;i<=Math.floor((count-1)/2);i++)assert.ok(keys[i]>=keys[i-1],name)
    return keys
  })
  const [drape,apron]=tracks
  // LINEAR interpolation starts changing the drape on the preceding key.
  if(apron)assert.ok(drape.every((w,i)=>w===0||
    (apron[i-1]===1&&apron[i]===1&&apron[i+1]===1)),"Apron must unfold before knee support")
  return {drape,apron}
}
