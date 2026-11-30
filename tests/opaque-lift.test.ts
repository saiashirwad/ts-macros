// oxlint-disable typescript/no-wrapper-object-types -- These tests specifically verify rejection of Object.
import assert from "node:assert/strict"
import { test } from "node:test"

import * as $ from "ts-macros"
import { emitTs } from "ts-macros/emit"
import { nodeOf } from "ts-macros/ir"
import type { CheckLiftable, Lift } from "../src/expr.ts"
import { assertType } from "./typing.ts"
import type { Equal } from "./typing.ts"

test("structural lifting rejects erased object types at every depth", () => {
  assertType<Equal<CheckLiftable<{}>, ["cannot lift", {}]>>()
  assertType<Equal<CheckLiftable<object>, ["cannot lift", object]>>()
  assertType<Equal<CheckLiftable<Object>, ["cannot lift", Object]>>()
  assertType<Equal<CheckLiftable<{ values: readonly { child: object }[] }>, ["cannot lift", { values: readonly { child: object }[] }]>>()
  assertType<Equal<CheckLiftable<{ child?: {} }>, ["cannot lift", { child?: {} }]>>()
  assertType<Equal<CheckLiftable<string | Object>, ["cannot lift", string | Object]>>()
  type Tree = { children: Tree[]; value: {} }
  assertType<Equal<CheckLiftable<Tree>, ["cannot lift", Tree]>>()
  assertType<Equal<Lift<{} | object | Object>, never>>()
})

test("explicit empty object nodes lift and emit normally", () => {
  const empty = $.object({})
  assert.equal($.lift(empty), empty)
  assert.equal(nodeOf($.lift({ nested: empty })).kind, "object")
  assert.equal(nodeOf($.array(empty)).kind, "array")
  const program = $.build(function*() {
    return yield* $.const("actual", empty)
  })
  assert.equal(emitTs(program), "const actual = {};")
  const external = $.external<object>("external")
  assert.equal($.lift(external), external)
  assert.equal(nodeOf($.external<(value: {}) => void>("consume")({ value: 1 })).kind, "call")
})

interface ErasedInputs {
  readonly empty: {}
  readonly object: object
  readonly boxed: Object
}

const rejectErasedValues = ({ empty, object, boxed }: ErasedInputs) => {
  // @ts-expect-error use $.object({}) for an empty object literal
  $.lift({})
  // @ts-expect-error erased empty-object types cannot be lifted
  $.lift(empty)
  // @ts-expect-error the object type carries no liftable structure
  $.lift(object)
  // @ts-expect-error Object carries no liftable structure
  $.lift(boxed)
  // @ts-expect-error object fields use the same recursive check
  $.object({ nested: empty })
  // @ts-expect-error array elements use the same recursive check
  $.array(boxed)
  // @ts-expect-error nested arrays must not hide erased types
  $.lift({ nested: [object] })
  // @ts-expect-error an erased argument cannot be passed to a broad FFI parameter
  $.external<(value: typeof object) => void>("consume")(object)
  // @ts-expect-error statement values use the same lift check
  $.return(empty)
  $.build(function*() {
    // @ts-expect-error function finals must reject erased values
    return yield* $.fn("invalid", {
      body: function*() {
        return empty
      },
    })
  })
  const arrow = $.arrow({
    body: function*() {
      return boxed
    },
  })
  // @ts-expect-error arrow finals must reject erased values
  $.const("invalid", arrow)
  $.build(function*() {
    // @ts-expect-error an annotation cannot repair the stage-1 value's erased type
    return yield* $.const("invalid", empty, $.Object({}))
  })
}
void rejectErasedValues
