import { makeNode, makeStatement } from "./node.ts"
import { liftNode } from "./proxy.ts"
import type { NonLoopStatement, Statement } from "./statement.ts"

export interface Block<S = Statement> {
  readonly kind: "block"
  readonly statements: S[]
}

export const block = <S>(statements: S[]): Block<S> => makeNode({ kind: "block", statements })

export type Body<R = void, Yields extends Statement = NonLoopStatement> = () => Generator<Yields, R, unknown>

export type LoopBody<R = void> = Body<R, Statement>

export interface Drained<R, S> {
  readonly statements: S[]
  readonly result: R
}

const drainIterator = <S, R>(iterator: Generator<S, R, unknown>): Drained<R, S> => {
  const statements: S[] = []
  while (true) {
    const { value, done } = iterator.next()
    if (done) return { statements, result: value }
    statements.push(value)
  }
}

export const drain = <S, R>(body: () => Generator<S, R, unknown>): Drained<R, S> => drainIterator(body())

export const materializeVoid = <S>(body: () => Generator<S, void, unknown>): Block<S> => block(drain(body).statements)

const isGenerator = (value: unknown): value is Generator<Statement, unknown, unknown> =>
  value !== null && typeof value === "object" && Symbol.iterator in value && "next" in value && typeof value.next === "function"

/** A body's final value becomes its trailing return. */
export const materializeBody = (body: () => unknown): Block => {
  const value = body()
  const { statements, result } = isGenerator(value) ? drainIterator(value) : { statements: [], result: value }
  if (result !== undefined) statements.push(makeStatement({ kind: "return", value: liftNode(result) }))
  return block(statements)
}
