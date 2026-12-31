import test from "node:test"
import assert from "node:assert/strict"
import { expressionOffsets } from "./whale_expression.mjs"

test("expressionOffsets provides micro-expressions and neck lead without touching blink on talk", () => {
  for (const name of ["idle", "listen", "talk", "curiousLean", "bashfulTurn", "shiftWeight"]) {
    const e = expressionOffsets(name, 0.25)
    assert.ok(e && e.bones?.neck && e.morphs, `missing expression for ${name}`)
    assert.equal(e.morphs.EA_blink, undefined, `${name} must never write EA_blink`)
  }
  assert.equal(expressionOffsets("sitSeiza", 0.5), null)
})

test("expressionOffsets closes cleanly at u=0 and u=1", () => {
  for (const name of ["idle", "listen", "talk"]) {
    const a = expressionOffsets(name, 0)
    const b = expressionOffsets(name, 1)
    for (let k = 0; k < 3; k++) {
      assert.ok(Math.abs(a.bones.neck[k] - b.bones.neck[k]) < 1e-6)
    }
    for (const key of Object.keys(a.morphs)) {
      assert.ok(Math.abs(a.morphs[key] - b.morphs[key]) < 1e-6)
    }
  }
})
