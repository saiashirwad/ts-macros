import type { Block } from "./block.ts"
import type { Capability, Descriptor } from "./capability.ts"
import {
  type AnyExpr,
  type AnyParams,
  type ArrayExpr,
  type CheckLiftable,
  type CheckParams,
  type ContextualValue,
  type Expr,
  type FnRef,
  type Lift,
  type Metadata,
  type ParamBindings,
  ref,
  type SignatureType,
} from "./expr.ts"
import { type Checked, type FailedCheck, freshBindingId, isType, makeStatement, makeType, type Node, type ValueBinding } from "./node.ts"
import { type Callback, type Handle, isHandle, liftNode, type Ref } from "./proxy.ts"
import type { NonLoopStatement, Phase, ReturnValue, Statement } from "./statement.ts"
import * as Type from "./types/index.ts"
import { bindingType, type ConstType, type IsFresh, isFresh, signatureType, type WidenFresh, type WidenReturn } from "./typing.ts"

export type BindingKind = "let" | "const"

export interface BindingDeclaration extends ValueBinding {
  readonly kind: "let-declaration" | "const-declaration"
  readonly expr?: Expr<any> | undefined
  readonly annotation?: Type.Type<any> | undefined
  readonly type?: Type.Type<any> | undefined
}

// These nodes retain their descriptor when used as initializers. A fresh ref
// can widen an entire object or array, including its literal fields.
type InferredMetadata<E, Kind extends BindingKind> =
    E extends Expr<any, Type.Type<any>> ?
      E extends { readonly kind: Kind extends "const" ? "literal" | "ref" : never } ? E["type"]
    : E extends { readonly kind: "literal"; readonly value: infer V } ?
        V extends number ? typeof Type.Number
      : V extends string ? typeof Type.String
      : V extends boolean ? typeof Type.Boolean
      : E["type"]
    : E extends { readonly kind: "external" | "prop" | "index" | "call" | "object" | "array" | "arrow" | "instantiation" } | {
      readonly kind: "ref"
      readonly fresh: false
    } ? E["type"]
    : E["type"] extends Type.Object ? Type.Object
    : E["type"] extends Type.Array<any, infer Readonly> ? Type.Array<Type.Type<any>, Readonly>
    : Type.Type<any>
  : Metadata

export class BindingBuilder<A = unknown, Tags = "let"> {
  readonly declaration: BindingDeclaration & { readonly type: Descriptor<A, Tags> }

  constructor(declaration: BindingDeclaration & { readonly type: Descriptor<A, Tags> }) {
    this.declaration = declaration
  }

  *[Symbol.iterator](): Generator<BindingDeclaration, Ref<A, Tags>, unknown> {
    const { annotation, expr, id, nameHint, kind, type } = this.declaration
    yield makeStatement(this.declaration)
    const fresh = kind === "const-declaration" && annotation === undefined && expr !== undefined && isFresh(expr)
    return ref(id, nameHint, type, kind === "let-declaration", fresh) as unknown as Ref<A, Tags>
  }
}

type CheckInit<Annotation, A> = [A] extends [Annotation] ? [] : ["the initializer", A, "is not assignable to the annotation", Annotation]
// A known non-array node needs neither a structural lift proof nor an empty-array check.
type NonArrayExpr = Expr & { readonly kind: Exclude<AnyExpr["kind"], "array"> }
type CheckUnannotated<N> = [N] extends [{ readonly kind: "array"; readonly elements: [] }] ? ["an empty-array initializer needs an annotation"] : []

const declare = (
  kind: BindingDeclaration["kind"],
  nameHint: string,
  expr: Expr<any> | undefined,
  annotation: Type.Type<any> | undefined,
): BindingBuilder<any, BindingKind> => {
  if (annotation === undefined && expr?.kind === "array" && (expr as ArrayExpr<any>).elements.length === 0) {
    throw new Error("an empty-array initializer needs an annotation")
  }
  return new BindingBuilder({
    kind,
    id: freshBindingId(),
    nameHint,
    expr,
    annotation,
    type: bindingType(kind, annotation, expr),
  })
}

