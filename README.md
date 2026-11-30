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

  // double("21") // Type error in stage 1.
  yield* $.const("answer", double(21))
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

## Working with expressions

Property reads and calls build stage-2 expressions. For example, `row.name.toUpperCase()` reads `name` and calls the string method when stage 2 runs. Call a generic function after supplying its type arguments with `$.instantiate(select, UserFields)(user)`. Operators and writes use builders such as `$.add(total, 1)` and `yield* $.assign(row.count, 1)`.

A declared generic type takes its type arguments directly. For example, `Result(UserFields, $.Number)` builds the stage-2 type reference `Result<UserFields, number>`.

- Read a fixed tuple with `pair[0]`. For a dynamic-length array or a stage-2 index, use `$.index(items, i)`. Its denotation includes `undefined` when the index can miss.
- Use `$.prop(record, key)` for an open string index signature. Use `$.prop(promise, "then")` to read a stage-2 method that JavaScript also uses as a stage-1 protocol.
- When stage 1 learns a field name from a schema, `$.checkedProp(row, key, $.String)` checks the field against the supplied type before constructing the read.

## Externals and guards

An external can carry a type node that guards inspect during stage 1. In this function, a successful test gives the body an object binding. The call to `read` runs once.

```ts
const read = $.external("read", $.Function([], $.Unknown))

const program = $.build(function*() {
  yield* $.fn("hasName", {
    body: function*() {
      yield* $.if(
        $.isTypeof(read(), "object").and($.notNullish),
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

`ts-macros/emit` exports `emitTs` and `emitJs`. The same program can go to an interpreter through `ts-macros/ir`, which exports `walk`, `validateScopes`, `sameType`, and the node types. Built statements contain plain nodes. To inspect a standalone expression, import `nodeOf` from `ts-macros/ir` and read fields such as `nodeOf(expr).kind`. The policy example serializes and evaluates the built statements. [Policy example](examples/policy/README.md)

## Explore

Run the [repository example](examples/typed-construction.ts) with Node 24 and pnpm:

```sh
pnpm install
node examples/typed-construction.ts
```

For larger applications, see the [schema validator](examples/validation/demo.ts) and [in-memory query compiler](examples/memq/demo.ts).
