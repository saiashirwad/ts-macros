import assert from "node:assert/strict"
import { test } from "node:test"
import * as $ from "ts-macros"
import { emitJs } from "ts-macros/emit"
import { nodeOf } from "ts-macros/ir"
import { assertType, type Equal } from "./typing.ts"

const object = $.external("row", $.Object({ age: $.Number, name: $.String }))

test("saved rows retain declared field types and widen fresh fields", () => {
  $.build(function*() {
    const declared = yield* $.let("declared", $.external("row", $.Object({ value: $.Literal("draft") })))
    const fresh = yield* $.let("fresh", { value: "draft" })
    const literal = declared.value
    const text = $.checkedProp(fresh, "value", $.String)
    assertType<Equal<$.Denotes<typeof literal>, "draft">>()
    assertType<Equal<$.Denotes<typeof text>, string>>()
    assert.equal(nodeOf(literal).type.value, "draft")
    assert.equal(nodeOf(text).type, $.String)
  })
})

test("checked property projection verifies its witness before generating JavaScript", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("row", $.Object({ age: $.Number }))],
      body: function*({ row }) {
        return $.add($.checkedProp(row, "age", $.Number), 1)
      },
    })
  })
  const code = emitJs(program)
  assert.match(code, /return row\.age \+ 1/)
  const run = new Function(`${code}\nreturn read`)()
  assert.equal(run({ age: 41 }), 42)
})

test("checked property projection rejects a missing or incompatible type witness", () => {
  assert.throws(() => $.checkedProp(object, "age", $.String), /does not match/)
  assert.throws(() => $.checkedProp(object, "missing", $.Number), /own field/)
  assert.throws(() => $.checkedProp(object, "toString", $.String), /own field/)
  const optional = $.external("row", $.Object({ age: $.Optional($.Number) }))
  assert.throws(() => $.checkedProp(optional, "age", $.Number), /optional field/)
  const erased = $.external("value", $.Unknown)
  // @ts-expect-error unknown does not supply concrete object metadata
  assert.throws(() => $.checkedProp(erased, "age", $.Number), /concrete object metadata/)
  // @ts-expect-error an opaque external has no metadata for its fields
  assert.throws(() => $.checkedProp($.external<{ age: number }>("row"), "age", $.Number), /concrete object metadata/)
  // @ts-expect-error a numeric literal has no fields
  assert.throws(() => $.checkedProp($.lift(1), "age", $.Number), /concrete object metadata/)
})

const typeChecks = () => {
  const age = $.checkedProp(object, "age", $.Number)
  // @ts-expect-error: a numeric projection cannot be compared with text
  $.gt(age, "18")
  // @ts-expect-error: a read proof does not grant write access to an erased receiver
  $.assign(age, 19)
}
void typeChecks

test("checked property projection accepts structurally equal enum witnesses", () => {
  const descriptor = $.Union($.Literal("free"), $.Literal("pro"))
  const row = $.external("row", $.Object({ plan: descriptor }))
  const projected = $.checkedProp(row, "plan", $.Union($.Literal("pro"), $.Literal("free")))
  assert.equal(nodeOf(projected).kind, "prop")
  assert.throws(() => $.checkedProp(row, "plan", $.String), /does not match/)
})

const containerTypeChecks = () => {
  const numbers = $.external("numbers", $.Array($.Number))
  // @ts-expect-error: array push retains its element type
  numbers.push("wrong")
  return $.build(function*() {
    const count = yield* $.let("count", 0)
    // @ts-expect-error: assignment retains its target type
    yield* $.assign(count, "wrong")
  })
}
void containerTypeChecks
