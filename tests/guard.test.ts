import assert from "node:assert/strict"
import { test } from "node:test"

import * as $ from "ts-macros"
import { emitJs, emitTs } from "ts-macros/emit"
import { type BindingId, nodeOf } from "ts-macros/ir"
import { paramBindings } from "../src/expr.ts"
import type { Typeof } from "../src/guard.ts"
import type { GuardBuilder, IfBuilder } from "../src/statement.ts"
import { sameType } from "../src/types/algebra.ts"
import { assertType, expectTypeOf } from "./typing.ts"
import type { Equal } from "./typing.ts"

test("guarded if introduces a fresh annotated const without retyping the subject", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("input", $.Unknown)],
      body: function*({ input }) {
        yield* $.if($.isTypeof(input, "string"), function*(narrowed) {
          assertType<Equal<$.Denotes<typeof narrowed>, string>>()
          expectTypeOf<$.Denotes<typeof input>>().toEqualTypeOf<unknown>()
          assert.notEqual(nodeOf(input).id, nodeOf(narrowed).id)
          assert.equal(nodeOf(narrowed).mutable, false)
          yield* $.return(narrowed)
        })
        return "fallback"
      },
    })
  })
  assert.equal(
    emitTs(program),
    `function read(input: unknown) {
  if (typeof input === "string") {
    const input_2: string = input;
    return input_2;
  }
  return "fallback";
}`,
  )
  assert.equal(
    emitJs(program),
    `function read(input) {
  if (typeof input === "string") {
    const input_2 = input;
    return input_2;
  }
  return "fallback";
}`,
  )
})

test("guard descriptors retain concrete union members and support nested guards", () => {
  $.build(function*() {
    const input = yield* $.let("input", $.Union($.Literal("yes"), $.Number, $.Null, $.Undefined))
    assert.ok(sameType($.isTypeof(input, "string").type, $.Literal("yes")))
    assert.ok(sameType($.isTypeof(input, "boolean").type, $.Never))
    assert.ok(sameType($.notNullish(input).type, $.Union($.Literal("yes"), $.Number)))
    const arrays = yield* $.let("arrays", $.Union($.Array($.Number), $.String))
    assert.ok(sameType($.isArray(arrays).type, $.Array($.Number)))
    yield* $.if($.isTypeof(input, "string"), function*(text) {
      yield* $.if($.notNullish(text), function*(nested) {
        assertType<Equal<$.Denotes<typeof nested>, "yes">>()
        yield* $.do(nested)
      })
    })
    return null
  })
})

test("a guarded property is read once, and else branches stay unnarrowed", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("row", $.Object({ value: $.Unknown }))],
      body: function*({ row }) {
        yield* $.if($.isTypeof(row.value, "string"), function*(value) {
          yield* $.return(value)
        }, "text").elseIf(false, function*() {
          yield* $.return(false)
        }).else(function*() {
          expectTypeOf<$.Denotes<typeof row>>().toEqualTypeOf<{ value: unknown }>()
          yield* $.return(0)
        })
        return "unreachable"
      },
    })
  })
  assert.equal(
    emitTs(program),
    `function read(row: { value: unknown }) {
  const subject = row.value;
  if (typeof subject === "string") {
    const text: string = subject;
    return text;
  } else if (false) {
    return false;
  } else {
    return 0;
  }
  return "unreachable";
}`,
  )
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (row: { value: unknown }) => unknown
  for (const value of ["hello", 42]) {
    let reads = 0
    const result = read({
      get value() {
        reads++
        return value
      },
    })
    assert.equal(result, typeof value === "string" ? value : 0)
    assert.equal(reads, 1)
  }
})

test("a guarded else-if evaluates its subject only when reached and passes the complement to else", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("skip", $.Boolean), $.param("next", $.Function([], $.Union($.String, $.Number, $.Null)))],
      body: function*({ skip, next }) {
        yield* $.if(skip, function*() {
          yield* $.return(false)
        }).elseIf($.isTypeof(next(), "string"), function*(text) {
          assertType<Equal<$.Denotes<typeof text>, string>>()
          yield* $.return(text)
        }, "text").else(function*(rest) {
          assertType<Equal<$.Denotes<typeof rest>, number | null>>()
          yield* $.return(rest)
        })
        return false
      },
    })
  })
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (
    skip: boolean,
    next: () => string | number | null,
  ) => string | number | null | false
  assert.equal(
    read(true, () => {
      throw new Error("skipped guard ran")
    }),
    false,
  )
  for (const value of ["ok", 42, null]) {
    let calls = 0
    assert.equal(
      read(false, () => {
        calls++
        return value
      }),
      value,
    )
    assert.equal(calls, 1)
  }
})

test("notNullish saves calls once before testing and aliasing", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("next", $.Function([], $.Unknown))],
      body: function*({ next }) {
        yield* $.if($.notNullish(next()), function*(value) {
          assertType<Equal<$.Denotes<typeof value>, {}>>()
          yield* $.return(value)
        }, "value")
        return "nullish"
      },
    })
  })
  assert.match(
    emitTs(program),
    /const subject = next\(\);\n  if \(subject !== null && subject !== void 0\) \{\n    const value: \{\} = subject;/,
  )
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (next: () => unknown) => unknown
  for (const value of [null, undefined, 0, false, "", {}, []]) {
    let calls = 0
    assert.equal(
      read(() => {
        calls++
        return value
      }),
      value === null || value === undefined ? "nullish" : value,
    )
    assert.equal(calls, 1)
  }
})

