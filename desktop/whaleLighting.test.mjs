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
