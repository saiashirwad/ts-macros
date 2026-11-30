import * as $ from "ts-macros"
import { emitTs } from "ts-macros/emit"

const console_ = $.external<Console>("console")
const json = $.external<JSON>("JSON")
const math = $.external<Math>("Math")

export const program = $.build(function*() {
  const raw = yield* $.let("raw", `{"name":"sai","score":91.7}`)

  const name = yield* $.const("name", "hello")
  const upperCasedName = yield* $.const("upperCasedName", name.toUpperCase())
  yield* $.do(console_.log(upperCasedName))

  const parsed = yield* $.const(
    "parsed",
    json.parse(raw),
    $.Object({ name: $.String, score: $.Number }),
  )

  const something = yield* $.const("something", json.stringify($.object({ key: "hi", value: 5 })))
  yield* $.do(console_.log(something))

  const score = yield* $.const("score", math.floor(parsed.score))

  const best = yield* $.const("best", math.max(score, 100))

  const path = $.external<typeof import("node:path")>("path", { from: "node:path" })
  const file = yield* $.const("file", path.basename("/tmp/scores.json"))

  const bestFile = yield* $.const("bestFile", {
    best,
    file,
  })

  yield* $.do(console_.log(parsed.name))
  yield* $.do(console_.log(bestFile))
})

console.log(emitTs(program))
