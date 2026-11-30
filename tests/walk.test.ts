import assert from "node:assert/strict"
import { test } from "node:test"

import * as $ from "ts-macros"
import { walk } from "../src/walk.ts"

const fn = $.fn

test("walk: visits all real IR nodes in a nested AST", () => {
  const program = $.build(function*() {
    const x = yield* $.const("x", $.lift(42))
    const f = yield* fn("calc", {
      params: [$.param("n", $.Number)],
      body: function*({ n }) {
        yield* $.if($.lt(n, $.lift(0)), function*() {
          yield* $.return($.lift(0))
        })
        return $.add(n, x)
      },
    })
    return $.call(f, $.lift(10))
  })

  const visitedKinds: string[] = []
  walk([...program.statements, program.result], (node) => {
    visitedKinds.push(node.kind)
  })

  assert.ok(visitedKinds.includes("const-declaration"))
  assert.ok(visitedKinds.includes("function-declaration"))
  assert.ok(visitedKinds.includes("param"))
  assert.ok(visitedKinds.includes("if"))
  assert.ok(visitedKinds.includes("binary"))
  assert.ok(visitedKinds.includes("literal"))
  assert.ok(visitedKinds.includes("call"))
})

test("walk: visits children in source order and does not enter type annotations", () => {
  const node = $.arrow({
    params: [$.param("n", $.Number)],
    body: function*() {
      return $.sub($.mul(3, 2), 1)
    },
  })

  const visited: string[] = []
  walk(node, (child) => {
    visited.push(child.kind === "literal" ? `literal ${child.value}` : child.kind)
  })

  assert.deepEqual(visited, ["arrow", "param", "block", "return", "binary", "binary", "literal 3", "literal 2", "literal 1"])
})

test("walk: enables clean import collection across AST depths", () => {
  const lodash = $.external<{ chunk: (...args: any[]) => any }>("_", { from: "lodash" })
  const path = $.external<any>("path", { from: "node:path" })
  const program = $.build(function*() {
    const arr = yield* $.const("arr", $.array($.lift(1), $.lift(2)))
    yield* $.do($.call($.prop(lodash, "chunk"), arr, $.lift(1)))
    yield* $.do($.call($.prop(path, "join"), $.lift("a"), $.lift("b")))
    return $.lift(0)
  })

  const imports: Array<{ name: string; source: string }> = []
  walk(program.statements, (node) => {
    if (node.kind === "external" && node.source !== undefined) {
      imports.push({ name: node.name, source: node.source })
    }
  })

  assert.deepEqual(imports, [
    { name: "_", source: "lodash" },
    { name: "path", source: "node:path" },
  ])
})
