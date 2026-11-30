# ts-macros

`ts-macros` is my attempt at doing typed staged metaprogramming in TypeScript.

Write a TypeScript program in stage 1 that constructs another TypeScript program for stage 2, while TypeScript checks both. Turn schemas, queries, or rules into specialized code, or interpret the built program as plain data.

![Short film walking through ts-macros: stage-1 type checking, loop unrolling, type-level evaluation, guard narrowing, and plain IR consumers.](assets/ts-macros-film.svg)

## Stage 1 checks stage 2

```ts
import * as $ from "ts-macros"
import { emitTs } from "ts-macros/emit"

const program = $.build(function*() {
  const double = yield* $.fn("double", {
    params: [$.param("x", $.Number)],
    body: ({ x }) => $.mul(x, 2),
  })

  // double("21") // Type error in stage 1.
  yield* $.const("answer", double(21))
})

console.log(emitTs(program))
```

Emits stage-2 TypeScript:

```text
function double(x: number) {
  return x * 2;
}
const answer = double(21);
```

Calling `double("21")` fails typechecking in stage 1, before anything is emitted.

## Run TypeScript now, emit only what's left

Ordinary stage-1 functions and loops execute during `$.build` and disappear from stage 2. Fresh bindings stay hygienic automatically:

```ts
function power(x: $.In<number>, n: number): $.Expr<number> {
  let result: $.Expr<number> = $.lift(1)
  for (let i = 0; i < n; i++) result = $.mul(result, x)
  return result
}

function* savedPower(x: $.In<number>, n: number) {
  return yield* $.const("tmp", power(x, n))
}

const program = $.build(function*() {
  return yield* $.fn("polynomial", {
    params: [$.param("x", $.Number)],
    body: function*({ x }) {
      const cube = yield* savedPower(x, 3)
      const square = yield* savedPower(x, 2)
      return $.add(cube, square)
    },
  })
})
```

```ts
function polynomial(x: number) {
  const tmp = 1 * x * x * x
  const tmp_2 = 1 * x * x
  return tmp + tmp_2
}
```

## Stage-2 types, methods, and guards

Construct generic stage-2 types, invoke methods directly on typed expressions, and narrow `unknown` values with guards:

```ts
const program = $.build(function*() {
  const Result = yield* $.type("Result", {
    params: [$.TypeParam("T"), $.TypeParam("E")],
    body: ({ T, E }) =>
      $.Union(
        $.Object({ ok: $.Literal(true), value: T }),
        $.Object({ ok: $.Literal(false), error: E }),
      ),
  })

  yield* $.fn("parseName", {
    params: [$.param("input", $.Unknown)],
    returns: Result($.String, $.String),
    body: function*({ input }) {
      yield* $.if($.isTypeof(input, "string"), function*(text) {
        const trimmed = yield* $.const("trimmed", text.trim())
        yield* $.if($.neq(trimmed, ""), function*() {
          yield* $.return($.object({ ok: true, value: trimmed }))
        })
      }, "text")
      return $.object({ ok: false, error: "expected a non-empty string" })
    },
  })
})
```

```ts
type Result<T, E> = { ok: true; value: T } | { ok: false; error: E }
function parseName(input: unknown): Result<string, string> {
  if (typeof input === "string") {
    const text: string = input
    const trimmed = text.trim()
    if (trimmed !== "") {
      return { ok: true, value: trimmed }
    }
  }
  return { ok: false, error: "expected a non-empty string" }
}
```

## One program, many consumers

A built program is plain IR data:

- **`ts-macros/emit`** emits TypeScript (`emitTs`) or JavaScript (`emitJs`).
- **`ts-macros/ir`** lets you walk, serialize, analyze, or interpret the same program without emitting source at all.

## Explore

Requires Node 24 and pnpm:

```sh
pnpm install
node examples/typed-construction.ts
```

Examples in this repository:

- [staging.ts](examples/staging.ts) — unrolling stage-1 loops with hygienic bindings
- [result.ts](examples/result.ts), [requests.ts](examples/requests.ts), [types.ts](examples/types.ts) — generic, mapped, and conditional stage-2 types
- [externals.ts](examples/externals.ts) — calling stage-2 externals
- [validation](examples/validation/README.md) — compiles a schema into a specialized JavaScript validator
- [memq](examples/memq/demo.ts) — compiles typed query plans into specialized in-memory loops
- [policy](examples/policy/README.md) — serializes typed rules as JSON and feeds five interpreters (`evaluate`, `analyze`, `explain`, `coverage`, `solve`)