function let_<T extends Type.Type<any>>(name: string, annotation: T): BindingBuilder<Type.TypeDenotes<T>, "let" | Capability<T>>
function let_<N extends NonArrayExpr>(name: string, init: Handle<N>): BindingBuilder<WidenFresh<N>, "let" | Capability<InferredMetadata<N, "let">>>
function let_<const E>(
  name: string,
  init: E,
  ..._check: [...CheckLiftable<E>, ...CheckUnannotated<Lift<E>>]
): BindingBuilder<WidenFresh<Lift<E>>, "let" | Capability<InferredMetadata<Lift<E>, "let">>>
function let_<T extends Type.Type<any>, const E>(
  name: string,
  init: E,
  annotation: T,
  ..._check: [...CheckLiftable<E>, ...CheckInit<Type.TypeDenotes<T>, ContextualValue<Lift<E>>>]
): BindingBuilder<Type.TypeDenotes<T>, "let" | Capability<T>>
function let_(name: string, initOrAnnotation: unknown, annotation?: unknown): Iterable<BindingDeclaration> {
  if (annotation === undefined && isType(initOrAnnotation)) return declare("let-declaration", name, undefined, initOrAnnotation)
  const expr = liftNode(initOrAnnotation)
  const note = annotation as Type.Type<any> | undefined
  return declare("let-declaration", name, expr, note)
}

type ConstTags<E, T = InferredMetadata<E, "const">> =
    IsFresh<E> extends true ? "fresh" | (undefined extends T ? "opaque" : Exclude<Capability<T>, "literal">)
  : undefined extends T ? "const"
  : Capability<T>

function const_<N extends NonArrayExpr>(
  name: string,
  init: Handle<N>,
): BindingBuilder<ConstType<N>, ConstTags<N>>
function const_<const E>(
  name: string,
  init: E,
  ..._check: [...CheckLiftable<E>, ...CheckUnannotated<Lift<E>>]
): BindingBuilder<ConstType<Lift<E>>, ConstTags<Lift<E>>>
function const_<T extends Type.Type<any>, const E>(
  name: string,
  init: E,
  annotation: T,
  ..._check: [...CheckLiftable<E>, ...CheckInit<Type.TypeDenotes<T>, ContextualValue<Lift<E>>>]
): BindingBuilder<Type.TypeDenotes<T>, Capability<T>>
function const_(name: string, init: unknown, annotation?: unknown): Iterable<BindingDeclaration> {
  return declare("const-declaration", name, liftNode(init), annotation as Type.Type<any> | undefined)
}

export type FunctionImpl<Params extends AnyParams> = (
  bindings: ParamBindings<Params>,
) => unknown

interface FunctionHead<Params extends AnyParams, Return, TypeParams extends Type.AnyTypeParams> extends ValueBinding, Node {
  readonly kind: "function-declaration"
  readonly typeParams: TypeParams
  readonly params: Params
  readonly returnType?: Type.Type<Return> | undefined
}

export interface PendingFunction<
  Params extends AnyParams = AnyParams,
  Return = unknown,
  TypeParams extends Type.AnyTypeParams = Type.AnyTypeParams,
> extends FunctionHead<Params, Return, TypeParams> {
  readonly phase: "pending"
  readonly impl: FunctionImpl<Params>
}

export interface BuiltFunction<
  Params extends AnyParams = AnyParams,
  Return = unknown,
  TypeParams extends Type.AnyTypeParams = Type.AnyTypeParams,
> extends FunctionHead<Params, Return, TypeParams> {
  readonly phase: "built"
  readonly body: Block<Statement<"built">>
  readonly type?: Type.Function | undefined
}

interface FunctionPhases<Params extends AnyParams, Return, TypeParams extends Type.AnyTypeParams> {
  readonly pending: PendingFunction<Params, Return, TypeParams>
  readonly built: BuiltFunction<Params, Return, TypeParams>
}

export type FunctionDeclaration<
  Params extends AnyParams = AnyParams,
  Return = unknown,
  TypeParams extends Type.AnyTypeParams = Type.AnyTypeParams,
  P extends Phase = Phase,
> = FunctionPhases<Params, Return, TypeParams>[P]

export class FunctionBuilder<
  Params extends AnyParams = [],
  Return = unknown,
  TypeParams extends Type.AnyTypeParams = [],
  Declared extends Metadata = Metadata,
> {
  readonly declaration: PendingFunction<Params, Return, TypeParams>

  constructor(declaration: PendingFunction<Params, Return, TypeParams>) {
    this.declaration = declaration
  }

  *[Symbol.iterator](): Generator<
    PendingFunction<Params, Return, TypeParams>,
    FnRef<Params, Return, TypeParams, SignatureType<Declared>>,
    unknown
  > {
    yield makeStatement(this.declaration)
    const { id, nameHint, params, returnType, typeParams } = this.declaration
    return ref(id, nameHint, signatureType(params, returnType), false, false, typeParams) as unknown as FnRef<
      Params,
      Return,
      TypeParams,
      SignatureType<Declared>
    >
  }
}

