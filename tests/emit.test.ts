import assert from "node:assert/strict"
import { test } from "node:test"

import * as $ from "ts-macros"
import { emitJs, emitTs } from "ts-macros/emit"
import { createTarget, emitTextProgram } from "../targets/ecmascript.ts"

const evaluated = (value: $.Expr<any>): unknown => {
  const program = $.build(function*() {
    yield* $.const("result", value)
    return null
  })
  const javascript = emitJs(program)
  return new Function(`${javascript}\nreturn result`)()
}

test("a program without type annotations emits identical TypeScript and JavaScript", () => {
  const program = $.build(function*() {
    yield* $.const("result", $.add($.lift(1), $.lift(2)))
    return null
  })
  assert.equal(emitJs(program), emitTs(program))
})

test("a numeric literal can be the receiver of a member access", () => {
  assert.equal(evaluated($.call($.prop($.lift(1), "toFixed"))), "1")
  assert.equal(evaluated($.call($.prop($.lift(-1), "toFixed"))), "-1")
  assert.equal(evaluated($.sub($.lift(2), $.lift(-1))), 3)
})

test("numeric expressions preserve signed zero and reject non-finite values", () => {
  assert.equal(Object.is(evaluated($.lift(-0)), -0), true)
  assert.throws(() => $.lift(NaN), /expression number must be finite, got NaN/)
  assert.throws(() => $.lift(Infinity), /expression number must be finite, got Infinity/)
  assert.throws(() => $.lift(-Infinity), /expression number must be finite, got -Infinity/)
  assert.throws(() => $.lift([Infinity]), /expression number must be finite, got Infinity/)
})

test("operators group the way the tree does, not the way the text reads", () => {
  const two = $.lift(2)
  assert.equal(evaluated($.mul($.add(two, two), two)), 8)
  assert.equal(evaluated($.sub(two, $.sub(two, two))), 2)
  assert.equal(evaluated($.not($.eq(two, two))), false)
  assert.equal(evaluated($.add($.cond($.lift(true), two, two), two)), 4)
})

test("unary expressions parenthesize leading-negative numeric forms", () => {
  assert.equal(evaluated($.not($.lift(-1))), false)
  assert.equal(evaluated($.not($.lift(-0))), true)
  assert.equal(evaluated($.typeof($.lift(-1))), "number")
  assert.equal(evaluated($.typeof($.lift(-0))), "number")
})

test("a template part is the string it produces, whatever it contains", () => {
  const part = "a`b${c}\\d"
  assert.equal(evaluated($.template([part, "!"], $.lift(1))), `${part}1!`)
})

test("tagged templates preserve cooked parts and staged substitutions", () => {
  const name = $.lift("Ada")
  assert.equal(evaluated($.template`\`\${${name}}\n${7}`), "`${Ada}\n7")
  const format = $.arrow({ body: () => $.template`first\r\n${name}\rlast\nline` })
  assert.equal(evaluated($.call(format)), "first\r\nAda\rlast\nline")
})

test("undefined refers to the stage-2 value even inside a scope that binds the name", () => {
  const program = $.build(function*() {
    yield* $.const("undefined", 42)
    yield* $.const("result", { nil: null, missing: $.undefined })
  })
  assert.deepEqual(new Function(`${emitJs(program)}\nreturn result`)(), { nil: null, missing: undefined })
  assert.equal($.undefined.type, $.Undefined)
})

test("numeric negation handles nested minus and signed zero", () => {
  assert.equal(evaluated($.neg($.neg(2))), 2)
  assert.ok(Object.is(evaluated($.neg(0)), -0))
  const count = $.external("count", $.BigInt)
  const negative = $.neg(count)
  assert.equal(negative.type, $.BigInt)
  const program = $.build(function*() {
    yield* $.const("result", negative)
  })
  assert.equal(new Function("count", `${emitJs(program)}\nreturn result`)(3n), -3n)
})

test("arrays, objects, indexing, and logical expressions preserve their values", () => {
  assert.deepEqual(evaluated($.object({ value: $.array($.lift(1), $.lift(2)) })), { value: [1, 2] })
  assert.equal(evaluated($.index($.array($.lift("first"), $.lift("second")), $.lift(1))), "second")
  assert.equal(evaluated($.and($.lift(true), $.lift(false))), false)
  assert.equal(evaluated($.or($.lift(false), $.lift(true))), true)
})

test("a template checks its arity at construction", () => {
  assert.throws(() => $.template(["a", "b", "c"], $.lift(1)), /needs 2 parts, got 3/)
})

