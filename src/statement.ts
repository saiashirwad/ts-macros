import { type Block, type Body, drain, type LoopBody, materializeVoid } from "./block.ts"
import type { BindingDeclaration, FunctionDeclaration, TypeDeclaration } from "./declaration.ts"
import * as Decl from "./declaration.ts"
import {
  type AnyExpr,
  type CheckBoolean,
  type CheckContextual,
  type CheckLiftable,
  type Denotes,
  type Expr,
  type Index,
  type IndexWriteType,
  type Lift,
  lift,
  not,
  type Prop,
  type Ref,
  ref,
  type Value,
} from "./expr.ts"
import { type CheckComplement, type Complement, type Guard, initializeAlias } from "./guard.ts"
import { type BindingId, freshBindingId, makeStatement, type ValueBinding, type Yieldable } from "./node.ts"
import type { Equal, Type } from "./types/index.ts"
import { type ElementMetadata, type ElementOf, elementType, isFresh } from "./typing.ts"
import { walk } from "./walk.ts"

/**
 * Whether the functions in a statement tree have run. A function declaration
 * is "pending" until `build` runs its `impl`, and "built" once it has a
 * `body`; a program's statements are all built.
 */
export type Phase = "pending" | "built"

export type Statement<P extends Phase = Phase> =
  | BindingDeclaration
  | FunctionDeclaration<any, any, any, P>
  | TypeDeclaration<any, any>
  | ReturnStatement<any>
  | ThrowStatement
  | ExprStatement
  | BreakStatement
  | ContinueStatement
  | IfStatement<P>
  | WhileStatement<P>
  | ForOfStatement<P>
  | AssignStatement<any, any>

/** statements allowed outside a loop */
export type NonLoopStatement = Exclude<Statement, BreakStatement | ContinueStatement>

/** keeps the node type of what it returns: whether a return widens depends on the expression */
export interface ReturnStatement<E extends Expr<any> = Expr<any>> extends Yieldable {
  readonly kind: "return"
  readonly value: E
}

const return_ = <const E>(value: E, ..._check: CheckLiftable<E>): ReturnStatement<Lift<E>> =>
  makeStatement({ kind: "return", value: lift(value as never) as Lift<E> })

export interface ThrowStatement extends Yieldable {
  readonly kind: "throw"
  readonly value: Expr<any>
}

const throw_ = <const E>(value: E, ..._check: CheckLiftable<E>): ThrowStatement => makeStatement({ kind: "throw", value: lift(value as never) })

export interface ExprStatement extends Yieldable {
  readonly kind: "expr-statement"
  readonly expr: Expr<any>
}

const do_ = <const E>(expr: E, ..._check: CheckLiftable<E>): ExprStatement => makeStatement({ kind: "expr-statement", expr: lift(expr as never) })

/** what can be assigned to */
export type LValue =
  | Ref<any, true>
  | Prop<Expr<any>, string>
  | Index<Expr<readonly unknown[]>, Expr<number>>

type IsReadonly<O, K extends keyof O> = Equal<Pick<O, K>, { -readonly [P in K]: O[P] }> extends true ? false : true

// Required removes only the implicit undefined of an optional property;
// an explicitly declared undefined remains assignable. Keep receiver unions
// together for each key, then intersect writes through possible keys, just as
// TypeScript checks a union-key access on a union receiver.
type PropWriters<O, K extends keyof O> = K extends keyof O ? (value: Required<Pick<O, K>>[K]) => void : never
type PropWriteType<O, K extends keyof O> = PropWriters<O, K> extends (value: infer Value) => void ? Value : never

/** the value type accepted when writing a target, or `never` when it is readonly */
export type WriteType<T extends LValue> =
    T extends Prop<infer O, infer K> ? PropWriteType<Denotes<O>, K>
  : T extends Index<infer O, infer I> ?
      O extends Expr<any[]> ? IndexWriteType<Denotes<O>, I>
    : never
  : Denotes<T>

type CheckWritable<T extends LValue> =
    T extends Prop<infer O, infer K> ?
      IsReadonly<Denotes<O>, K> extends true ? ["cannot assign to a readonly target"]
    : []
  : [WriteType<T>] extends [never] ? ["cannot assign to a readonly target"]
  : []

export interface AssignStatement<T extends LValue = LValue, V extends Expr<any> = Expr<any>> extends Yieldable {
  readonly kind: "assign"
  readonly target: T
  readonly value: V
}

