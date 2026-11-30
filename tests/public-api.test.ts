import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"

import * as $ from "ts-macros"
import { emitTs } from "ts-macros/emit"
import { nodeOf } from "ts-macros/ir"
import type { Inferred } from "../src/types/core.ts"
import { expectTypeOf } from "./typing.ts"

test("lowercase expressions stay distinct from capitalized type nodes", () => {
  const number = $.lift(1)
  const string = $.lift("value")
  const boolean = $.lift(true)
  const nil = $.lift(null)
  const array = $.array(1, 2)
  const object = $.object({ value: 1 })
  const external = $.external("today", $.External<Date>("Date"))

  expectTypeOf<$.Denotes<typeof number>>().toEqualTypeOf<1>()
  expectTypeOf<$.Denotes<typeof string>>().toEqualTypeOf<"value">()
  expectTypeOf<$.Denotes<typeof boolean>>().toEqualTypeOf<true>()
  expectTypeOf<$.Denotes<typeof nil>>().toEqualTypeOf<null>()
  expectTypeOf<$.Denotes<typeof array>>().toEqualTypeOf<number[]>()
  expectTypeOf<$.Denotes<typeof object>>().toEqualTypeOf<{ value: number }>()
  expectTypeOf<$.Denotes<typeof external>>().toEqualTypeOf<Date>()

  assert.equal(nodeOf(number).kind, "literal")
  assert.equal(nodeOf(string).kind, "literal")
  assert.equal(nodeOf(boolean).kind, "literal")
  assert.equal(nodeOf(nil).value, null)
  assert.equal(nodeOf(array).kind, "array")
  assert.equal(nodeOf(object).kind, "object")
  assert.equal(nodeOf(external).kind, "external")
  assert.equal($.Number.name, "number")
  assert.equal($.String.name, "string")
  assert.equal($.Boolean.name, "boolean")
  assert.equal($.Null.name, "null")
  assert.equal($.Array($.Number).element, $.Number)
  assert.equal($.Object({ value: $.Number }).fields.value, $.Number)
  assert.equal($.External<Date>("Date").name, "Date")

  for (
    const name of [
      "Apply",
      "call",
      "Decl",
      "Expr",
      "FFI",
      "Guard",
      "Program",
      "Stmt",
      "Type",
      "numberLiteral",
      "stringLiteral",
      "booleanLiteral",
      "nullLiteral",
      "arrayLiteral",
      "objectLiteral",
      "externalValue",
      "Logical",
      "ref",
      "paramBindings",
      "initializeAlias",
      "fieldOf",
      "isField",
      "IfBuilder",
      "hostValue",
      "hostImport",
      "hostType",
      "else",
      "elseIf",
      "ifGuard",
      "allOf",
      "string",
      "number",
      "boolean",
      "null",
    ]
  ) assert.equal(Object.hasOwn($, name), false, name)
})

test("type constructors and node interfaces share names and preserve denotations", () => {
  const literal: $.Literal<"value"> = $.Literal("value")
  const template: $.Template<readonly ["id-", ""], [typeof $.Number]> = $.Template(["id-", ""], $.Number)
  const array: $.Array<typeof $.Number> = $.Array($.Number)
  const readonlyArray: $.ReadonlyArray<typeof $.Number> = $.ReadonlyArray($.Number)
  const tuple: $.Tuple<[typeof $.String, typeof $.Number]> = $.Tuple($.String, $.Number)
  const fn: $.Function<[typeof $.Number], typeof $.String> = $.Function([$.Number], $.String)
  const external: $.External<Date> = $.External<Date>("Date")
  const infer: $.Infer<"Item"> = $.Infer("Item")

  expectTypeOf<$.TypeDenotes<typeof literal>>().toEqualTypeOf<"value">()
  expectTypeOf<$.TypeDenotes<typeof template>>().toEqualTypeOf<`id-${number}`>()
  expectTypeOf<$.TypeDenotes<typeof array>>().toEqualTypeOf<number[]>()
  expectTypeOf<$.TypeDenotes<typeof readonlyArray>>().toEqualTypeOf<readonly number[]>()
  expectTypeOf<$.TypeDenotes<typeof tuple>>().toEqualTypeOf<[string, number]>()
  expectTypeOf<$.TypeDenotes<typeof fn>>().toEqualTypeOf<(arg: number) => string>()
  expectTypeOf<$.TypeDenotes<typeof external>>().toEqualTypeOf<Date>()
  expectTypeOf<$.TypeDenotes<typeof infer>>().toEqualTypeOf<Inferred<"Item">>()

  assert.equal(array.readonly, false)
  assert.equal(readonlyArray.readonly, true)
  assert.equal(tuple.items[0], $.String)
  assert.equal(fn.return, $.String)
  assert.equal(infer.name, "Item")
})

