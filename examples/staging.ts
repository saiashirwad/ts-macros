import * as $ from "ts-macros"
import { emitTs } from "ts-macros/emit"

function power(x: $.In<number>, n: number): $.Expr<number> {
  let result: $.Expr<number> = $.lift(1)
  for (let i = 0; i < n; i++) result = $.mul(result, x)
  return result
}

function* savedPower(x: $.In<number>, n: number) {
  return yield* $.const("tmp", power(x, n))
}

export const program = $.build(function*() {
  return yield* $.fn("polynomial", {
    params: [$.param("x", $.Number)],
    body: function*({ x }) {
      const cube = yield* savedPower(x, 3)
      const square = yield* savedPower(x, 2)
      return $.add(cube, square)
    },
  })
})

console.log(emitTs(program))
