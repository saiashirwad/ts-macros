import { randomUUID } from "node:crypto"

const NodeBrand = Symbol.for("ts-macros.node")
const TypeBrand = Symbol.for("ts-macros.type")

declare const TypeId: unique symbol

export interface Node {
  readonly [NodeBrand]: true
  readonly kind: string
}

/**
 * A syntax node that denotes a type. `A` is the TypeScript type it stands for.
 * The brand is what tells it from a value node, so a walk of the program does
 * not enter annotations.
 */
export interface Type<A = unknown> extends Node {
  readonly [TypeBrand]: true
  readonly [TypeId]?: A
}

/** a statement that yields itself, so `yield* statement` appends it to the current block */
export interface Yieldable extends Node {
  [Symbol.iterator](): Generator<this, void, unknown>
}

const NodePrototype = { [NodeBrand]: true as const }
const TypePrototype = Object.assign(Object.create(NodePrototype), { [TypeBrand]: true as const })
const StatementPrototype = Object.assign(Object.create(NodePrototype), {
  *[Symbol.iterator]() {
    yield this
  },
})

const branded = (value: unknown, brand: symbol): boolean =>
  value !== null && typeof value === "object" && (value as { readonly [key: symbol]: unknown })[brand] === true

export const isNode = (value: unknown): value is Node => branded(value, NodeBrand)

export const isType = (value: unknown): value is Type => branded(value, TypeBrand)

export const makeNode = <A extends { readonly kind: string }>(value: A): A & Node => Object.assign(Object.create(NodePrototype), value)

export const makeStatement = <A extends { readonly kind: string }>(value: A): A & Yieldable => Object.assign(Object.create(StatementPrototype), value)

export const makeType = <A extends { readonly kind: string }>(value: A): A & Type<any> => Object.assign(Object.create(TypePrototype), value)

declare const BindingIdType: unique symbol

export type BindingId = string & { readonly [BindingIdType]: true }

export interface ValueBinding {
  readonly id: BindingId
  readonly nameHint: string
}

export const freshBindingId = (): BindingId => randomUUID() as BindingId

/** intersected with a parameter, a failed check (a non-empty tuple) makes every argument a type error */
export type Checked<Check extends unknown[]> = [Check] extends [[]] ? unknown : Check

declare const FailedCheckId: unique symbol

export type FailedCheck<Check extends unknown[] = unknown[]> =
  | { readonly failedCheck: typeof FailedCheckId; readonly [FailedCheckId]: Check }
  | undefined