test("isArray emits an external Array.isArray test and a mutable unknown[] alias", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("input", $.Unknown)],
      body: function*({ input }) {
        yield* $.if($.isArray(input), function*(items) {
          assertType<Equal<$.Denotes<typeof items>, unknown[]>>()
          yield* $.return(items)
        }, "items")
        return false
      },
    })
  })
  assert.match(emitTs(program), /if \(Array.isArray\(input\)\) \{\n    const items: unknown\[\] = input;/)
  assert.match(emitJs(program), /if \(Array.isArray\(input\)\) \{\n    const items = input;/)
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (input: unknown) => unknown
  const array = [1, 2]
  assert.equal(read(array), array)
  assert.equal(read({}), false)
})

test("isArray retains readonly alternatives and initializes mixed aliases without a cast", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("input", $.Union($.ReadonlyArray($.Number), $.Array($.String), $.Null))],
      body: function*({ input }) {
        yield* $.if($.isArray(input).and($.notNullish), function*(items) {
          assertType<Equal<$.Denotes<typeof items>, readonly number[] | string[]>>()
          assert.ok(sameType(nodeOf(items).type!, $.Union($.ReadonlyArray($.Number), $.Array($.String))))
          yield* $.return(items)
        }, "items")
        return false
      },
    })
  })
  assert.match(
    emitTs(program),
    /const items: readonly number\[\] \| string\[\] = \(\(value: readonly number\[\] \| string\[\]\): readonly number\[\] \| string\[\] =>/,
  )
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (input: readonly number[] | string[] | null) => unknown
  const items = [1, 2]
  assert.equal(read(items), items)
  assert.equal(read(null), false)
})

test("typeof function emits Function for unknown and retains callable union members", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("input", $.Unknown)],
      body: function*({ input }) {
        yield* $.if($.isTypeof(input, "function"), function*(callable) {
          assertType<Equal<$.Denotes<typeof callable>, Typeof<unknown, "function">>>()
          assert.ok(sameType(nodeOf(callable).type!, $.External("Function")))
          yield* $.return(callable)
        }, "callable")
        return false
      },
    })
  })
  assert.match(emitTs(program), /if \(typeof input === "function"\) \{\n    const callable: Function = input;/)
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (input: unknown) => unknown
  const callable = () => 42
  assert.equal(read(callable), callable)
  assert.equal(read({}), false)
  $.build(function*() {
    const fn = $.Function([$.String], $.Number)
    const input = yield* $.let("input", $.Union(fn, $.Object({ x: $.Number }), $.Null))
    assert.ok(sameType($.isTypeof(input, "function").type, fn))
    assert.ok(sameType($.isTypeof(input, "object").type, $.Union($.Object({ x: $.Number }), $.Null)))
    return null
  })
})

test("instanceOf emits the constructor test and saves a property subject once", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("row", $.Object({ value: $.Unknown }))],
      body: function*({ row }) {
        yield* $.if($.instanceOf(row.value, $.external<typeof Date>("Date"), $.External<Date>("Date")), function*(date) {
          assertType<Equal<$.Denotes<typeof date>, Date>>()
          yield* $.return(date)
        }, "date")
        return false
      },
    })
  })
  assert.match(emitTs(program), /const subject = row.value;\n  if \(subject instanceof Date\) \{\n    const date: Date = subject;/)
  assert.match(emitJs(program), /if \(subject instanceof Date\) \{\n    const date = subject;/)
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (row: { value: unknown }) => unknown
  for (const value of [new Date(), {}, null, 42]) {
    let reads = 0
    assert.equal(
      read({
        get value() {
          reads++
          return value
        },
      }),
      value instanceof Date ? value : false,
    )
    assert.equal(reads, 1)
  }
})

test("predicate calls an external and guard clauses expose the witnessed type", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("row", $.Object({ value: $.Unknown }))],
      body: function*({ row }) {
        return yield* $.guard(
          $.predicate($.external<(value: unknown) => value is string>("isText"), row.value, $.String),
          function*() {
            yield* $.return(false)
          },
          "text",
        )
      },
    })
  })
  assert.match(
    emitTs(program),
    /const subject = row.value;\n  if \(!isText\(subject\)\) \{\n    return false;\n  \}\n  const text: string = subject;/,
  )
  const read = new Function("isText", `${emitJs(program)}\nreturn read`)((value: unknown) => typeof value === "string") as (
    row: { value: unknown },
  ) => unknown
  for (const value of ["yes", 42]) {
    let reads = 0
    assert.equal(
      read({
        get value() {
          reads++
          return value
        },
      }),
      typeof value === "string" ? value : false,
    )
    assert.equal(reads, 1)
  }
})

