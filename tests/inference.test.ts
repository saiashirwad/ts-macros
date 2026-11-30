import assert from "node:assert/strict"
import { test } from "node:test"
import * as $ from "ts-macros"
import { emitTs } from "ts-macros/emit"
import { nodeOf } from "ts-macros/ir"
import type { AnyType, BuiltFunction, Statement } from "ts-macros/ir"
import { type FnRef } from "../src/expr.ts"
import type { Logical, Primitive } from "../src/types/nodes.ts"

import { logicalType, substitute } from "../src/types/algebra.ts"

const typeNode = (expr: $.Expr<any>): AnyType | undefined => nodeOf(expr).type as AnyType | undefined

const declarationType = (statement: Statement): AnyType | undefined => (statement as { readonly type?: $.Type<any> }).type as AnyType | undefined

const primitiveName = (type: AnyType | undefined): string | undefined => (type?.kind === "primitive" ? type.name : undefined)

test("compound expression annotations preserve all known alternatives", () => {
  const mixedArray = $.array($.lift("text"), $.lift(1))
  const mixedCond = $.cond($.lift(true), $.lift("text"), $.lift(1))
  const mixedLogical = $.and($.lift("text"), $.lift(1))

  assert.equal(typeNode(mixedArray)?.kind, "array")
  assert.equal(((typeNode(mixedArray) as $.Array).element as AnyType).kind, "union")
  assert.equal(typeNode(mixedCond)?.kind, "union")
  assert.equal((typeNode(mixedLogical) as $.Literal).value, 1)
})

test("logical operators preserve TypeScript truthiness edges at runtime", () => {
  const unknown = $.Unknown
  const never = $.Never
  const number = $.Number
  const text = $.Literal("x")

  assert.equal((logicalType("&&", never, text) as Primitive).name, "never")
  assert.equal((logicalType("||", never, text) as Primitive).name, "never")
  assert.equal((logicalType("&&", unknown, text) as Primitive).name, "unknown")
  assert.equal((logicalType("||", unknown, text) as $.Object).kind, "object")
  assert.equal((logicalType("&&", number, text) as AnyType).kind, "union")
  assert.equal((logicalType("||", number, text) as AnyType).kind, "union")

  const withNever = $.Union($.Never, $.Literal(false), $.Literal(true))
  const unionAnd = logicalType("&&", withNever, text) as $.Union
  assert.equal(unionAnd.members.some((member) => (member as AnyType).kind === "primitive" && (member as Primitive).name === "never"), false)
  const unionOr = logicalType("||", $.Union($.Never, $.Literal(false)), text) as $.Literal
  assert.equal(unionOr.value, "x")

  const T = $.TypeParam("T")
  const symbolic = logicalType("&&", T, text) as Logical
  assert.equal(symbolic.kind, "logical")
  assert.equal(symbolic.op, "and")
  const reduced = substitute(symbolic, [T], [$.Literal(false)]) as $.Literal
  assert.equal(reduced.value, false)

  const negativeZeroAnd = $.and($.lift(-0), $.lift("right"))
  const negativeZeroOr = $.or($.lift(-0), $.lift("right"))
  assert.equal(Object.is((nodeOf(negativeZeroAnd).type as $.Literal).value, -0), true)
  assert.equal((nodeOf(negativeZeroOr).type as $.Literal).value, "right")
})

test("a logical type annotation must resolve its truthy and falsy alternatives before emission", () => {
  const deferred = $.build(function*() {
    yield* $.type("Result", { params: [$.TypeParam("T")], body: ({ T }) => logicalType("&&", T, $.Number) })
  })
  assert.throws(() => emitTs(deferred), /deferred logical type must be instantiated/)

  const resolved = $.build(function*() {
    yield* $.type("Result", logicalType("&&", $.String, $.Number))
  })
  assert.equal(emitTs(resolved), "type Result = \"\" | number;")
})

test("an operator rejects operands it does not admit", () => {
  $.add($.lift("n="), $.lift(1))
  // @ts-expect-error - a string cannot be subtracted from
  $.sub($.lift("text"), $.lift(1))
  // @ts-expect-error - nor can an object be compared
  $.lt($.object({ x: $.lift(1) }), $.lift(1))
  // @ts-expect-error - implicit lifting also rejects incompatible operands
  $.sub("a", { x: 1 })
})

