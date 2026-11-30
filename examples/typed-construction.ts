import * as $ from "ts-macros"
import { emitTs } from "ts-macros/emit"

export const program = $.build(function*() {
  const double = yield* $.fn("double", {
    params: [$.param("x", $.Number)],
    body: ({ x }) => $.mul(x, 2),
  })

  // $.call(double, "21") // Type error in stage 1.
  yield* $.const("answer", $.call(double, 21))
})

console.log(emitTs(program))