test("phase 3 guard misuse and unsupported constructor overlaps are rejected", () => {
  const unused = function*() {
    const input = yield* $.let("input", $.Unknown)
    const ctor = $.external<typeof Date>("Date")
    const date = $.External<Date>("Date")
    const isDate = $.external<(value: unknown) => value is Date>("isDate")
    // @ts-expect-error instanceOf needs a constructor, not a function
    $.instanceOf(input, $.external<() => Date>("factory"), date)
    // @ts-expect-error the witness must equal the constructor's instance type
    $.instanceOf(input, ctor, $.String)
    // @ts-expect-error ordinary boolean functions are not predicates
    $.predicate($.external<(value: unknown) => boolean>("test"), input, date)
    // @ts-expect-error the witness must equal the predicate's asserted type
    $.predicate(isDate, input, $.String)
    // @ts-expect-error the predicate's parameter must accept the subject
    $.predicate($.external<(value: string | number) => value is string>("isText"), input, $.String)
    const union = yield* $.let("union", $.Union(date, $.String))
    // @ts-expect-error constructor narrowing is not modeled for arbitrary unions
    $.instanceOf(union, ctor, date)
    const overlaps = yield* $.let("overlaps", $.Union($.Object({ y: $.String }), $.Object({ z: $.Number })))
    // @ts-expect-error predicate union overlap without an assignable member is deferred
    $.predicate(isDate, overlaps, date)
    // @ts-expect-error a custom prototype changes native instanceof narrowing
    $.instanceOf(input, $.external<(abstract new() => Date) & { prototype: { x: number } }>("Odd"), date)
    // @ts-expect-error custom hasInstance predicates change the narrowing target
    $.instanceOf(input, $.external<(abstract new() => Date) & { [Symbol.hasInstance]: (value: unknown) => value is string }>("Odd"), date)
    // @ts-expect-error overload resolution could pick a different asserted type
    $.predicate($.external<{ (value: unknown): value is string; (value: unknown): value is number }>("overloaded"), input, $.Number)
    const readonlyItems = yield* $.let("readonlyItems", $.ReadonlyArray($.Number))
    // @ts-expect-error index writes through readonly arrays are rejected
    $.assign($.index(readonlyItems, 0), 1)
    const mixedItems = yield* $.let("mixedItems", $.Union($.ReadonlyArray($.Number), $.Array($.Number)))
    // @ts-expect-error every possible receiver must allow an index write
    $.assign($.index(mixedItems, 0), 1)
  }
  void unused
})

test("a narrowed alias cannot resolve outside its branch or in an else branch", () => {
  for (const inElse of [false, true]) {
    assert.throws(() =>
      $.build(function*() {
        let escaped: $.Ref<string> | undefined
        const input = yield* $.let("input", $.Unknown)
        const builder = $.if($.isTypeof(input, "string"), function*(value) {
          escaped = value
        })
        if (inElse) {
          yield* builder.else(function*() {
            yield* $.do(escaped!)
          })
        } else {
          yield* builder
          yield* $.do(escaped!)
        }
        return null
      }), /does not resolve to an in-scope binding/)
  }
})

test("guard builders remain lazy and repeated yields use independent bindings", () => {
  let runs = 0
  const ids: BindingId[] = []
  const program = $.build(function*() {
    const input = yield* $.let("input", $.Unknown)
    const builder = $.if($.isTypeof(input, "string"), function*(value) {
      runs++
      ids.push(nodeOf(value).id)
    })
    assert.equal(runs, 0)
    yield* builder
    yield* builder
    return null
  })
  assert.equal(program.statements.length, 3)
  assert.equal(runs, 2)
  assert.notEqual(ids[0], ids[1])
})

test("guarded if preserves early returns, loop statements, and closed builders", () => {
  $.build(function*() {
    const fn = yield* $.fn("read", {
      params: [$.param("input", $.Unknown)],
      body: function*({ input }) {
        yield* $.if($.isTypeof(input, "number"), function*(value) {
          yield* $.return(value)
        }).else(function*() {
          yield* $.return(false)
        })
        return "done"
      },
    })
    assertType<Equal<ReturnType<$.Denotes<typeof fn>>, number | false | "done">>()
    const input = yield* $.let("input", $.Unknown)
    yield* $.while(true, function*() {
      yield* $.if($.notNullish(input), function*() {
        yield* $.break()
        yield* $.continue()
      })
    })
    return null
  })
  const unused = function*() {
    const input = yield* $.let("input", $.Unknown)
    const loopOnly = $.if($.notNullish(input), function*() {
      yield* $.break()
    })
    // @ts-expect-error loop-only statements cannot escape to a program body
    $.build(function*() {
      yield* loopOnly
    })
    // @ts-expect-error the invariant yielded statement set cannot erase break
    const erased: IfBuilder<$.NonLoopStatement> = loopOnly
    void erased
    const closed = $.if($.notNullish(input), function*() {}).else(function*() {})
    // @ts-expect-error else closes a guarded builder too
    closed.elseIf(true, function*() {})
  }
  void unused
})