test("the dollar alias coexists with local T bindings and generic parameters", () => {
  const arrayOf = <T>(type: $.Type<T>): $.Array<$.Type<T>> => $.Array(type)
  assert.equal(arrayOf($.Number).element, $.Number)
  const program = $.build(function*() {
    const T = $.TypeParam("T")
    return yield* $.fn("identity", {
      typeParams: [T],
      params: ({ T }) => [$.param("value", T)],
      body: function*({ value }) {
        return value
      },
    })
  })
  assert.equal(emitTs(program), "function identity<T>(value: T) {\n  return value;\n}")
})

test("another package can emit declarations for exported authoring fragments using just the root import", () => {
  const root = resolve(import.meta.dirname, "..")
  const dir = mkdtempSync(join(tmpdir(), "ts-macros-consumer-"))
  try {
    mkdirSync(join(dir, "node_modules"))
    symlinkSync(root, join(dir, "node_modules", "ts-macros"), "junction")
    writeFileSync(
      join(dir, "index.mts"),
      [
        "import * as $ from \"ts-macros\"",
        "export const saved = $.const(\"saved\", { text: \"hello\", other: $.undefined })",
        "export const row = $.external(\"row\", $.Object({ label: $.String, pair: $.Tuple($.Number, $.String) }))",
        "export const savedRow = $.const(\"savedRow\", row)",
        "type Tree = { child: Tree; value: number }",
        "export const child = $.external<Tree>(\"tree\").child",
        "export const opaque = $.external<unknown>(\"opaque\")",
        "export const label = row.label",
        "export const first = row.pair[0]",
        "export const upper = label.toUpperCase()",
        "export const values = $.array(first, row.pair[0])",
        "export const read = $.index(values, 0)",
        "export const write = $.assign(row.pair[0], 1)",
        "const next = $.external(\"next\", $.Function([], $.Unknown))",
        "export const branch = $.if($.isTypeof(next(), \"object\").and($.notNullish), function*(value) { yield* $.return(value) })",
        "export const program = $.build(function*() { return yield* saved })",
        "export const boxBuilder = $.type(\"Box\", { params: [$.TypeParam(\"T\")], body: ({ T }) => $.Object({ value: T }) })",
        "export const Box = $.build(function*() { return yield* boxBuilder }).result",
        "export const boxed = Box($.String)",
        "const identity = $.arrow({ typeParams: [$.TypeParam(\"T\")], params: ({ T }) => [$.param(\"value\", T)], returns: ({ T }) => T, body: ({ value }) => value })",
        "export const specialized = $.instantiate(identity, $.String)",
      ].join("\n"),
    )
    const result = spawnSync(process.execPath, [
      join(root, "node_modules/typescript/bin/tsc"),
      "--ignoreConfig",
      "--module",
      "nodenext",
      "--target",
      "esnext",
      "--strict",
      "--allowImportingTsExtensions",
      "--declaration",
      "--emitDeclarationOnly",
      "--skipLibCheck",
      "--types",
      "node",
      "--typeRoots",
      join(root, "node_modules/@types"),
      "index.mts",
    ], { cwd: dir, encoding: "utf8", timeout: 30_000 })
    assert.equal(result.error, undefined)
    assert.equal(result.status, 0, result.stdout + result.stderr)
    const declaration = readFileSync(join(dir, "index.d.mts"), "utf8")
    assert.match(declaration, /"ts-macros\/ir"/)
    assert.doesNotMatch(declaration, /node_modules|ts-macros\/src/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