type AcceptsReturn<Value, Declared extends Type.Type<any> | undefined> =
    Declared extends undefined ? true
  : [Value] extends [Type.TypeDenotes<Exclude<Declared, undefined>>] ? true
  : false

type CheckEarlyReturns<Yields, Declared extends Type.Type<any> | undefined> = false extends
  AcceptsReturn<ContextualValue<ReturnValue<Yields>>, Declared>
  ? ["early returns", ContextualValue<ReturnValue<Yields>>, "do not satisfy the declared return type", Type.TypeDenotes<Exclude<Declared, undefined>>]
  : []

type NoFinalValue<Final> =
    Type.IsAny<Final> extends true ? false
  : [Final] extends [never] ? false
  : [Final] extends [void] ? true
  : false

export type ImplReturn<Declared extends Type.Type<any> | undefined, Final, Yields> =
    Declared extends undefined ?
      NoFinalValue<Final> extends true ? void
    : WidenReturn<Lift<Final> | ReturnValue<Yields>>
  : Type.TypeDenotes<Exclude<Declared, undefined>>

type FunctionBody<Args extends unknown[], Yields, Final> = Callback<
  | ((...args: Args) => Generator<Yields, Final, unknown>)
  | ((...args: Args) => Final & ([Final] extends [Generator] ? never : unknown))
>

export interface FnSpec<
  Params extends AnyParams,
  Declared extends Type.Type<any> | undefined,
  Yields extends NonLoopStatement,
  Final,
> {
  readonly params?: Params | undefined
  readonly returns?: Declared
  readonly body: FunctionBody<[bindings: ParamBindings<Params>], Yields, Final>
}

type CheckFinal<Final, Yields> =
    NoFinalValue<Final> extends true ?
      [ReturnValue<Yields>] extends [never] ? []
    : ["a function with value returns needs a final value"]
  : CheckLiftable<Final>

type CheckReturn<Final, Declared extends Type.Type<any> | undefined> = false extends
  AcceptsReturn<NoFinalValue<Final> extends true ? Final : ContextualValue<Lift<Final>>, Declared>
  ? ["the returned value", ContextualValue<Lift<Final>>, "is not assignable to", Type.TypeDenotes<Exclude<Declared, undefined>>]
  : []

type FirstFailedCheck<Checks extends unknown[][], Result> =
    Checks extends [unknown[], ...infer Rest extends unknown[][]] ?
      Checks[0] extends [] ? FirstFailedCheck<Rest, Result>
    : FailedCheck<Checks[0]>
  : Result

export type FnResult<
  Params extends AnyParams,
  Declared extends Type.Type<any> | undefined,
  TypeParams extends Type.AnyTypeParams,
  Yields,
  Final,
  Result = FunctionBuilder<Params, ImplReturn<Declared, Final, Yields>, TypeParams, Declared>,
> = FirstFailedCheck<[
  CheckFinal<Final, Yields>,
  CheckParams<Params>,
  Type.CheckTypeParamNames<TypeParams>,
  CheckEarlyReturns<Yields, Declared>,
  CheckReturn<Final, Declared>,
], Result>

export type CheckedFnSpec<
  Params extends AnyParams,
  Declared extends Type.Type<any> | undefined,
  Yields extends NonLoopStatement,
  Final,
> = FnSpec<Params, Declared, Yields, Final> & Checked<CheckParams<Params>>

export type ParamContext<Params extends Type.AnyTypeParams> = {
  readonly [P in Params[number] as P["name"]]: P
}

const typeParamBindings = <Params extends Type.AnyTypeParams>(params: Params): ParamContext<Params> =>
  Object.fromEntries(params.map((param) => [param.name, param])) as ParamContext<Params>

export interface GenericFnSpec<
  TypeParams extends Type.AnyTypeParams,
  Params extends AnyParams,
  Declared extends Type.Type<any> | undefined,
  Yields extends NonLoopStatement,
  Final,
> {
  readonly typeParams: TypeParams
  readonly params?: (types: ParamContext<TypeParams>) => Params
  readonly returns?: (types: ParamContext<TypeParams>) => Declared
  readonly body: FunctionBody<[bindings: ParamBindings<Params>, types: ParamContext<TypeParams>], Yields, Final>
}

export type AnyFnSpec =
  | FnSpec<AnyParams, Type.Type<any> | undefined, NonLoopStatement, any>
  | GenericFnSpec<Type.AnyTypeParams, AnyParams, Type.Type<any> | undefined, NonLoopStatement, any>

