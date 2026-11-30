import assert from "node:assert/strict"
import { test } from "node:test"
import { inspect, types } from "node:util"
import * as $ from "ts-macros"
import { emitJs, emitTs } from "ts-macros/emit"
import { nodeOf, walk } from "ts-macros/ir"
import { Policy } from "../examples/policy/lib/policy.ts"
import { assertType, type Equal } from "./typing.ts"

test("stage-2 fields own the entire string namespace, including names used by the IR", () => {
  const row = $.external(
    "row",
    $.Object({
      kind: $.String,
      type: $.Number,
      id: $.String,
      nameHint: $.String,
      pipe: $.Function([], $.String),
      name: $.String,
      length: $.Number,
      prototype: $.String,
    }),
  )
  for (const key of ["kind", "type", "id", "nameHint", "name", "length", "prototype", "pipe"] as const) {
    const field = nodeOf(row[key])
    assert.equal(field.kind, "prop")
    assert.equal(field.object, nodeOf(row))
    assert.equal(field.key, key)
  }
  assert.deepEqual(Reflect.ownKeys(row), [])
  assert.equal(inspect(row), "Expr(external)")
  const fn = $.external<() => number>("fn")
  assertType<Equal<$.Denotes<typeof fn.length>, number>>()
  assertType<Equal<$.Denotes<typeof fn.name>, string>>()
  const program = $.build(function*() {
    yield* $.do(row.pipe())
    yield* $.do(fn.length)
    yield* $.do(fn.name)
  })
  assert.equal(emitTs(program), "row.pipe();\nfn.length;\nfn.name;")
})

test("primitive methods and callable externals build stage-2 calls with their receivers", () => {
  const number = $.external<typeof Number>("Number")
  const array = $.external<typeof Array>("Array")
  const date = $.external<typeof Date>("Date")
  const text = $.lift("hello")
  const n = $.lift(1)
  const methods = $.build(function*() {
    const name = yield* $.let("name", text)
    return yield* $.const("results", [
      name.toUpperCase(),
      text.length,
      n.toFixed(2),
      text.toString(),
      n.valueOf(),
      number("7"),
      number.isFinite(n),
      number.isInteger(n),
      array.isArray($.array(n)),
    ])
  })
  assert.deepEqual(new Function(emitJs(methods) + "\nreturn results")(), ["HELLO", 5, "1.00", "hello", 1, 7, true, true, true])
  const now = date.now()
  assertType<Equal<$.Denotes<typeof now>, number>>()
  const upper = text.toUpperCase()
  assertType<Equal<$.Denotes<typeof upper>, string>>()
  assertType<Equal<$.Denotes<typeof text.length>, number>>()
  const fixed = n.toFixed(2)
  assertType<Equal<$.Denotes<typeof fixed>, string>>()
  const b = $.lift(true).valueOf()
  const big = $.external<bigint>("n").toString(16)
  assertType<Equal<$.Denotes<typeof b>, boolean>>()
  assertType<Equal<$.Denotes<typeof big>, string>>()
  const object = $.object({ x: 1 })
  assert.equal(nodeOf(object.toString()).kind, "call")
  assert.equal(nodeOf(object.valueOf()).kind, "call")
  const present = $.hasOwn(object, "x").valueOf()
  assertType<Equal<$.Denotes<typeof present>, boolean>>()
  assert.equal(nodeOf(present).kind, "call")
})

test("stage-1 coercion and assignment fail at the expression being misused", () => {
  const x = $.lift(1)
  // @ts-expect-error use $.add for stage-2 addition
  assert.throws(() => x + 1, /coerce a stage-2 expression/)
  // @ts-expect-error use $.gt for a stage-2 comparison
  assert.throws(() => x > 2, /coerce a stage-2 expression/)
  assert.throws(() => `${x}`, /coerce a stage-2 expression/)
  const target = $.object({ count: 0 })
  assert.throws(() => {
    // @ts-expect-error assignment is a yielded statement
    target.count = 1
  }, /yield\* \$\.assign/)
  assert.equal(
    emitJs($.build(function*() {
      const stored = yield* $.const("stored", target)
      yield* $.assign(stored.count, 1)
    })),
    "const stored = { count: 0 };\nstored.count = 1;",
  )
})

