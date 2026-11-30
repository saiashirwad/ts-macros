import * as $ from "ts-macros"
import { emitTs } from "ts-macros/emit"

export const program = $.build(function*() {
  const Unwrap = yield* $.type("Unwrap", {
    params: [$.TypeParam("T")],
    body: ({ T }) => $.Conditional(T, $.Promise($.Infer("U")), ({ U }) => U, T),
  })

  const Boxed = yield* $.type("Boxed", {
    params: [$.TypeParam("T")],
    body: ({ T }) => $.Mapped("K", T, (K) => $.Object({ value: $.IndexedAccess(T, K) })),
  })

  const Config = yield* $.type(
    "Config",
    $.Object({
      host: $.Readonly($.String),
      port: $.Number,
      debug: $.Optional($.Boolean),
    }),
  )

  const Port = yield* $.type("Port", $.IndexedAccess(Config, $.Literal("port")))

  const Named = yield* $.type("Named", $.Intersection(Config, $.Object({ name: $.String })))

  const Hook = yield* $.type("Hook", $.Template(["on-", ""], $.Union($.Literal("start"), $.Literal("stop"))))

  const Logger = yield* $.type("Logger", $.Function([Hook, $.rest("parts", $.Array($.String))], $.String))

  const BoxedConfig = yield* $.type("BoxedConfig", $.Apply(Boxed, [Config]))

  const Resolved = yield* $.type("Resolved", $.Apply(Unwrap, [$.Promise($.Number)]))

  const address = yield* $.fn("address", {
    params: [$.param("config", Named)],
    returns: $.String,
    body: ({ config }) => $.template`${config.name}@${config.host}:${config.port}`,
  })

  const log = yield* $.fn("log", {
    params: [$.param("event", Hook), $.rest("parts", $.Array($.String))],
    body: ({ event, parts }) => $.template`${event} (${parts.length} parts)`,
  })

  const server = yield* $.const("server", {
    name: "api",
    host: "localhost",
    port: 8080,
  }, Named)
  const port = yield* $.const("port", server.port, Port)
  const where = yield* $.const("where", address(server))
  const logger = yield* $.const("logger", log, Logger)
  const started = yield* $.const("started", logger("on-start", where))
  const boxed = yield* $.const("boxed", {
    host: { value: server.host },
    port: { value: port },
  }, BoxedConfig)
  const resolved = yield* $.const("resolved", boxed.port.value, Resolved)

  return { started, boxed, resolved }
})

type Boxed = $.Denotes<typeof program.result.boxed>
type Resolved = $.Denotes<typeof program.result.resolved>
type Started = $.Denotes<typeof program.result.started>
export const typeChecks = (boxed: Boxed, resolved: Resolved, started: Started): void => {
  const _portValue: number = boxed.port.value
  const _resolved: number = resolved
  const _started: string = started
  // @ts-expect-error - Unwrap<Promise<number>> is number, not string
  const _notAString: string = resolved
}

console.log(emitTs(program))