test("guard misuse is rejected rather than assigning an inaccurate denotation", () => {
  const unused = function*() {
    const input = yield* $.let("input", $.Unknown)
    // @ts-expect-error invalid typeof tag
    $.isTypeof(input, "date")
    $.isTypeof(input, "function")
    const tag: "string" | "number" = Math.random() < 0.5 ? "string" : "number"
    // @ts-expect-error a stage-1 union tag would make the emitted annotation branch-dependent
    $.isTypeof(input, tag)
    yield* $.if($.isTypeof(input, "string"), function*(value) {
      // @ts-expect-error the alias is const
      $.assign(value, "other")
    })
    // @ts-expect-error structural object members could also be arrays
    $.isArray($.external("items", $.Union($.Array($.Number), $.Object({ x: $.Number }))))
    // @ts-expect-error {} includes primitives, so Extract would not model typeof narrowing
    $.isTypeof($.external("empty", $.Object({})), "string")
    // @ts-expect-error any is not a concrete subject denotation
    $.isTypeof($.external("unchecked", $.Any), "number")
    const T = $.TypeParam("T")
    const { symbolic } = paramBindings([$.param("symbolic", T)])
    // @ts-expect-error symbolic narrowing is not supported by this phase
    $.notNullish(symbolic)
    const raw = $.external<unknown>("input")
    // @ts-expect-error an opaque external has no subject type metadata
    $.isTypeof(raw, "string")
    const saved = yield* $.const("saved", raw)
    // @ts-expect-error saving an opaque value does not provide its type metadata
    $.notNullish(saved)
    const fresh = yield* $.const("fresh", $.cond(true, "draft", raw))
    // @ts-expect-error a fresh alternative cannot supply the other alternative's missing descriptor
    $.notNullish(fresh)
    // @ts-expect-error a call through an opaque signature has no witnessed return type
    $.notNullish($.external<() => unknown>("next")())
    // @ts-expect-error numeric negation of an opaque external has no runtime type descriptor
    $.isTypeof($.neg($.external<number>("n")), "number")
  }
  void unused
  const source = $.external("source", $.Object({ next: $.Function([], $.Unknown) }), { from: "inputs" })
  assert.equal(nodeOf(source).source, "inputs")
  assert.equal($.isTypeof(source.next(), "string").type, $.String)
  assert.equal($.isTypeof($.neg($.add(1, 2)), "number").type, $.Number)
})

test("guards inspect concrete descriptors and use named types as instance witnesses", () => {
  const date = $.External<Date>("Date")
  const today = $.external("today", date)
  const maybe = $.external("maybe", $.Union(date, $.Null))
  const namedRows = $.external("rows", $.External<number[]>("Rows"))
  const tagged = $.external("row", $.Union($.External<{ kind: "a" }>("A"), $.Object({ kind: $.Literal("b") })))
  const invalid = () => {
    // @ts-expect-error a named date supplies no structure for typeof to inspect
    $.isTypeof(today, "object")
    // @ts-expect-error one member of this union has no inspectable descriptor
    $.isTypeof(maybe, "object")
    // @ts-expect-error the named type has no array descriptor
    $.isArray(namedRows)
    // @ts-expect-error a named type does not describe its object fields
    $.in("getTime", today)
    // @ts-expect-error each discriminated member must describe its fields
    $.isEq(tagged, "kind", "a")
  }
  void invalid
  assert.equal($.instanceOf(maybe, $.external<typeof Date>("Date"), date).type, date)
  assert.doesNotThrow(() => $.notNullish(today))
  assert.doesNotThrow(() => $.predicate($.external<(value: unknown) => value is Date>("isDate"), today, date))
  const callable = $.external("callable", $.External("Function"))
  assert.ok(sameType($.isTypeof(callable, "function").type, $.External("Function")))
  const inspect = (type: $.Type<unknown>) => $.isTypeof($.external("raw", type), "number").type
  assert.equal(inspect($.Number), $.Number)
})

test("saved fields and calls keep the evidence each guard inspects", () => {
  $.build(function*() {
    const DateType = yield* $.type("DateType", $.External<Date>("Date"))
    const row = yield* $.const(
      "row",
      $.external(
        "source",
        $.Object({
          value: $.Unknown,
          date: DateType,
          next: $.Function([], $.Object({ date: DateType, value: $.Unknown })),
        }),
      ),
    )
    const read = yield* $.fn("read", { returns: DateType, body: () => row.date })
    const genericRead = yield* $.fn("genericRead", {
      typeParams: [$.TypeParam("T")],
      returns: () => DateType,
      body: () => row.date,
    })
    const saved = yield* $.const("saved", read())
    const next = row.next()
    assert.equal($.isTypeof(row.value, "string").type, $.String)
    assert.equal($.isTypeof(next.value, "number").type, $.Number)
    assert.equal(nodeOf($.checkedProp(next, "date", DateType)).type, DateType)
    assert.doesNotThrow(() => $.notNullish(saved))
    const rejected = () => {
      // @ts-expect-error a call returning a named type supplies no structure for typeof
      $.isTypeof(saved, "object")
      // @ts-expect-error substituting type arguments preserves a named return
      $.isTypeof($.instantiate(genericRead, $.Number)(), "object")
      // @ts-expect-error the nested field keeps its named descriptor after the call
      $.in("getTime", next.date)
      // @ts-expect-error adding null to a named descriptor still leaves a named member
      $.isTypeof($.external("maybe", $.Union(nodeOf(saved).type, $.Null)), "object")
    }
    void rejected
  })
})

