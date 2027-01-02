import test from "node:test"
import assert from "node:assert/strict"
import {applyWhaleLighting} from "./whaleLighting.mjs"

test("legacy exports, unlit meshes and iris paint retain the original renderer", () => {
  for (const [name,v,standard] of [["WhaleFace",undefined,true],["WhaleFace",1,false],["WhaleIris",1,true]]) {
    const material = {name,isMeshStandardMaterial:standard}
    assert.equal(applyWhaleLighting(material,v),false)
    assert.equal(material.onBeforeCompile,undefined)
  }
})

test("skin, hair and cloth compile separately without overwriting emission or alpha", () => {
  const keys = new Set()
  for (const name of ["WhaleFace","Material_hair","Material_upper_body"]) {
    const material = {name,isMeshStandardMaterial:true}
    assert.ok(applyWhaleLighting(material,1))
    const shader = {fragmentShader:"#include <opaque_fragment>"}
    material.onBeforeCompile(shader)
    assert.match(shader.fragmentShader,/outgoingLight \+=/)
    assert.match(shader.fragmentShader,/#include <opaque_fragment>/)
    assert.equal(shader.fragmentShader.includes("glint"),name === "Material_hair")
    keys.add(material.customProgramCacheKey())
  }
  assert.equal(keys.size,3)
})

test("V34 only changes opted-in hair, weave, lining and pin programs", () => {
  const cacheKey = (name,whaleFinish) => {
    const material = {name,isMeshStandardMaterial:true,userData:{whaleFinish}}
    if(!applyWhaleLighting(material,1))return null
    const shader = {fragmentShader:"#include <opaque_fragment>"}
    material.onBeforeCompile(shader)
    assert.match(shader.fragmentShader,/#include <opaque_fragment>/)
    assert.doesNotMatch(shader.fragmentShader,/undefined/)
    return material.customProgramCacheKey()
  }
  for (const [name,program] of [
    ["Material_hair","locks"],["Material_upper_body","weave"],
    ["Material_lower_body","weave"],["Material_accessories","weave"],
    ["WhalePearlTrim","jewel"],["Whale satin lining","lining"]
  ]){
    assert.equal(cacheKey(name,34),"whale-light-34-"+program)
    assert.notEqual(cacheKey(name,34),cacheKey(name))
    assert.equal(cacheKey(name,33),cacheKey(name))
  }
  for (const name of ["WhaleFace","Material_skin_unified","Material_head.001","WhaleIris","WhaleJawLine"]){
    assert.equal(cacheKey(name,34),cacheKey(name))
  }
})