test("generic applications enforce arity and constraints", () => {
  const T = $.TypeParam("T", $.String)
  $.build(function*() {
    const Box = yield* $.type("Box", { params: [T], body: ({ T }) => $.Object({ value: T }) })
    const boxed = Box($.Literal("valid"))
    assert.equal(boxed.args.length, 1)
    assert.equal(boxed.args[0].value, "valid")
    // @ts-expect-error - Box needs one type argument
    Box()
    // @ts-expect-error - Box takes one type argument
    Box($.String, $.String)
    Box($.Any)
    // @ts-expect-error - unknown does not extend string
    Box($.Unknown)
    // @ts-expect-error - T must extend string
    Box($.Number)
    return null
  })
})

const unappliedGeneric = function*() {
  const Result = yield* $.type("Result", { params: [$.TypeParam("T")], body: ({ T }) => T })
  // @ts-expect-error - a parameter needs a type
  $.param("x", Result)
  // @ts-expect-error - a generic alias is neither an annotation nor a liftable initializer
  $.let("x", Result)
  // @ts-expect-error - an array needs an element type
  $.Array(Result)
  // @ts-expect-error - an alias body needs a type
  $.type("Bad", Result)
}
void unappliedGeneric

test("generic function instantiation enforces arity and constraints", () => {
  const T = $.TypeParam("T", $.String)
  $.build(function*() {
    const identity = yield* $.fn("identity", {
      typeParams: [T],
      params: ({ T }) => [$.param("value", T)],
      body: function*({ value }) {
        return value
      },
    })
    const valid = $.instantiate(identity, $.Literal("valid"))
    assert.equal(nodeOf(valid).typeArgs.length, 1)
    assert.equal((nodeOf(valid).typeArgs[0] as $.Literal).value, "valid")
    $.instantiate(identity, $.Any)
    // @ts-expect-error - unknown does not extend string
    $.instantiate(identity, $.Unknown)
    // @ts-expect-error - identity needs one type argument
    $.instantiate(identity)
    // @ts-expect-error - identity takes one type argument
    $.instantiate(identity, $.String, $.String)
    // @ts-expect-error - T must extend string
    $.instantiate(identity, $.Number)
    return null
  })
})

test("generic applications substitute earlier arguments into dependent constraints", () => {
  const T = $.TypeParam("T", $.String)
  const U = $.TypeParam("U", T)
  $.build(function*() {
    const Pair = yield* $.type("Pair", { params: [T, U], body: ({ T, U }) => $.Tuple(T, U) })
    const pair = Pair($.String, $.Literal("valid"))
    assert.equal(pair.args.length, 2)
    // @ts-expect-error - U must extend the argument supplied for T
    Pair($.Literal("specific"), $.String)

    const pairFn = yield* $.fn("pair", {
      typeParams: [T, U],
      params: ({ T, U }) => [$.param("left", T), $.param("right", U)],
      body: function*({ right }) {
        return right
      },
    })
    const valid = $.instantiate(pairFn, $.String, $.Literal("valid"))
    assert.equal(nodeOf(valid).typeArgs.length, 2)
    // @ts-expect-error - U must extend the argument supplied for T
    $.instantiate(pairFn, $.Literal("specific"), $.String)
    return null
  })
})

test("a body calling a function declared later still gets a return type", () => {
  const program = $.build(function*() {
    const first = yield* $.fn("first", {
      body: function*() {
        return second()
      },
    })
    const second: FnRef<[], number, []> = yield* $.fn("second", {
      body: function*() {
        return $.lift(1)
      },
    })
    return first
  })

  const signature = declarationType(program.statements[0]!) as $.Function
  assert.equal(signature.kind, "function")
  assert.equal(primitiveName(signature.return as AnyType), "number")
})

test("inferred functions preserve incompatible return branches", () => {
  const program = $.build(function*() {
    yield* $.fn("choose", {
      body: function*() {
        yield* $.if($.lift(true), function*() {
          yield* $.return($.lift("text"))
        })
        return $.lift(1)
      },
    })
    return null
  })

  const declaration = program.statements[0] as BuiltFunction
  assert.equal(((declaration.type as $.Function).return as AnyType).kind, "union")
})