test("expressions cross async boundaries without implementing stage-1 protocols", async () => {
  const promise = $.external<Promise<number>>("promise")
  // @ts-expect-error then is reserved at stage 1
  assert.equal(promise.then, undefined)
  assert.equal(await Promise.resolve(promise), promise)
  assert.equal(await (async () => promise)(), promise)
  const program = $.build(function*() {
    yield* $.do($.prop(promise, "then")())
  })
  assert.equal(emitTs(program), "promise.then();")
  const items = $.array(1)
  assert.equal((items as any)[Symbol.iterator], undefined)
  assert.equal((items as any)[Symbol.asyncIterator], undefined)
  // @ts-expect-error stage 1 cannot spread a stage-2 array
  assert.throws(() => [...items], TypeError)
  function* invalid() {
    // @ts-expect-error use $.forOf to iterate at stage 2
    yield* items
  }
  assert.throws(() => invalid().next(), TypeError)
})

test("fixed positions build Index nodes and open records use explicit property access", () => {
  const pair = $.external("pair", $.Tuple($.String, $.Number))
  assertType<Equal<$.Denotes<typeof pair[0]>, string>>()
  assertType<Equal<$.Denotes<typeof pair[1]>, number>>()
  const first = nodeOf(pair[0])
  assert.equal(first.kind, "index")
  assert.equal(first.object, nodeOf(pair))
  assert.deepEqual(first.index, nodeOf($.lift(0)))
  assert.equal(first.type, $.String)
  const numeric = $.external("numeric", $.Object({ 0: $.String }))
  assert.equal(nodeOf(numeric[0]).kind, "index")
  assert.equal(nodeOf(numeric[0]).type, $.String)
  const record = $.external<Record<string, number>>("record")
  const field = $.prop(record, "value")
  assertType<Equal<$.Denotes<typeof field>, number | undefined>>()
  assertType<Equal<$.WriteType<typeof field>, number>>()
  const odd = $.external<{ "01": string; "-1": string; "1.5": string }>("odd")
  for (const key of ["01", "-1", "1.5"] as const) assert.equal(nodeOf(odd[key]).kind, "prop")
})

test("building strips every authoring handle from nested statements and policy artifacts", () => {
  const program = $.build(function*() {
    const read = yield* $.fn("read", {
      params: [$.param("rows", $.Array($.Object({ value: $.Unknown })))],
      body: function*({ rows }) {
        assert.ok(types.isProxy(rows))
        yield* $.forOf("row", rows, function*(row) {
          assert.ok(types.isProxy(row))
          yield* $.if($.isTypeof(row.value, "string"), function*(text) {
            assert.ok(types.isProxy(text))
            yield* $.return(text.toUpperCase())
          })
        })
        return ""
      },
    })
    const identity = $.arrow({
      typeParams: [$.TypeParam("T")],
      params: ({ T }) => [$.param("value", T)],
      returns: ({ T }) => T,
      body: ({ value }) => value,
    })
    const result = yield* $.let("result", $.instantiate(identity, $.String)(read([{ value: "hello" }])))
    yield* $.assign(result, $.cond(false, "", $.template`${result}!`))
    return result
  })
  assert.ok(types.isProxy(program.result))
  walk(program.statements, node => assert.equal(types.isProxy(node), false, node.kind))
  assert.doesNotThrow(() => structuredClone(program.statements))
  assert.equal(new Function(emitJs(program) + "\nreturn result")(), "HELLO!")

  const policy = Policy.gen(function*() {
    const require = $.external<(name: string) => void>("require")
    yield* $.do(require("safety-training"))
  })
  const artifact = Policy.serialize(policy)
  assert.deepEqual(JSON.parse(artifact), [{
    kind: "expr-statement",
    expr: { kind: "call", callee: { kind: "external", name: "require" }, args: [{ kind: "literal", value: "safety-training" }] },
  }])
  assert.equal(Policy.serialize(Policy.deserialize(artifact)), artifact)
})