test("and reapplies refinements, short circuits, and saves a shared subject once", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("next", $.Function([], $.Unknown))],
      body: function*({ next }) {
        const subject = next()
        const combined = $.isTypeof(subject, "object").and($.notNullish)
        assert.ok(sameType(combined.type, $.NonPrimitive))
        yield* $.if(combined, function*(value) {
          assertType<Equal<$.Denotes<typeof value>, object>>()
          yield* $.return(value)
        }, "value")
        return false
      },
    })
  })
  assert.match(
    emitTs(program),
    /const subject = next\(\);\n  if \(typeof subject === "object" && \(subject !== null && subject !== void 0\)\) \{\n    const value: object = subject;/,
  )
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (next: () => unknown) => unknown
  for (const value of [null, undefined, 42, "text", {}, []]) {
    let calls = 0
    assert.equal(
      read(() => {
        calls++
        return value
      }),
      typeof value === "object" && value !== null ? value : false,
    )
    assert.equal(calls, 1)
  }
  const invalid = function*() {
    const first = yield* $.let("first", $.Unknown)
    const second = yield* $.let("second", $.Unknown)
    // @ts-expect-error the second test must refine the subject supplied by and
    $.isTypeof(first, "object").and(() => $.notNullish(second))
    // @ts-expect-error a bound guard cannot stand in for a refinement callback
    $.isTypeof(first, "object").and($.notNullish(second))
  }
  void invalid
})

test("hasOwn tests ownership and in narrows property presence", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("input", $.NonPrimitive)],
      body: function*({ input }) {
        const owned = $.hasOwn(input, "value")
        assertType<Equal<$.Denotes<typeof owned>, boolean>>()
        yield* $.if(owned, function*() {
          yield* $.do(input)
        })
        yield* $.if($.in("value", input), function*(present) {
          assertType<Equal<$.Denotes<typeof present>, object & Record<"value", unknown>>>()
          yield* $.return(present.value)
        }, "present")
        return false
      },
    })
  })
  assert.match(emitTs(program), /if \(Object.hasOwn\(input, "value"\)\) \{\n    input;/)
  assert.match(emitTs(program), /if \("value" in input\) \{\n    const present: object & Record<"value", unknown> = input;/)
  // oxlint-disable-next-line anti-slop/no-object-parameters -- Mirrors the emitted function's object parameter.
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (input: object) => unknown
  assert.equal(read({ value: 42 }), 42)
  assert.equal(read(Object.create({ value: "inherited" }) as object), "inherited")
  assert.equal(read({}), false)
})

test("hasOwn accepts broad and union keys without changing its denotation", () => {
  const program = $.build(function*() {
    return yield* $.fn("owns", {
      params: [$.param("input", $.NonPrimitive)],
      body: function*({ input }) {
        for (const key of ["value", "missing"]) {
          const owned = $.hasOwn(input, key)
          assertType<Equal<$.Denotes<typeof owned>, boolean>>()
          yield* $.if(owned, function*() {
            yield* $.return(true)
          })
        }
        const unionKey: "value" | "missing" = Math.random() < 0.5 ? "value" : "missing"
        const ownsKey = $.hasOwn(input, unionKey)
        assertType<Equal<$.Denotes<typeof ownsKey>, boolean>>()
        return false
      },
    })
  })
  assert.match(emitTs(program), /Object\.hasOwn\(input, "value"\)/)
  assert.match(emitTs(program), /Object\.hasOwn\(input, "missing"\)/)
  // oxlint-disable-next-line anti-slop/no-object-parameters -- Mirrors the emitted function's object parameter.
  const owns = new Function(`${emitJs(program)}\nreturn owns`)() as (input: object) => boolean
  assert.equal(owns({ value: undefined }), true)
  assert.equal(owns({ missing: 1 }), true)
  assert.equal(owns({}), false)
  assert.equal(owns(Object.create({ value: 1 }) as object), false)
})

test("eq selects discriminated union members and emits a property equality", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param(
        "input",
        $.Union(
          $.Object({ kind: $.Literal("text"), value: $.String }),
          $.Object({ kind: $.Literal("number"), value: $.Number }),
          $.Object({ kind: $.Literal("empty") }),
        ),
      )],
      body: function*({ input }) {
        yield* $.if($.isEq(input, "kind", "text"), function*(text) {
          assertType<Equal<$.Denotes<typeof text>, { kind: "text"; value: string }>>()
          yield* $.return(text.value)
        }, "text")
        return false
      },
    })
  })
  assert.match(emitTs(program), /if \(input.kind === "text"\) \{\n    const text: \{ kind: "text"; value: string \} = input;/)
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (
    input: { kind: "text"; value: string } | { kind: "number"; value: number } | { kind: "empty" },
  ) => unknown
  assert.equal(read({ kind: "text", value: "yes" }), "yes")
  assert.equal(read({ kind: "number", value: 42 }), false)
  assert.equal(read({ kind: "empty" }), false)
})

