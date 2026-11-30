import type { Capability, Descriptor } from "./capability.ts"
import type {
  CallArguments,
  CallExpr,
  CallMetadata,
  Denotes as NodeDenotes,
  Expr as ExprNode,
  ExternalExpr,
  GenericSignature,
  Index,
  Indexed,
  Lift,
  LiftValue,
  LiteralExpr,
  Metadata,
  Projected,
  Prop,
  PropMetadata,
  PropWriteType,
  Ref as RefNode,
} from "./expr.ts"
import { makeNode } from "./node.ts"
import { Literal } from "./types/index.ts"
import { type DeclaredKeys, type PropResult, typed } from "./typing.ts"

const NODE = Symbol("ts-macros.expression")

export interface Handle<out N extends ExprNode = ExprNode> {
  readonly [NODE]: N
}

/** A callback invoked by stage 1 must not itself be a stage-2 function. */
export type Callback<F> = F & { readonly [NODE]?: never }

export type NodeOf<E extends Handle> = E[typeof NODE]
export type Denotes<E extends Handle> = NodeDenotes<NodeOf<E>>

/** The plain IR node for an expression, including before a program is built. */
export const nodeOf = <E extends Handle>(expr: E): NodeOf<E> => expr[NODE]

export const isHandle = (value: unknown): value is Handle => typeof value === "function" && (value as Partial<Handle>)[NODE] !== undefined

// TypeScript supplies these members implicitly on stage-1 objects and functions.
// Project them explicitly so their reads and calls still denote stage 2.
// oxlint-disable-next-line typescript/no-wrapper-object-types, typescript/no-unsafe-function-type -- These are the built-in member declarations.
type Inherited<A> = [A] extends [(...args: any[]) => any] ? Function & Object : Object

type IntegerKey<K extends string | number> =
    `${K}` extends `-${string}` ? never
  : `${K}` extends `${bigint}` & `${infer N extends number}` ?
      `${N}` extends `${K}` ? N
    : never
  : never

type Position<A, T extends Metadata, K extends keyof A & (string | number), I extends number> = [A] extends [readonly unknown[]]
  ? Indexed<A, T, I, Literal<I>>
  : Projection<PropResult<A, K>, PropWriteType<A, K>, PropMetadata<T, A, K>, "index">

type Member<A, T extends Metadata, K extends keyof A & (string | number)> =
    K extends number | `${number}` ?
      [IntegerKey<K>] extends [never] ? Projected<A, T, K>
    : Position<A, T, K, IntegerKey<K>>
  : Projected<A, T, K>

type Members<A, T extends Metadata> =
  & {
    readonly [K in Exclude<Extract<DeclaredKeys<A>, string | number>, "then">]: Member<A, T, Extract<K, keyof A & (string | number)>>
  }
  & {
    readonly [K in Exclude<Extract<keyof Inherited<A>, string>, keyof A> as [A] extends [{}] ? K : never]: Projected<Inherited<A>, T, K>
  }

type Callable<A, T extends Metadata> = [A] extends [(...args: infer P) => infer R]
  ? <const Args extends readonly unknown[] = []>(...args: CallArguments<P, Args>) => Expr<R, "call" | Capability<CallMetadata<T>>>
  : unknown

// TypeScript implicitly offers Object.prototype on every object-shaped handle.
// The private declarations remove those names from lookup on the union, while
// its empty alternative still accepts any expression with this denotation.
declare class NoObjectMembers {
  private ["constructor"]: never
  private toString: never
  private toLocaleString: never
  private valueOf: never
  private hasOwnProperty: never
  private isPrototypeOf: never
  private propertyIsEnumerable: never
}
type NoMembers = {} | NoObjectMembers

type Operations<A, T extends Metadata> =
    [A] extends [never] ? NoMembers
  : null extends A ? NoMembers
  : undefined extends A ? NoMembers
  : [A] extends [GenericSignature] ? NoMembers
  : Members<A, T> & Callable<A, T>

type WriteValue<A, Tags> =
    "readonly" extends Tags ? never
  : "defined" extends Tags ? Exclude<A, undefined>
  : [Extract<Tags, ["write", unknown]>] extends [never] ? A
  : Extract<Tags, ["write", unknown]>[1]

type ExpressionNode<A, Tags, T extends Metadata = Descriptor<A, Tags>> =
    "call" extends Tags ? CallExpr<ExprNode[], A, T>
  : "external" extends Tags ? ExternalExpr<A, T>
  : "index" extends Tags ? Index<A, WriteValue<A, Tags>, T>
  : "writable" extends Tags ? Prop<A, WriteValue<A, Tags>, T>
  : "readonly" extends Tags ? Prop<A, never, T>
  : ExprNode<A, T>

