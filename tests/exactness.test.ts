import assert from "node:assert/strict"
import { test } from "node:test"
import * as $ from "ts-macros"
import { nodeOf } from "ts-macros/ir"
import type { BindingDeclaration, BuiltFunction } from "ts-macros/ir"

import { cases, emptyArray, rawObject } from "./exactness.ts"
import { emittedTypecheck } from "./typing.ts"
import type { ExactCase } from "./typing.ts"

test("denotations equal unchanged stage-2 inference, with recorded divergences", () => {
  const diagnostics = emittedTypecheck(new URL("./exactness.ts", import.meta.url), cases)
  assert.equal(diagnostics, "", diagnostics)
})

test("empty arrays attach their never-element runtime type", () => {
  assert.deepEqual(nodeOf(emptyArray).type, $.Array($.Never))
  const declaration = cases.emptyReturn.program.statements[0] as BuiltFunction
  assert.deepEqual(declaration.type?.return, $.Array($.Never))
  const field = cases.emptyField.program.statements[0] as BindingDeclaration
  assert.deepEqual((field.type as $.Object).fields.values, $.Array($.Never))
})

test("raw object fields widen as mutable locations", () => {
  assert.deepEqual(nodeOf(rawObject).type?.fields.a, { kind: "primitive", name: "number" })
})

test("diagnostic controls cannot silently omit equality with an empty list", () => {
  const empty: ExactCase = {
    program: cases.letLiteral.program,
    // @ts-expect-error diagnostic-only controls require a nonempty tuple
    diagnostics: [],
  }
  assert.throws(() => emittedTypecheck(new URL("./exactness.ts", import.meta.url), { empty }), /case "empty" must expect at least one diagnostic/)
})