test("discriminant refinements and complements require present, required literal fields", () => {
  const { input } = paramBindings([$.param(
    "input",
    $.Union($.Object({ kind: $.Literal("text") }), $.Object({ kind: $.Literal("number") })),
  )])
  const guard = $.isEq(input, "kind", "text")
  for (const transform of [guard.refine, guard.reject]) {
    assert.throws(() => transform($.Object({})), /a discriminant guard needs the discriminant on every member/)
    for (const type of [$.Object({ kind: $.Optional($.Literal("text")) }), $.Object({ kind: $.String })]) {
      assert.throws(() => transform(type), /a discriminant guard needs required single-literal fields/)
    }
  }
})

test("guard clauses expose a const after an exiting failure body and hoist once", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("row", $.Object({ value: $.Unknown }))],
      body: function*({ row }) {
        const text = yield* $.guard($.isTypeof(row.value, "string"), function*() {
          yield* $.return(false)
        }, "text")
        assertType<Equal<$.Denotes<typeof text>, string>>()
        yield* $.do(text)
        return text
      },
    })
  })
  assert.equal(
    emitTs(program),
    `function read(row: { value: unknown }) {
  const subject = row.value;
  if (!(typeof subject === "string")) {
    return false;
  }
  const text: string = subject;
  text;
  return text;
}`,
  )
  assert.equal(
    emitJs(program),
    `function read(row) {
  const subject = row.value;
  if (!(typeof subject === "string")) {
    return false;
  }
  const text = subject;
  text;
  return text;
}`,
  )
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (row: { value: unknown }) => unknown
  for (const value of ["hello", 42]) {
    let reads = 0
    assert.equal(
      read({
        get value() {
          reads++
          return value
        },
      }),
      typeof value === "string" ? value : false,
    )
    assert.equal(reads, 1)
  }
  for (
    const failure of [function*() {}, function*() {
      yield* $.do(false)
    }]
  ) {
    assert.throws(() =>
      $.build(function*() {
        const input = yield* $.let("input", $.Unknown)
        yield* $.guard($.notNullish(input), failure)
        return null
      }), /failure body must end with return, throw, break, or continue/)
  }
})

test("guard clause yields preserve returns, loop restrictions, and laziness", () => {
  let runs = 0
  const ids: BindingId[] = []
  $.build(function*() {
    const fn = yield* $.fn("read", {
      params: [$.param("input", $.Unknown)],
      body: function*({ input }) {
        const builder = $.guard($.isTypeof(input, "string"), function*() {
          runs++
          yield* $.return(false)
        })
        assert.equal(runs, 0)
        const first = yield* builder
        const second = yield* builder
        ids.push(nodeOf(first).id, nodeOf(second).id)
        return first
      },
    })
    assertType<Equal<ReturnType<$.Denotes<typeof fn>>, string | false>>()
    const input = yield* $.let("input", $.Unknown)
    yield* $.while(true, function*() {
      const value = yield* $.guard($.notNullish(input), function*() {
        yield* $.continue()
      })
      yield* $.do(value)
      yield* $.guard($.notNullish(input), function*() {
        yield* $.break()
      })
    })
    return null
  })
  assert.equal(runs, 2)
  assert.notEqual(ids[0], ids[1])
  const unused = function*() {
    const input = yield* $.let("input", $.Unknown)
    for (const exit of [$.break, $.continue]) {
      const builder = $.guard($.notNullish(input), function*() {
        yield* exit()
      })
      // @ts-expect-error loop-only guard failures cannot escape to a program body
      $.build(function*() {
        yield* builder
      })
      $.fn("invalid", {
        // @ts-expect-error loop-only guard failures cannot escape to a function body
        body: function*() {
          yield* builder
          return false
        },
      })
      // @ts-expect-error invariant yields cannot erase the loop-only statements
      const erased: GuardBuilder<{}, $.NonLoopStatement> = builder
      void erased
    }
  }
  void unused
})