export const functionSpec = (spec: AnyFnSpec) => {
  if (isHandle(spec.body)) throw new TypeError("A function body runs in stage 1. Call the stage-2 function inside the body callback.")
  if ("typeParams" in spec) {
    const types = typeParamBindings(spec.typeParams)
    return {
      typeParams: spec.typeParams,
      params: spec.params?.(types) ?? [],
      returns: spec.returns?.(types),
      body: (bindings: ParamBindings<AnyParams>) => spec.body(bindings, types),
    }
  }
  return { typeParams: [], ...spec }
}

export function fn<
  const TypeParams extends Type.AnyTypeParams,
  const Params extends AnyParams = [],
  Declared extends Type.Type<any> | undefined = undefined,
  Yields extends NonLoopStatement = never,
  const Final = unknown,
>(
  name: string,
  spec: GenericFnSpec<TypeParams, Params, Declared, Yields, Final> & Checked<CheckParams<Params>> & Checked<Type.CheckTypeParamNames<TypeParams>>,
): FnResult<Params, Declared, TypeParams, Yields, Final>
export function fn<
  const Params extends AnyParams = [],
  Declared extends Type.Type<any> | undefined = undefined,
  Yields extends NonLoopStatement = never,
  const Final = unknown,
>(name: string, spec: CheckedFnSpec<Params, Declared, Yields, Final>): FnResult<Params, Declared, [], Yields, Final>
export function fn(name: string, input: AnyFnSpec): FunctionBuilder<any, any, any, any> | FailedCheck {
  const spec = functionSpec(input)
  return new FunctionBuilder(makeStatement({
    kind: "function-declaration" as const,
    phase: "pending" as const,
    id: freshBindingId(),
    nameHint: name,
    typeParams: spec.typeParams,
    params: spec.params ?? [],
    returnType: spec.returns,
    impl: spec.body,
  }))
}

export interface TypeDeclaration<Body = unknown, Params extends Type.AnyTypeParams = []> extends ValueBinding {
  readonly kind: "type-declaration"
  readonly params: Params
  readonly body: Type.Type<Body>
}

// A parameter list with unknown length can yield either form.
type DeclaredType<Params extends Type.AnyTypeParams, Body> =
  | ([] extends Params ? Type.TypeRef<Body> : never)
  | (Params extends [] ? never : Type.GenericType<Params, Body>)

export class TypeBuilder<Body = unknown, Params extends Type.AnyTypeParams = []> {
  readonly declaration: TypeDeclaration<Body, Params>

  constructor(declaration: TypeDeclaration<Body, Params>) {
    this.declaration = declaration
  }

  *[Symbol.iterator](): Generator<TypeDeclaration<Body, Params>, DeclaredType<Params, Body>, unknown> {
    yield makeStatement(this.declaration)
    const { id, nameHint, params } = this.declaration
    const reference = (...args: Type.Type<any>[]) => makeType({ kind: "type-ref" as const, id, nameHint, args })
    return (params.length === 0 ? reference() : reference) as DeclaredType<Params, Body>
  }
}

interface TypeAlias<Body, Params extends Type.AnyTypeParams> {
  readonly params: Params
  readonly body: (params: ParamContext<Params>) => Type.Type<Body>
}

function type_<Body>(name: string, body: Type.Type<Body>): TypeBuilder<Body, []>
function type_<Body, const Params extends Type.AnyTypeParams>(
  name: string,
  spec: TypeAlias<Body, Params> & Checked<Type.CheckTypeParamNames<Params>>,
): TypeBuilder<Body, Params>
function type_<Body, Params extends Type.AnyTypeParams>(name: string, bodyOrSpec: Type.Type<Body> | TypeAlias<Body, Params>) {
  if (isType(bodyOrSpec)) {
    return new TypeBuilder<Body>({ kind: "type-declaration", id: freshBindingId(), nameHint: name, params: [], body: bodyOrSpec })
  }
  if (typeof bodyOrSpec.body !== "function") throw new Error(`type "${name}" needs a type or a body callback`)
  const body = bodyOrSpec.body(typeParamBindings(bodyOrSpec.params))
  if (!isType(body)) throw new Error(`type "${name}" body must return a type`)
  return new TypeBuilder({
    kind: "type-declaration",
    id: freshBindingId(),
    nameHint: name,
    params: bodyOrSpec.params,
    body,
  })
}

export { const_ as const, let_ as let, type_ as type }