test("imports and globals cannot share an emitted name", () => {
  const imported = $.external<{ readonly value: string }>("shared", { from: "external-package" })
  const global = $.external<{ readonly value: string }>("shared")
  const program = $.build(function*() {
    yield* $.if($.lift(true), function*() {
      yield* $.do($.prop(imported, "value"))
    })
    yield* $.do($.call($.arrow({
      body: function*() {
        return $.prop(global, "value")
      },
    })))
    return null
  })

  for (const emit of [emitTs, emitJs]) {
    assert.throws(() => emit(program), /external name "shared" refers to both an import and a global/)
  }
})

test("repeated imports and globals with unambiguous names are allowed", () => {
  const imported = $.external<{ readonly first: number; readonly second: number }>("shared", { from: "external-package" })
  const repeatedImport = $.external<{ readonly first: number; readonly second: number }>("shared", { from: "external-package" })
  const global = $.external<{ readonly value: number }>("hostValue")
  const repeatedGlobal = $.external<{ readonly value: number }>("hostValue")
  const program = $.build(function*() {
    yield* $.do($.prop(imported, "first"))
    yield* $.do($.prop(repeatedImport, "second"))
    yield* $.do($.prop(global, "value"))
    yield* $.do($.prop(repeatedGlobal, "value"))
    return null
  })

  assert.equal(
    emitTs(program),
    `import * as shared from "external-package";\nshared.first;\nshared.second;\nhostValue.value;\nhostValue.value;`,
  )
})

test("a reserved word is a fine property name and an invalid binding name", () => {
  const property = $.build(function*() {
    yield* $.do($.prop($.external<{ default: number }>("mod"), "default"))
    return null
  })
  const binding = $.build(function*() {
    yield* $.const("class", $.lift(1))
    return null
  })
  for (const emit of [emitTs, emitJs]) {
    assert.equal(emit(property), "mod.default;")
    assert.throws(() => emit(binding), /cannot emit invalid identifier "class"/)
  }
})

test("a negative literal type is spelled with its sign", () => {
  const program = $.build(function*() {
    yield* $.type("Below", $.Union($.Literal(-1), $.Literal(0)))
    return null
  })
  assert.equal(emitTs(program), "type Below = -1 | 0;")
})

test("both targets emit __proto__ as an own data property", () => {
  const value = evaluated($.object({ ["__proto__"]: 42, normal: "yes" }))
  assert.equal(Object.hasOwn(value as object, "__proto__"), true)
  assert.equal(Object.getOwnPropertyDescriptor(value, "__proto__")?.value, 42)
  assert.equal(Object.getPrototypeOf(value), Object.prototype)
})

test("reusing a target keeps binding names local to each emitted program", () => {
  const imported = $.external<{ value: number }>("value", { from: "external-package" })
  const collision = $.build(function*() {
    const local = yield* $.const("value", 1)
    yield* $.do($.add(local, $.prop(imported, "value")))
    return null
  })
  const independent = $.build(function*() {
    yield* $.const("value", 2)
    return null
  })

  for (const emitTypes of [false, true]) {
    const target = createTarget(emitTypes)
    const expected = `import * as value from "external-package";\nconst value_2 = 1;\nvalue_2 + value.value;`
    assert.equal(emitTextProgram(collision, target), expected)
    assert.equal(emitTextProgram(independent, target), "const value = 2;")
    assert.equal(emitTextProgram(collision, target), expected)
  }
})

test("target recursion retains malformed-node and missing-handler diagnostics", () => {
  const program = $.build(function*() {
    yield* $.do(1)
    return null
  })
  const target = createTarget(true)
  const cases = [
    { domain: "expr", node: null, message: "expected an IR node, got null" },
    { domain: "expr", node: undefined, message: "expected an IR node, got undefined" },
    { domain: "expr", node: {}, message: "expected an IR node, got object" },
    { domain: "expr", node: { kind: 1 }, message: "expected an IR node, got object" },
    { domain: "expr", node: { kind: "missing" }, message: "no expression handler for \"missing\"" },
    { domain: "statement", node: { kind: "missing" }, message: "no statement handler for \"missing\"" },
    { domain: "type", node: { kind: "missing" }, message: "no type handler for \"missing\"" },
  ] as const

  for (const { domain, node, message } of cases) {
    assert.throws(
      () =>
        emitTextProgram(program, {
          ...target,
          statement: {
            ...target.statement,
            "expr-statement": (_, emit) => {
              emit[domain](node as never)
              return ""
            },
          },
        }),
      { message },
    )
  }
})
