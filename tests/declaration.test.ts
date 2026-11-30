import assert from "node:assert/strict"
import { test } from "node:test"

import * as $ from "ts-macros"
import { emitTs } from "ts-macros/emit"
import { nodeOf } from "ts-macros/ir"
import type { FunctionImpl } from "../src/declaration.ts"
import { isType } from "../src/node.ts"
import { expectTypeOf } from "./typing.ts"

test("binding declarations and references agree on annotations, widening, and freshness", () => {
  const annotation = $.Union($.Number, $.String)
  const builders = {
    uninitialized: $.let("uninitialized", $.Number),
    mutable: $.let("mutable", 1),
    literal: $.const("literal", 1),
    annotatedLet: $.let("annotatedLet", 1, annotation),
    annotatedConst: $.const("annotatedConst", 1, annotation),
  }
  const cases = [
    { builder: builders.uninitialized, type: $.Number, mutable: true, fresh: false },
    { builder: builders.mutable, type: $.Number, mutable: true, fresh: false },
    { builder: builders.literal, type: $.Literal(1), mutable: false, fresh: true },
    { builder: builders.annotatedLet, type: annotation, mutable: true, fresh: false },
    { builder: builders.annotatedConst, type: annotation, mutable: false, fresh: false },
  ]

  for (const { builder, type, mutable, fresh } of cases) {
    assert.deepEqual(builder.declaration.type, type)
    const iterator = builder[Symbol.iterator]()
    const yielded = iterator.next()
    assert.equal(yielded.done, false)
    assert.deepEqual(yielded.value, builder.declaration)
    const returned = iterator.next()
    assert.ok(returned.done)
    assert.deepEqual(nodeOf(returned.value).type, type)
    assert.equal(nodeOf(returned.value).id, builder.declaration.id)
    assert.equal(nodeOf(returned.value).mutable, mutable)
    assert.equal(nodeOf(returned.value).fresh, fresh)
  }

  const program = $.build(function*() {
    const uninitialized = yield* builders.uninitialized
    const mutable = yield* builders.mutable
    const literal = yield* builders.literal
    const annotatedLet = yield* builders.annotatedLet
    const annotatedConst = yield* builders.annotatedConst
    expectTypeOf<$.Denotes<typeof uninitialized>>().toEqualTypeOf<number>()
    expectTypeOf<$.Denotes<typeof mutable>>().toEqualTypeOf<number>()
    expectTypeOf<$.Denotes<typeof literal>>().toEqualTypeOf<1>()
    expectTypeOf<$.Denotes<typeof annotatedLet>>().toEqualTypeOf<number | string>()
    expectTypeOf<$.Denotes<typeof annotatedConst>>().toEqualTypeOf<number | string>()
    return literal
  })
  assert.equal(
    emitTs(program),
    "let uninitialized: number;\nlet mutable = 1;\nconst literal = 1;\nlet annotatedLet: number | string = 1;\nconst annotatedConst: number | string = 1;",
  )
})

test("type alias bodies are resolved once at construction and keep parameter identities", () => {
  const T = $.TypeParam("T", $.String)
  let runs = 0
  const alias = $.type("Box", {
    params: [T],
    body: (params) => {
      runs++
      assert.equal(params.T, T)
      return $.Object({ value: params.T })
    },
  })
  assert.equal(runs, 1)

  const program = $.build(function*() {
    const Count = yield* $.type("Count", $.Number)
    const Named = yield* $.type("Named", { params: [], body: () => Count })
    const Box = yield* alias
    return { Count, Named, Box }
  })
  const { Count, Named, Box } = program.result
  assert.ok(isType(Count) && isType(Named))
  assert.equal(isType(Box), false)
  const boxed = Box($.Literal("text"))
  assert.ok(isType(boxed))
  assert.equal(boxed.id, alias.declaration.id)
  expectTypeOf<$.TypeDenotes<typeof Named>>().toEqualTypeOf<number>()
  expectTypeOf<$.TypeDenotes<typeof boxed>>().toEqualTypeOf<{ value: "text" }>()
  assert.equal(runs, 1)
  assert.equal(emitTs(program), "type Count = number;\ntype Named = Count;\ntype Box<T extends string> = { value: T };")
})

test("type alias callbacks reject non-type results at construction", () => {
  assert.throws(
    () => {
      // @ts-expect-error an alias callback must return a type node
      $.type("Broken", { params: [], body: () => 1 })
    },
    { message: "type \"Broken\" body must return a type" },
  )
})

test("pending functions retain raw final values until body materialization", () => {
  let runs = 0
  const body = function*() {
    runs++
    return "A"
  }
  const builder = $.fn("raw", { body })
  const implementation: FunctionImpl<[]> = builder.declaration.impl
  assert.equal(implementation, body)
  const declarations = builder[Symbol.iterator]()
  declarations.next()
  declarations.next()
  assert.equal(runs, 0)
  const raw = body()
  assert.equal(runs, 0)
  assert.deepEqual(raw.next(), { value: "A", done: true })
  assert.equal(runs, 1)

  const program = $.build(function*() {
    return yield* $.fn("raw", { body })
  })
  assert.equal(runs, 2)
  expectTypeOf<$.Denotes<typeof program.result>>().toEqualTypeOf<() => string>()
  const declaration = program.statements[0]
  assert.ok(declaration?.kind === "function-declaration")
  const returned = declaration.body.statements.at(-1)
  assert.ok(returned?.kind === "return")
  assert.equal(returned.value.kind, "literal")
  assert.deepEqual(declaration.type?.return, $.String)
  assert.equal(emitTs(program), "function raw() {\n  return \"A\";\n}")
})

test("expression bodies preserve function laziness, arrow eagerness, and empty returns", () => {
  let calls = 0
  const body = () => {
    calls++
    return $.lift(1)
  }
  const fn = $.fn("one", { returns: $.Number, body })
  const arrow = $.arrow({ returns: $.Number, body })
  assert.equal(calls, 1)
  const program = $.build(function*() {
    const one = yield* fn
    yield* $.const("arrow", arrow)
    const empty = yield* $.fn("empty", { body: () => {} })
    const value = yield* $.fn("value", { body: () => $.undefined })
    expectTypeOf<$.Denotes<typeof empty>>().toEqualTypeOf<() => void>()
    expectTypeOf<$.Denotes<typeof value>>().toEqualTypeOf<() => undefined>()
    expectTypeOf(nodeOf(one).type.return).toEqualTypeOf<typeof $.Number>()
    expectTypeOf(nodeOf(arrow).type.return).toEqualTypeOf<typeof $.Number>()
    return one
  })
  assert.equal(calls, 2)
  assert.match(emitTs(program), /function empty\(\) \{\}/)
})
