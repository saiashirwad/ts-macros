import * as $ from "ts-macros"
import type { ExactCase } from "./typing.ts"

export const cases = {
  propertyOverlap: {
    ambient: "declare const left: { x: number | string }; declare const right: { x: number | boolean };",
    program: $.build(function*() {
      return yield* $.const("actual", $.eq($.external<{ x: number | string }>("left"), $.external<{ x: number | boolean }>("right")))
    }),
  },
  propertyOverlapNotEqual: {
    ambient: "declare const left: { x: number | string }; declare const right: { x: number | boolean };",
    program: $.build(function*() {
      return yield* $.const("actual", $.neq($.external<{ x: number | string }>("left"), $.external<{ x: number | boolean }>("right")))
    }),
  },
  disjointProperty: {
    ambient: "declare const left: { x: number }; declare const right: { x: string };",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error tsc rejects non-overlapping property types
      return yield* $.const("actual", $.eq($.external<{ x: number }>("left"), $.external<{ x: string }>("right")))
    }),
  },
  unrelatedProperties: {
    ambient: "declare const left: { a: number }; declare const right: { b: string };",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error tsc rejects unrelated required properties
      return yield* $.const("actual", $.eq($.external<{ a: number }>("left"), $.external<{ b: string }>("right")))
    }),
  },
  missingRequiredProperties: {
    ambient: "declare const left: { x: number; a: number }; declare const right: { x: number; b: string };",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error a common field is not enough when both sides lack required fields
      return yield* $.const("actual", $.eq($.external<{ x: number; a: number }>("left"), $.external<{ x: number; b: string }>("right")))
    }),
  },
  optionalDisjoint: {
    ambient: "declare const left: { x?: number }; declare const right: { x?: string };",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error exact optional property comparison excludes implicit undefined
      return yield* $.const("actual", $.eq($.external<{ x?: number }>("left"), $.external<{ x?: string }>("right")))
    }),
  },
  optionalMissing: {
    ambient: "declare const left: { a: number }; declare const right: { b?: string };",
    program: $.build(function*() {
      return yield* $.const("actual", $.eq($.external<{ a: number }>("left"), $.external<{ b?: string }>("right")))
    }),
  },
  optionalSubset: {
    ambient: "declare const left: { a: number }; declare const right: { a?: number; b?: string };",
    program: $.build(function*() {
      return yield* $.const("actual", $.eq($.external<{ a: number }>("left"), $.external<{ a?: number; b?: string }>("right")))
    }),
  },
  nestedOverlap: {
    ambient: "declare const left: { x: { y: number | string } }; declare const right: { x: { y: number | boolean } };",
    program: $.build(function*() {
      return yield* $.const(
        "actual",
        $.eq($.external<{ x: { y: number | string } }>("left"), $.external<{ x: { y: number | boolean } }>("right")),
      )
    }),
  },
  nestedDisjoint: {
    ambient: "declare const left: { x: { y: number } }; declare const right: { x: { y: string } };",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error tsc rejects recursively disjoint fields
      return yield* $.const("actual", $.eq($.external<{ x: { y: number } }>("left"), $.external<{ x: { y: string } }>("right")))
    }),
  },
  arrayOverlap: {
    ambient: "declare const left: (number | string)[]; declare const right: (number | boolean)[];",
    program: $.build(function*() {
      return yield* $.const("actual", $.eq($.external<(number | string)[]>("left"), $.external<(number | boolean)[]>("right")))
    }),
  },
  arrayDisjoint: {
    ambient: "declare const left: number[]; declare const right: string[];",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error tsc rejects disjoint array element types
      return yield* $.const("actual", $.eq($.external<number[]>("left"), $.external<string[]>("right")))
    }),
  },
  tupleOverlap: {
    ambient: "declare const left: [1, string]; declare const right: [number, \"a\"];",
    program: $.build(function*() {
      return yield* $.const("actual", $.eq($.external<[1, string]>("left"), $.external<[number, "a"]>("right")))
    }),
  },
  tupleDisjoint: {
    ambient: "declare const left: [number, string]; declare const right: [string, number];",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error tuple positions must overlap individually
      return yield* $.const("actual", $.eq($.external<[number, string]>("left"), $.external<[string, number]>("right")))
    }),
  },
  functionOverlap: {
    ambient: "declare const left: (x: number | string) => number | string; declare const right: (x: number | boolean) => number | boolean;",
    program: $.build(function*() {
      return yield* $.const(
        "actual",
        $.eq($.external<(x: number | string) => number | string>("left"), $.external<(x: number | boolean) => number | boolean>("right")),
      )
    }),
  },
  functionDisjoint: {
    ambient: "declare const left: (x: number) => number; declare const right: (x: string) => string;",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error tsc rejects disjoint function types
      return yield* $.const("actual", $.eq($.external<(x: number) => number>("left"), $.external<(x: string) => string>("right")))
    }),
  },
  discriminantDisjoint: {
    ambient: "declare const left: { kind: \"a\"; v: number }; declare const right: { kind: \"b\"; v: number };",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error shared non-discriminant fields cannot hide disjoint tags
      return yield* $.const("actual", $.eq($.external<{ kind: "a"; v: number }>("left"), $.external<{ kind: "b"; v: number }>("right")))
    }),
  },
  primitiveDisjoint: {
    ambient: "declare const left: number; declare const right: string;",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error tsc rejects unrelated primitives
      return yield* $.const("actual", $.eq($.external<number>("left"), $.external<string>("right")))
    }),
  },
  primitiveUnion: {
    ambient: "declare const left: number | string; declare const right: number | boolean;",
    program: $.build(function*() {
      return yield* $.const("actual", $.eq($.external<number | string>("left"), $.external<number | boolean>("right")))
    }),
  },
  literalDisjoint: {
    ambient: "declare const left: 1; declare const right: 2;",
    diagnostics: [2367],
    program: $.build(function*() {
      // @ts-expect-error tsc rejects disjoint literal types
      return yield* $.const("actual", $.eq($.external<1>("left"), $.external<2>("right")))
    }),
  },
  nullishComparison: {
    ambient: "declare const left: number; declare const right: null;",
    program: $.build(function*() {
      return yield* $.const("actual", $.eq($.external<number>("left"), $.external<null>("right")))
    }),
  },
} satisfies Record<string, ExactCase>