export const assign = <const T extends LValue, const V>(
  target: T,
  value: V,
  ..._check: [
    ...CheckLiftable<V>,
    ...CheckWritable<T>,
    ...CheckContextual<Lift<V>, WriteType<T>>,
  ]
): AssignStatement<T, Lift<V>> => makeStatement({ kind: "assign", target, value: lift(value as never) as Lift<V> })

export interface BreakStatement extends Yieldable {
  readonly kind: "break"
}

const break_ = (): BreakStatement => makeStatement({ kind: "break" })

export interface ContinueStatement extends Yieldable {
  readonly kind: "continue"
}

const continue_ = (): ContinueStatement => makeStatement({ kind: "continue" })

/** the expressions a body's yielded returns hand back */
export type ReturnValue<Y> = Y extends ReturnStatement<infer E> ? E : never

/** the early returns a nested body contributes to its enclosing function's return type */
export type PhantomReturns<B> =
    B extends (...args: any[]) => Generator<infer Y, any, any> ?
      [Extract<Y, ReturnStatement<any>>] extends [never] ? never
    : ReturnStatement<ReturnValue<Y>>
  : never

export interface IfClause<P extends Phase = Phase> {
  readonly condition: Expr<any>
  readonly body: Block<Statement<P>>
}

export interface IfStatement<P extends Phase = Phase> extends Yieldable {
  readonly kind: "if"
  readonly clauses: ReadonlyArray<IfClause<P>>
  readonly else?: Block<Statement<P>> | undefined
}

type Narrowed<A> = Ref<A, false> & { readonly type: Type<A> }
type BindingBody<A = any> = (binding: Narrowed<A>) => Generator<Statement, void, unknown>
type GeneratorYield<B> = B extends (...args: any[]) => Generator<infer Y, any, any> ? Y : never
type GuardedValue<G> = G extends Guard<infer A> ? A : never
type ElseArgs<G> =
    G extends Guard<any> ?
      CheckComplement<G> extends readonly [] ? [rest: Narrowed<Complement<G>>]
    : []
  : []

interface ConditionClause {
  readonly condition: Expr<boolean>
  readonly body: Body<void, Statement>
}

interface NarrowClause {
  readonly guard: Guard<any>
  readonly body: BindingBody
  readonly nameHint: string
}

type Clause = ConditionClause | NarrowClause

interface ElseClause {
  readonly body: (...args: any[]) => Generator<Statement, void, unknown>
  readonly nameHint: string
}

const subjectHint = (guard: Guard<any>): string => guard.subject.kind === "ref" ? (guard.subject as Ref<any>).nameHint : "narrowed"

function* saveSubject(guard: Guard<any>, preserveType = false): Generator<BindingDeclaration, Expr<any>, unknown> {
  if (preserveType) return yield* Decl.const("subject", initializeAlias(guard.subject.type, guard.subject, true))
  if (guard.subject.kind === "ref") return guard.subject
  return yield* (isFresh(guard.subject) ? Decl.const("subject", guard.subject, guard.subject.type) : Decl.const("subject", guard.subject))
}

function* alias<A>(nameHint: string, subject: Expr<any>, type: Type<A>, preserveType = false): Generator<BindingDeclaration, Narrowed<A>, unknown> {
  const id = freshBindingId()
  const expr = initializeAlias(type, subject, preserveType)
  yield makeStatement<BindingDeclaration>({ kind: "const-declaration", id, nameHint, expr, annotation: type, type })
  return ref(id, nameHint, type, false, false) as Narrowed<A>
}

const referencedBindings = (expression: Expr<any>): BindingId[] => {
  const ids: BindingId[] = []
  walk(expression as AnyExpr, (node) => {
    if (node.kind === "ref") ids.push(node.id)
  })
  return ids
}

const materializeElse = (otherwise: ElseClause, guard?: Guard<any>, subject?: Expr<any>): Block => {
  const type = guard?.complement
  if (subject === undefined || type === undefined) return materializeVoid(otherwise.body)

  // A callback can accept its alias via default or rest parameters, both of which have length zero.
  // Keep the declaration when a pending function may close over it.
  const { statements, result: binding } = drain(() => alias(otherwise.nameHint, subject, type, true))
  const body = materializeVoid(() => otherwise.body(binding))
  let used = false
  walk(body, (node) => {
    if ((node.kind === "ref" && node.id === binding.id) || (node.kind === "function-declaration" && node.phase === "pending")) used = true
  })
  if (used) body.statements.unshift(...statements)
  return body
}