test("phase 2 guard misuse is rejected at type level", () => {
  const unused = function*() {
    const input = yield* $.let("input", $.Unknown)
    // @ts-expect-error hasOwn requires an already-object subject
    $.hasOwn(input, "x")
    // @ts-expect-error in requires an already-object subject
    $.in("x", input)
    const one = yield* $.let("one", $.Object({ kind: $.Literal("a") }))
    // @ts-expect-error a single object is not a discriminated union
    $.isEq(one, "kind", "a")
    const broad = yield* $.let(
      "broad",
      $.Union($.Object({ kind: $.String, x: $.Number }), $.Object({ kind: $.String, y: $.Number })),
    )
    // @ts-expect-error broad strings are not literal discriminants
    $.isEq(broad, "kind", "a")
    const optional = yield* $.let(
      "optional",
      $.Union($.Object({ kind: $.Optional($.Literal("a")) }), $.Object({ kind: $.Literal("b") })),
    )
    // @ts-expect-error discriminants must be required on every member
    $.isEq(optional, "kind", "a")
    const union = yield* $.let("union", $.Union($.Object({ kind: $.Literal("a") }), $.Object({ kind: $.Literal("b") })))
    // @ts-expect-error the key must be a discriminant shared by every member
    $.isEq(union, "missing", "a")
    // @ts-expect-error the value must match a discriminant
    $.isEq(union, "kind", "c")
    const literal: "a" | "b" = Math.random() < 0.5 ? "a" : "b"
    // @ts-expect-error stage-1 union values do not describe one emitted narrowing
    $.isEq(union, "kind", literal)
    // @ts-expect-error the right equality would produce TS2367 after the left one narrows to "a"
    $.isEq(union, "kind", "a").and((value) => $.isEq(value, "kind", "b"))
    const mixed = yield* $.let(
      "mixed",
      $.Union($.Object({ kind: $.Union($.Literal("a"), $.Literal("b")) }), $.Object({ kind: $.Literal("c") })),
    )
    // @ts-expect-error each member must have one literal discriminant, not a union
    $.isEq(mixed, "kind", "a")
    const templated = yield* $.let(
      "templated",
      $.Union(
        $.Object({ kind: $.Template(["field", ""], $.Number) }),
        $.Object({ kind: $.Literal("other") }),
      ),
    )
    // @ts-expect-error an infinite template pattern is not a literal discriminant
    $.isEq(templated, "kind", "field1")
    const key: "x" | "y" = Math.random() < 0.5 ? "x" : "y"
    // @ts-expect-error in needs one literal key
    $.in(key, one)
    const pattern: `field${number}` = `field${Math.random()}`
    // @ts-expect-error an infinite template pattern is not one literal key
    $.in(pattern, one)
    // @ts-expect-error refinement cannot model Array.isArray(object) as Extract<object, unknown[]>
    $.isTypeof(input, "object").and($.isArray)
    yield* $.guard($.isTypeof(input, "string"), function*() {
      yield* $.throw("not text")
    })
    const text = yield* $.guard($.isTypeof(input, "string"), function*() {
      yield* $.throw("not text")
    })
    // @ts-expect-error the guard-clause alias is const
    $.assign(text, "other")
  }
  void unused
})