/** An authoring expression denoting A. Its string properties belong to stage 2. */
export type Expr<A = unknown, Tags = never> = Handle<ExpressionNode<A, Tags>> & NoInfer<Operations<A, Descriptor<A, Tags>>>

export type Expression<N extends ExprNode> = Handle<N> & NoInfer<Operations<NodeDenotes<N>, N["type"]>>

type WriteTags<A, W> =
    [W] extends [never] ? "readonly"
  : [A] extends [W] ? "writable"
  : [Exclude<A, undefined>] extends [W] ? "writable" | "defined"
  : "writable" | ["write", W]

export type Projection<A, W, T, Kind extends "prop" | "index" = "prop"> = WriteTags<A, W> extends infer Write
  ? Expr<A, Write | Exclude<Kind, "prop"> | Capability<T>>
  : never

type RefParams<A> = [A] extends [GenericSignature<any, any, infer Params>] ? Params : []

/** A stage-2 binding. Only a generic function binding has type parameters. */
export type Ref<A = unknown, Tags = "const"> =
  & Handle<
    RefNode<
      A,
      "let" extends Tags ? true : false,
      "fresh" extends Tags ? true : false,
      "generic" extends Tags ? RefParams<A> : [],
      Descriptor<A, Tags>
    >
  >
  & NoInfer<Operations<A, Descriptor<A, Tags>>>

const inspect = Symbol.for("nodejs.util.inspect.custom")

// Node's inspector also looks up its hook on the target. Inherit it so the
// target has no own keys and every string key is free for stage 2.
export function wrap<N extends ExprNode>(node: N): Expression<N> {
  const target = () => {}
  Reflect.deleteProperty(target, "length")
  Reflect.deleteProperty(target, "name")
  const describe = () => `Expr(${node.kind})`
  Object.setPrototypeOf(target, { [inspect]: describe })
  Object.preventExtensions(target)
  return new Proxy(target, {
    get(_, key) {
      if (key === NODE) return node
      if (key === inspect) return describe
      if (key === Symbol.toPrimitive) {
        return () => {
          throw new TypeError("Cannot coerce a stage-2 expression in stage 1. Use a staged operator or $.template.")
        }
      }
      if (typeof key === "symbol" || key === "then") return undefined
      const i = Number(key)
      if (/^(0|[1-9]\d*)$/.test(key) && String(i) === key) {
        return wrap(typed({ kind: "index", object: node, index: liftNode(i) }))
      }
      return wrap(typed({ kind: "prop", object: node, key }))
    },
    apply(_, _receiver, args) {
      return wrap(typed({ kind: "call", callee: node, args: args.map(liftNode) }))
    },
    set() {
      throw new TypeError("Cannot mutate a stage-2 expression in stage 1. Use yield* $.assign(target, value).")
    },
  }) as unknown as Expression<N>
}

const isLiftValue = (value: unknown): value is LiftValue =>
  value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean"

const literalExpr = <const Value extends LiftValue>(value: Value): LiteralExpr<Value> => {
  if (typeof value === "number" && !globalThis.Number.isFinite(value)) {
    throw new Error(`expression number must be finite, got ${globalThis.String(value)}`)
  }
  return makeNode({ kind: "literal", value, type: Literal(value) }) as LiteralExpr<Value>
}

const plainFields = <F extends { readonly [key: string]: unknown }>(fields: F): Array<readonly [string, unknown]> => {
  if (Object.getPrototypeOf(fields) !== Object.prototype) {
    throw new Error(`fields must be a plain object literal with Object.prototype`)
  }
  const descriptors = Object.getOwnPropertyDescriptors(fields)
  if (Reflect.ownKeys(descriptors).some((key) => typeof key === "symbol")) {
    throw new Error(`fields must not have symbol keys`)
  }
  const entries: Array<readonly [string, unknown]> = []
  for (const [key, descriptor] of Object.entries(descriptors)) {
    if (!descriptor.enumerable) throw new Error(`field "${key}" must be enumerable`)
    if (!("value" in descriptor)) throw new Error(`field "${key}" must be a data property, not an accessor`)
    entries.push([key, descriptor.value])
  }
  return entries
}

/** Lift at the authoring boundary. All children placed in the IR are plain nodes. */
export function liftNode<X>(x: X): Lift<X>
export function liftNode(x: unknown): ExprNode<any> {
  if (isHandle(x)) return nodeOf(x)
  if (isLiftValue(x)) return literalExpr(x)
  if (globalThis.Array.isArray(x)) return typed({ kind: "array", elements: x.map(liftNode) })
  if (x !== null && typeof x === "object") return objectNode(x as Record<string, unknown>)
  throw new Error(`cannot lift ${typeof x}`)
}

export const objectNode = (fields: Record<string, unknown>) => {
  const entries = plainFields(fields).map(([key, value]) => [key, liftNode(value)])
  return typed({ kind: "object", fields: globalThis.Object.fromEntries(entries) })
}
