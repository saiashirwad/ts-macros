# ts-macros

`ts-macros` is my attempt at doing typed staged metaprogramming in TypeScript.

The TypeScript compiler checks the types of the expressions you construct, not just the shape of their AST nodes. Use it to turn schemas, query plans, or configuration into specialized programs.

![The sumUntil builder transforms into its emitted TypeScript.](assets/sum-until.svg)

## Example

```ts
import * as $ from "ts-macros"
import { emitTs } from "ts-macros/emit"

const program = $.build(function*() {
  const double = yield* $.fn("double", {
    params: [$.param("x", $.Number)],
    body: ({ x }) => $.mul(x, 2),
  })

  // $.call(double, "21") // Type error in stage 1.
  yield* $.const("answer", $.call(double, 21))
})

console.log(emitTs(program))
```

Emits TypeScript source:

```text
function double(x: number) {
  return x * 2;
}
const answer = double(21);
```

Passing `"21"` rather than `21` is a type error in the builder, before any code is emitted.

## Externals and guards

An external can carry a type node that guards inspect during stage 1. In this function, a successful test gives the body an object binding. The call to `read` runs once.

```ts
const read = $.external("read", $.Function([], $.Unknown))

const program = $.build(function*() {
  yield* $.fn("hasName", {
    body: function*() {
      yield* $.if(
        $.isTypeof($.call(read), "object").and($.notNullish),
        function*(record) {
          yield* $.return($.hasOwn(record, "name"))
        },
      )
      return false
    },
  })
})
```

Use `$.external<Console>("console")` when only the stage-1 type is available. For a namespace import, pass `{ from: "node:path" }` after the local name or its type node. Guards that inspect fields need an object type that describes those fields. Use `$.instanceOf` with a constructor and a named type such as `$.External<Date>("Date")` to narrow a class instance.

Plain values, including `null`, lift inside expressions. Use `$.undefined` for a stage-2 value and `$.Undefined` for its type. A function body with a bare `return` has no final value.

## Consuming a program

`ts-macros/emit` exports `emitTs` and `emitJs`. The same program can go to an interpreter through `ts-macros/ir`, which exports `walk`, `validateScopes`, `sameType`, and the node types. The policy example serializes and evaluates the built statements. [Policy example](examples/policy/README.md)

## Explore

Run the [repository example](examples/typed-construction.ts) with Node 24 and pnpm:

```sh
pnpm install
node examples/typed-construction.ts
```

For larger applications, see the [schema validator](examples/validation/demo.ts) and [in-memory query compiler](examples/memq/demo.ts).