function rejected() {
  const unknown = $.external<unknown>("unknownValue")
  const never = $.external<never>("impossible")
  assertType<Equal<Extract<keyof typeof unknown, string | number>, never>>()
  assertType<Equal<Extract<keyof typeof never, string | number>, never>>()
  // @ts-expect-error unknown has no stage-2 fields
  void unknown.kind
  // @ts-expect-error unknown also hides implicit Object.prototype members
  void unknown.toString
  // @ts-expect-error never hides the implicit valueOf member
  void never.valueOf
  // @ts-expect-error never has no stage-2 fields
  void never.type
  // @ts-expect-error unknown is not callable
  unknown()
  // @ts-expect-error never is not callable
  never()
  const any = $.external<any>("unchecked")
  assertType<Equal<$.Denotes<typeof any>, any>>()
  assertType<Equal<Equal<typeof any, any>, false>>()
  // @ts-expect-error any does not establish a boolean condition
  $.if(any, function*() {})
  // @ts-expect-error an expression denoting any still needs liftable arguments
  $.external<(x: any) => void>("consume")(() => any)
  const target = $.external<{ readonly id: number; count: number }>("target")
  // @ts-expect-error a declared field uses a direct property read
  $.prop(target, "count")
  // @ts-expect-error readonly fields cannot be assigned
  $.assign(target.id, 1)
  const pair = $.external<[string, number]>("pair")
  // @ts-expect-error a fixed tuple exposes only its declared positions
  void pair[2]
  const items = $.external<string[]>("items")
  // @ts-expect-error array indices use $.index
  void items[0]
  const i = $.external<number>("i")
  const item = $.index(items, i)
  assertType<Equal<$.Denotes<typeof item>, string | undefined>>()
  const record = $.external<Record<string, number>>("record")
  // @ts-expect-error open records use $.prop
  void record.key
  const prefixed = $.external<{ id: number; [key: `data-${string}`]: string }>("prefixed")
  assertType<Equal<$.Denotes<typeof prefixed.id>, number>>()
  const datum = $.prop(prefixed, "data-value")
  assertType<Equal<$.Denotes<typeof datum>, string | undefined>>()
  // @ts-expect-error an open template index signature also uses $.prop
  void prefixed["data-value"]
  const key = $.external<{ count: number; label: string }>("row")
  const choice = Math.random() < 0.5 ? "count" : "label"
  // @ts-expect-error a write must work for either key
  $.assign(key[choice], "label")
  const run = $.external<() => number>("run")
  // @ts-expect-error the body is a stage-1 callback
  $.arrow({ body: run })
  const consume = $.external<(input: { ok: boolean }) => void>("consume")
  // @ts-expect-error an assignable field does not hide excess fields in a fresh argument
  consume({ ok: true, extra: 1 })
  const stored = $.external<{ ok: boolean; extra: number }>("stored")
  consume(stored)
}
void rejected

test("returning a stage-2 function preserves its denotation and defers the call", () => {
  const double = $.arrow({ params: [$.param("n", $.Number)], body: ({ n }) => $.mul(n, 2) })
  const factory = $.arrow({ body: () => double })
  const fn = factory()
  assertType<Equal<$.Denotes<typeof fn>, (n: number) => number>>()
  assert.equal($.lift(fn), fn)
  const program = $.build(function*() {
    return yield* $.const("answer", fn(21))
  })
  assert.equal(new Function(emitJs(program) + "\nreturn answer")(), 42)
})

test("recursive member reads keep the same flat node type at every depth", () => {
  type Tree = { child: Tree; value: number }
  const tree = $.external<Tree>("tree")
  const child = tree.child
  const deep = child.child.child.child.child.child
  assertType<Equal<typeof child, typeof deep>>()
  const leaf = deep.value
  assertType<Equal<$.Denotes<typeof leaf>, number>>()
  assertType<Equal<$.WriteType<typeof leaf>, number>>()
  assert.equal(nodeOf(leaf).kind, "prop")
})