function* materializeIf(
  clauses: readonly Clause[],
  otherwise?: ElseClause,
  tested = new Set<BindingId>(),
): Generator<BindingDeclaration | IfStatement, void, unknown> {
  const built: IfClause[] = []
  let last: { guard: Guard<any>; subject: Expr<any> } | undefined
  let rest: Block | undefined
  for (const [index, clause] of clauses.entries()) {
    if ("guard" in clause) {
      const { guard, body, nameHint } = clause
      // A prior test can narrow the same binding, even when it was a plain boolean condition.
      const preserveType = referencedBindings(guard.subject).some((id) => tested.has(id))
      if (index > 0 && (guard.subject.kind !== "ref" || preserveType)) {
        rest = materializeVoid(() => materializeIf(clauses.slice(index), otherwise, tested))
        break
      }
      const subject = yield* saveSubject(guard, preserveType)
      last = { guard, subject }
      built.push({
        condition: guard.test(subject),
        body: materializeVoid(function*() {
          yield* body(yield* alias(nameHint, subject, guard.type))
        }),
      })
    } else {
      last = undefined
      built.push({ condition: clause.condition, body: materializeVoid(clause.body) })
    }
    for (const id of referencedBindings(built[index]!.condition)) tested.add(id)
  }
  if (rest === undefined && otherwise !== undefined) rest = materializeElse(otherwise, last?.guard, last?.subject)
  const statement: IfStatement = makeStatement({ kind: "if", clauses: built, else: rest })
  yield statement
}

const clauseOf = (condition: Expr<boolean> | boolean | Guard<any>, body: BindingBody, nameHint?: string): Clause =>
  typeof condition === "object" && "subject" in condition
    ? { guard: condition, body, nameHint: nameHint ?? subjectHint(condition) }
    : { condition: lift(condition), body: body as Body<void, Statement> }

export class IfBuilder<Yields = never, G extends Guard<any> | undefined = undefined, Closed extends boolean = false> {
  declare readonly closed: Closed
  /** makes the yielded statement set invariant so loop-only branches cannot escape their loop */
  declare readonly exactly: (yields: Yields) => Yields
  private readonly clauses: readonly Clause[]
  private readonly otherwise: ElseClause | undefined

  constructor(clauses: readonly Clause[], otherwise?: ElseClause) {
    this.clauses = clauses
    this.otherwise = otherwise
  }

  elseIf<const Next extends Guard<any>, const B extends BindingBody<GuardedValue<Next>>>(
    this: IfBuilder<Yields, G, false>,
    guard: Next,
    body: B,
    nameHint?: string,
  ): IfBuilder<Yields | GeneratorYield<B>, Next>
  elseIf<const C, const B extends Body<void, Statement>>(
    this: IfBuilder<Yields, G, false>,
    condition: C,
    body: B,
    ...check: [...CheckLiftable<C>, ...CheckBoolean<C>]
  ): IfBuilder<Yields | GeneratorYield<B>>
  elseIf(condition: Expr<boolean> | boolean | Guard<any>, body: BindingBody, nameHint?: string): any {
    return new IfBuilder([...this.clauses, clauseOf(condition, body, nameHint)])
  }

  else<const B extends (...args: ElseArgs<G>) => Generator<Statement, void, unknown>>(
    this: IfBuilder<Yields, G, false>,
    body: B,
    ...nameHint: ElseArgs<G> extends [] ? [] : [nameHint?: string]
  ): IfBuilder<Yields | GeneratorYield<B>, undefined, true> {
    return new IfBuilder(this.clauses, { body, nameHint: nameHint[0] ?? "rest" })
  }

  *[Symbol.iterator](): Generator<BindingDeclaration | IfStatement | Yields, void, unknown> {
    yield* materializeIf(this.clauses, this.otherwise)
  }
}

function if_<const G extends Guard<any>, const B extends BindingBody<GuardedValue<G>>>(
  guard: G,
  body: B,
  nameHint?: string,
): IfBuilder<GeneratorYield<B>, G>
function if_<const C, const B extends Body<void, Statement>>(
  condition: C,
  body: B,
  ...check: [...CheckLiftable<C>, ...CheckBoolean<C>]
): IfBuilder<GeneratorYield<B>>
function if_(condition: Expr<boolean> | boolean | Guard<any>, body: BindingBody, nameHint?: string): any {
  return new IfBuilder([clauseOf(condition, body, nameHint)])
}

