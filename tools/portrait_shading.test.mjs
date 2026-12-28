import test from "node:test"
import assert from "node:assert/strict"
import {portraitShading} from "./portrait_shading.mjs"

test("open surface stays white, overhead surface shadows a recessed point", () => {
  const vertices = [-.1,.4,.1, .1,.4,.1, .1,.6,.1, -.1,.6,.1, 0,.5,.09]
  const normals = Array(5).fill([0,0,1]).flat()
  const colors = portraitShading(vertices,normals,[0,1,2,2,3,0])
  assert.deepEqual([...colors.slice(0,4)], [255,255,255,255])
  assert.ok(colors[16] > 0 && colors[16] < 100)
  assert.deepEqual([...colors.slice(16)], [colors[16],colors[16],colors[16],255])
  const raised = vertices.map((value,i) => i%3===1 ? value+.35 : value)
  const face = portraitShading(raised,normals,[0,1,2,2,3,0])
  assert.ok(face[16] > colors[16] && face[16] < 255)
})
