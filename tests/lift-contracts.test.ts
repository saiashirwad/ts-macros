import assert from "node:assert/strict"
import { test } from "node:test"

import * as $ from "ts-macros"
import { type NodeOf, nodeOf } from "ts-macros/ir"
import type { CheckLiftable, ContextualValue, Value } from "../src/expr.ts"
import type { FailedCheck } from "../src/node.ts"
import { assertType } from "./typing.ts"
import type { Equal } from "./typing.ts"

test("structural lift checks accept recursive and optional records", () => {
  type Tree = { value: number; children: Tree[] }
  type Branch = { value: number; child?: Branch }
  type Optional = { value?: number }
  assertType<Equal<CheckLiftable<Tree>, []>>()
  assertType<Equal<CheckLiftable<Branch>, []>>()
  assertType<Equal<CheckLiftable<Optional>, []>>()
  assertType<Equal<CheckLiftable<any>, []>>()
  const tree: Tree = { value: 1, children: [] }
  const branch: Branch = { value: 2 }
  assert.equal(nodeOf($.lift(tree)).kind, "object")
  assert.equal(nodeOf($.lift(branch)).kind, "object")
})

test("structural lift checks reject records with erased fields", () => {
  type Tree = { value: object; children: Tree[] }
  type Optional = { value?: object }
  assertType<Equal<CheckLiftable<Tree>, ["cannot lift", Tree]>>()
  assertType<Equal<CheckLiftable<Optional>, ["cannot lift", Optional]>>()
  assertType<Equal<CheckLiftable<object>, ["cannot lift", object]>>()
  assertType<Equal<CheckLiftable<{}>, ["cannot lift", {}]>>()
  type Fn = () => number
  assertType<Equal<Value<Fn>, Fn>>()
  assertType<Equal<CheckLiftable<Fn>, ["cannot lift", Fn]>>()
})

test("lifting rejects a poisoned union", () => {
  type Poison = Exclude<FailedCheck<["invalid"]>, undefined>
  type Choice = { value: number } | { value: Poison }
  assertType<Equal<CheckLiftable<Choice>, ["cannot lift", Choice]>>()
})

test("conditional targets recover fresh fields without changing contextual denotations", () => {
  const literal = $.object({ ok: true })
  const choice = $.cond(true, literal, literal)
  assertType<Equal<$.Denotes<typeof literal>, { ok: boolean }>>()
  assertType<Equal<ContextualValue<NodeOf<typeof literal>>, { ok: true }>>()
  assertType<Equal<$.Denotes<typeof choice>, { ok: boolean }>>()
  assertType<Equal<ContextualValue<NodeOf<typeof choice>>, { ok: boolean }>>()
  const consume = $.external<(value: { ok: true }) => number>("consume")
  const target = $.external<{ value: { ok: true } }>("target").value
  assert.equal(nodeOf(consume(choice)).kind, "call")
  assert.equal($.assign(target, choice).kind, "assign")
  $.build(function*() {
    const stored = yield* $.const("stored", choice)
    assertType<Equal<ContextualValue<NodeOf<typeof stored>>, { ok: boolean }>>()
    // @ts-expect-error stored refs cannot recover conditional branch freshness
    consume(stored)
    // @ts-expect-error stored refs cannot recover conditional branch freshness
    $.assign(target, stored)
    return stored
  })
})