/** A guard clause exposes its failure body's yields just like an if builder. */
export class GuardBuilder<Out, Yields = never> {
  declare readonly exactly: (yields: Yields) => Yields
  readonly value: Guard<Out>
  readonly failure: Body<void, Statement>
  readonly nameHint: string

  constructor(value: Guard<Out>, failure: Body<void, Statement>, nameHint: string) {
    this.value = value
    this.failure = failure
    this.nameHint = nameHint
  }

  *[Symbol.iterator](): Generator<BindingDeclaration | IfStatement | Yields, Narrowed<Out>, unknown> {
    const value = this.value
    const subject = yield* saveSubject(value)
    const condition = value.test(subject)
    const body = materializeVoid(this.failure)
    const last = body.statements.at(-1)?.kind
    if (last !== "return" && last !== "throw" && last !== "break" && last !== "continue") {
      throw new Error("Stmt.guard failure body must end with return, throw, break, or continue")
    }
    const statement: IfStatement = makeStatement({ kind: "if", clauses: [{ condition: not(condition), body }] })
    yield statement
    return yield* alias(this.nameHint, subject, value.type)
  }
}

/** Exits on failure, then returns a fresh annotated const in the enclosing block. */
export const guard = <Out, const B extends Body<void, Statement>>(
  value: Guard<Out>,
  failure: B,
  nameHint: string = subjectHint(value),
): GuardBuilder<Out, GeneratorYield<B>> => new GuardBuilder(value, failure, nameHint)

export interface WhileStatement<P extends Phase = Phase> extends Yieldable {
  readonly kind: "while"
  readonly condition: Expr<any>
  readonly body: Block<Statement<P>>
}

interface WhileSpec {
  readonly condition: Expr<any>
  readonly body: LoopBody<void>
}

export class WhileBuilder<Yields = never> {
  /** a loop exposes only nested returns to its enclosing body */
  declare readonly yields: Yields
  readonly spec: WhileSpec

  constructor(spec: WhileSpec) {
    this.spec = spec
  }

  *[Symbol.iterator](): Generator<WhileStatement | Yields, void, unknown> {
    const statement: WhileStatement = makeStatement({
      kind: "while",
      condition: this.spec.condition,
      body: materializeVoid(this.spec.body),
    })
    yield statement
  }
}

const while_ = <const C, const B extends LoopBody<void>>(
  condition: C,
  body: B,
  ..._check: [...CheckLiftable<C>, ...CheckBoolean<C>]
): WhileBuilder<PhantomReturns<B>> => new WhileBuilder({ condition: lift(condition as never) as Expr<boolean>, body })

/** declares its loop variable, a fresh `const` per iteration */
export interface ForOfStatement<P extends Phase = Phase> extends ValueBinding, Yieldable {
  readonly kind: "for-of"
  readonly id: BindingId
  readonly nameHint: string
  readonly iterable: Expr<any>
  readonly body: Block<Statement<P>>
}

interface ForOfSpec {
  readonly nameHint: string
  readonly iterable: Expr<any>
  readonly body: (item: Ref<any, false>) => Generator<Statement, void, unknown>
}

export class ForOfBuilder<Yields = never> {
  /** a loop exposes only nested returns to its enclosing body */
  declare readonly yields: Yields
  readonly spec: ForOfSpec

  constructor(spec: ForOfSpec) {
    this.spec = spec
  }

  *[Symbol.iterator](): Generator<ForOfStatement | Yields, void, unknown> {
    const { nameHint, iterable, body } = this.spec
    const id = freshBindingId()
    const item = ref(id, nameHint, elementType(iterable.type), false, false)
    const statement: ForOfStatement = makeStatement({
      kind: "for-of",
      id,
      nameHint,
      iterable,
      body: materializeVoid(() => body(item)),
    })
    yield statement
  }
}

type CheckIterable<It> = Value<It> extends readonly unknown[] | string ? CheckLiftable<It> : ["cannot iterate", It]

export const forOf = <
  const Name extends string,
  const It,
  const B extends (
    item: Ref<ElementOf<Value<It>>, false> & { readonly type: ElementMetadata<Extract<Lift<It>, Expr<any>>["type"]> },
  ) => Generator<Statement, void, unknown>,
>(
  nameHint: Name,
  iterable: It,
  body: B,
  ..._check: CheckIterable<It>
): ForOfBuilder<PhantomReturns<B>> => new ForOfBuilder({ nameHint, iterable: lift(iterable as never), body: body as unknown as ForOfSpec["body"] })

export { break_ as break, continue_ as continue, do_ as do, if_ as if, return_ as return, throw_ as throw, while_ as while }