test("guarded else emits a fresh complement alias and saves property subjects once", () => {
  const program = $.build(function*() {
    return yield* $.fn("read", {
      params: [$.param("row", $.Object({ value: $.Union($.String, $.Number, $.Null) }))],
      body: function*({ row }) {
        yield* $.if($.isTypeof(row.value, "string"), function*(text) {
          yield* $.return(text)
        }, "text").else(function*(rest) {
          assertType<Equal<$.Denotes<typeof rest>, number | null>>()
          assert.equal(nodeOf(rest).mutable, false)
          yield* $.return(rest)
        })
        return false
      },
    })
  })
  assert.equal(
    emitTs(program),
    `function read(row: { value: string | number | null }) {
  const subject = row.value;
  if (typeof subject === "string") {
    const text: string = subject;
    return text;
  } else {
    const rest: number | null = ((value: number | null): number | null => {
      return value;
    })(subject);
    return rest;
  }
  return false;
}`,
  )
  assert.match(emitJs(program), /const rest = \(\(value\) =>/)
  const read = new Function(`${emitJs(program)}\nreturn read`)() as (row: { value: string | number | null }) => unknown
  for (const value of ["yes", 42, null]) {
    let reads = 0
    assert.equal(
      read({
        get value() {
          reads++
          return value
        },
      }),
      value,
    )
    assert.equal(reads, 1)
  }
})

test("guarded else complements reflect native readonly, optional, and unknown narrowing", () => {
  $.build(function*() {
    const arrays = yield* $.let("arrays", $.Union($.ReadonlyArray($.Number), $.Array($.String), $.Null))
    yield* $.if($.isArray(arrays), function*() {}).else(function*(rest) {
      assertType<Equal<$.Denotes<typeof rest>, readonly number[] | null>>()
      yield* $.do(rest)
    }, "notMutable")
    const input = yield* $.let("input", $.Unknown)
    yield* $.if($.notNullish(input), function*() {}).else(function*(rest) {
      assertType<Equal<$.Denotes<typeof rest>, null | undefined>>()
      yield* $.do(rest)
    })
    yield* $.if($.isTypeof(input, "string"), function*() {}).else(function*(rest) {
      assertType<Equal<$.Denotes<typeof rest>, unknown>>()
      yield* $.do(rest)
    })
    const optional = yield* $.let("optional", $.Union($.Object({ a: $.Optional($.Number) }), $.Object({ b: $.String })))
    yield* $.if($.in("a", optional), function*() {}).else(function*(rest) {
      assertType<Equal<$.Denotes<typeof rest>, { a?: number } | { b: string }>>()
      yield* $.do(rest)
    })
    return null
  })
})

test("guarded else remains lazy, preserves returns and loop yields, and scopes aliases", () => {
  let runs = 0
  const ids: BindingId[] = []
  $.build(function*() {
    const input = yield* $.let("input", $.Union($.String, $.Number))
    const builder = $.if($.isTypeof(input, "string"), function*() {}).else(function*(rest) {
      runs++
      ids.push(nodeOf(rest).id)
    })
    assert.equal(runs, 0)
    yield* builder
    yield* builder
    const fn = yield* $.fn("read", {
      params: [$.param("value", $.Union($.String, $.Number))],
      body: function*({ value }) {
        yield* $.if($.isTypeof(value, "string"), function*(text) {
          yield* $.return(text)
        }).else(function*(rest) {
          yield* $.return(rest)
        })
        return false
      },
    })
    assertType<Equal<ReturnType<$.Denotes<typeof fn>>, string | number | false>>()
    yield* $.while(true, function*() {
      yield* $.if($.isTypeof(input, "string"), function*() {}).else(function*() {
        yield* $.break()
      })
    })
    return null
  })
  assert.equal(runs, 2)
  assert.notEqual(ids[0], ids[1])
  assert.throws(() =>
    $.build(function*() {
      let escaped: $.Ref<number> | undefined
      const input = yield* $.let("input", $.Union($.String, $.Number))
      yield* $.if($.isTypeof(input, "string"), function*() {}).else(function*(rest) {
        escaped = rest
      })
      yield* $.do(escaped!)
      return null
    }), /does not resolve to an in-scope binding/)
})

test("unsupported complements and guarded else misuse are rejected", () => {
  const unused = function*() {
    const input = yield* $.let("input", $.Union($.String, $.Number))
    const builder = $.if($.isTypeof(input, "string"), function*() {})
    builder.else(function*(rest) {
      // @ts-expect-error negative aliases are const too
      $.assign(rest, 1)
    })
    // @ts-expect-error non-guard if builders have no complement
    $.if(true, function*() {}).else(function*(_rest) {})
    const closed = builder.else(function*() {})
    // @ts-expect-error guarded else closes the builder
    closed.else(function*() {})
    // @ts-expect-error a boolean else-if supplies no complement to the following branch
    builder.elseIf(true, function*() {}).else(function*(_rest) {})
    const loop = builder.else(function*() {
      yield* $.continue()
    })
    // @ts-expect-error loop-only negative branches cannot escape their loop
    $.build(function*() {
      yield* loop
    })
    const row = $.Object({ x: $.Number })
    const overlap = yield* $.let("overlap", $.Object({ y: $.String }))
    const predicate = $.external<(value: unknown) => value is { x: number }>("isRow")
    // @ts-expect-error partially overlapping predicate complements are not proven exact
    $.if($.predicate(predicate, overlap, row), function*() {}).else(function*(_rest) {})
    const subtype = yield* $.let("subtype", $.Union($.Object({ x: $.Number, extra: $.Boolean }), $.String))
    // @ts-expect-error subtype predicates need a separate negative-narrowing proof
    $.if($.predicate(predicate, subtype, row), function*() {}).else(function*(_rest) {})
    // @ts-expect-error an and propagates unsupported negative refinements
    $.if($.predicate(predicate, overlap, row).and($.notNullish), function*() {}).else(function*(_rest) {})
    const opaque: $.Guard<string> = $.isTypeof(input, "string")
    // @ts-expect-error erasing a guard's refinement also erases its complement proof
    $.if(opaque, function*() {}).else(function*(_rest) {})
    const unknown = yield* $.let("unknown", $.Unknown)
    $.if($.predicate($.external<(value: unknown) => value is unknown>("isUnknown"), unknown, $.Unknown), function*() {}).else(
      // @ts-expect-error unknown asserted types have a special native false branch
      function*(_rest) {},
    )
    $.if($.predicate($.external<(value: unknown) => value is {}>("isEmpty"), unknown, $.Object({})), function*() {}).else(
      // @ts-expect-error {} asserted types have a special native false branch
      function*(_rest) {},
    )
    const nullish = $.predicate(
      $.external<(value: unknown) => value is null | undefined>("isNullish"),
      unknown,
      $.Union($.Null, $.Undefined),
    )
    // @ts-expect-error nullish asserted types have a special native false branch
    $.if(nullish, function*() {}).else(function*(_rest) {})
    const indexSignature = yield* $.let("indexSignature", $.Object({} as Record<string, typeof $.Number>))
    // @ts-expect-error native in narrowing does not remove index-signature members
    $.if($.in("x", indexSignature), function*() {}).else(function*(_rest) {})
    const object = yield* $.let("object", $.NonPrimitive)
    // @ts-expect-error tsc reduces partially overlapping false-flow unions, unlike a declared union
    $.if($.in("first", object).and((value) => $.in("second", value)), function*() {}).else(function*(_rest) {})
    const rows = yield* $.let("rows", $.Union($.Object({ a: $.Optional($.Number) }), $.Object({ b: $.String })))
    // @ts-expect-error an unlisted-property intersection overlaps the first false branch
    $.if($.in("missing", rows).and((value) => $.in("a", value)), function*() {}).else(function*(_rest) {})
    const tagged = yield* $.let("tagged", $.Union($.Object({ kind: $.Literal("a") }), $.Object({ kind: $.Literal("b") })))
    // @ts-expect-error a later discriminant also creates partially overlapping false branches
    $.if($.in("value", tagged).and((value) => $.isEq(value, "kind", "a")), function*() {}).else(function*(_rest) {})
  }
  void unused
})
