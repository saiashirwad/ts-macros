// Stage 1 needs to know which operations can inspect a descriptor. Keep that
// evidence on the authoring handle. The IR still holds the original type node.
import type { GenericSignature, Metadata } from "./expr.ts"
import type * as Type from "./types/index.ts"

declare const Evidence: unique symbol
export type Evidence<C> = { readonly [Evidence]: C }

type LiteralValue = Type.Literal["value"]
type Scalar = Type.Primitive<"number" | "string" | "bigint" | "symbol" | "boolean" | "undefined" | "null" | "void"> | Type.Literal
type Indexed = Type.Array<any, boolean> | Type.Tuple
type Iterable = Indexed | Type.Primitive<"string"> | Type.Literal<string>
type SymbolicKind = Exclude<
  Type.AnyType["kind"],
  "object" | "primitive" | "literal" | "union" | "template-literal" | "intersection" | "tuple" | "array" | "function" | "type-ref" | "external"
>

type FieldCapability<F> =
    F extends Type.Field<infer T, any, infer Optional> ?
      true extends Optional ? "described"
    : Capability<T>
  : Capability<F>
type FieldsCapability<F> =
    string extends keyof F ? "object"
  : keyof F extends never ? "object"
  : { -readonly [K in keyof F]: FieldCapability<F[K]> } & {}

type Leaves<T> =
    T extends Evidence<unknown> ? T
  : T extends { kind: "union"; members: infer M extends Type.Type<any>[] } ? Leaves<M[number]>
  : T
type Uninspectable<T> =
    T extends Evidence<infer C> ? Extract<C, "named" | "symbolic">
  : T extends { kind: "external"; name: "Function"; args: [] } ? never
  : T extends { kind: "type-ref" | "external" } ? "named"
  : T extends { kind: SymbolicKind } ? "symbolic"
  : never
type NonRecord<T> = T extends Evidence<infer C> ? UnsupportedGuard<C, true>
  : Extract<T, { kind: "literal" | "function" | "array" | "tuple" | "template-literal" | "external" }>
type Positions<T> = T extends Type.Tuple<infer Items> ? ["tuple", ...{ [K in keyof Items]: Capability<Items[K]> }] : "array"

// Only indexed unions need information about individual positions. A guard
// inspects every member, and iteration over a union yields one joined type.
type UnionCapability<U> =
    "named" extends Uninspectable<U> ? "named"
  : "symbolic" extends Uninspectable<U> ? "symbolic"
  : [U] extends [Scalar] ? "typed"
  : [U] extends [Indexed] ? ["indexed", Positions<U>]
  : [U] extends [Iterable] ? "iterable"
  : [NonRecord<U>] extends [never] ? "described"
  : "value"

export type Capability<T> =
    undefined extends T ? never
  : T extends Evidence<infer C> ? C
  : T extends { kind: "primitive"; name: "unknown" } ? "typed"
  : T extends { kind: "primitive" } ? "scalar"
  : T extends { kind: "literal" } ? "literal"
  : T extends { kind: "object"; fields: infer F } ? FieldsCapability<F>
  : T extends { kind: "function"; return: infer R } ? () => Capability<R>
  : T extends { kind: "array"; element: infer E } ? ["array", Capability<E>]
  : T extends { kind: "tuple"; items: infer Items extends Type.Type<any>[] } ? ["tuple", ...{ [K in keyof Items]: Capability<Items[K]> }]
  : T extends { kind: "union"; members: infer M extends Type.Type<any>[] } ? UnionCapability<Leaves<M[number]>>
  : T extends { kind: "external"; name: "Function"; args: [] } ? "function"
  : T extends { kind: "type-ref" | "external" } ? "named"
  : T extends { kind: SymbolicKind } ? "symbolic"
  : T extends { kind: "template-literal" } ? "template"
  : "described"

export type UnsupportedGuard<C, ObjectOnly extends boolean> = Extract<
  C,
  | "named"
  | "symbolic"
  | (ObjectOnly extends true ? "literal" | "template" | "function" | "typed" | "iterable" | "value" | readonly unknown[] | (() => unknown) : never)
>

type Primitive<A> =
    Type.IsAny<A> extends true ? Type.Primitive
  : [A] extends [never] ? typeof Type.Never
  : unknown extends A ? Type.Primitive
  : A extends null ? typeof Type.Null
  : A extends undefined ? typeof Type.Undefined
  : A extends string ? typeof Type.String
  : A extends number ? typeof Type.Number
  : A extends boolean ? typeof Type.Boolean
  : A extends bigint ? typeof Type.BigInt
  : A extends symbol ? typeof Type.Symbol
  : A extends void ? typeof Type.Void
  : typeof Type.NonPrimitive

type Result<A> =
    A extends (...args: any[]) => infer R ? R
  : A extends GenericSignature<any, infer R, any> ? R
  : unknown

// Expose only the IR fields established by the capability. In particular an
// erased object can carry field evidence without claiming any field modifiers.
type Described<A, C> =
    C extends "scalar" ? Primitive<A>
  : C extends "literal" ? Type.Literal<unknown extends A ? LiteralValue : Extract<A, LiteralValue>>
  : C extends "described" ? Type.Type<A>
  : C extends "typed" ? Type.Type<A> & Evidence<C>
  : C extends "object" ? Type.Object
  : C extends () => infer R ? Type.Function<Type.Function["params"], Described<Result<A>, R>>
  : C extends ["array", unknown] ? Type.Array<Type.Type<any>, boolean> & Evidence<C>
  : C extends ["tuple", ...infer Items] ? Type.Tuple<{ [K in keyof Items]: Type.Type<any> }> & Evidence<C>
  : C extends ["indexed", unknown] | "iterable" | "value" ? Type.Union & Evidence<C>
  : C extends "template" ? Type.Template
  : C extends object ? Type.Object & Evidence<C>
  : Type.Type<A> & Evidence<C>

type Flags = "let" | "fresh" | "generic" | "call" | "external" | "writable" | "readonly" | "index" | "defined" | ["write", unknown] | "const"
export type Descriptor<A, Tags, C = Exclude<Tags, Flags>> =
    [C] extends [never] ?
      "fresh" extends Tags ? Described<A, "literal">
    : "external" extends Tags ? undefined
    : Metadata
  : "opaque" extends C ? Metadata
  : Described<A, C>

type IndexProof<C, I extends number, IC> =
    unknown extends C ? "opaque"
  : C extends ["array", unknown] | "array" ? "described"
  : C extends ["tuple", ...infer Items] ?
      [IC] extends [never] ? "opaque"
    : IC extends "literal" ? Items[I]
    : IC extends "scalar" | "typed" ?
        Type.IsAny<I> extends true ? "opaque"
      : [I] extends [never] ? "opaque"
      : "described"
    : "opaque"
  : C extends ["indexed", infer Member] ? IndexProof<Member, I, IC>
  : "opaque"

export type IndexCapability<C, I extends number, IC, Proof = IndexProof<C, I, IC>> =
    undefined extends Proof ? never
  : "opaque" extends Proof ? never
  : Proof

type ElementProof<C, A> =
    C extends ["array", infer E] ? E
  : C extends ["tuple", ...unknown[]] | ["indexed", unknown] | "iterable" ? "described"
  : Type.IsAny<A> extends true ? "opaque"
  : [A] extends [never] ? "opaque"
  : [A] extends [string] ?
      C extends "scalar" | "literal" ? "scalar"
    : C extends "typed" ? "described"
    : "opaque"
  : "opaque"

export type ElementCapability<C, A, Proof = ElementProof<C, A>> = "opaque" extends Proof ? never : Proof
