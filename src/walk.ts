import type { Block } from "./block.ts"
import type * as Expr from "./expr.ts"
import type { Phase, Statement } from "./statement.ts"
import * as Type from "./types/index.ts"
import type { Unbuilt } from "./typing.ts"

export type ValueNode<P extends Phase = Phase> = Expr.AnyExpr<P> | Expr.AnyParam | Statement<P> | Block<Statement<P>>

export const absurd = (node: never): never => {
  throw new Error(`unhandled node kind "${(node as { readonly kind: string }).kind}"`)
}

export const children = (node: ValueNode): ReadonlyArray<ValueNode> => {
  const each = (...nodes: ReadonlyArray<Expr.Expr<any> | Block | undefined>): ValueNode[] =>
    nodes.filter((child) => child !== undefined) as ValueNode[]
  switch (node.kind) {
    case "literal":
    case "undefined":
    case "ref":
    case "external":
    case "param":
    case "type-declaration":
    case "break":
    case "continue":
      return []
    case "prop":
      return each(node.object)
    case "index":
      return each(node.object, node.index)
    case "object":
      return each(...Object.values(node.fields))
    case "array":
      return each(...node.elements)
    case "binary":
      return each(node.left, node.right)
    case "unary":
      return each(node.operand)
    case "template":
      return each(...node.exprs)
    case "cond":
      return each(node.condition, node.then, node.else)
    case "call":
      return each(node.callee, ...node.args)
    case "instantiation":
      return each(node.callee)
    case "arrow":
      return [...node.params, ...each(node.body)]
    case "block":
      return node.statements
    case "let-declaration":
    case "const-declaration":
      return each(node.expr)
    case "function-declaration":
      return node.phase === "built" ? [...node.params, node.body] : node.params
    case "return":
    case "throw":
      return each(node.value)
    case "expr-statement":
      return each(node.expr)
    case "assign":
      return each(node.target, node.value)
    case "if":
      return each(...node.clauses.flatMap((clause) => [clause.condition, clause.body]), node.else)
    case "while":
      return each(node.condition, node.body)
    case "for-of":
      return each(node.iterable, node.body)
    default:
      return absurd(node)
  }
}

/** the same composite expression with each child expression replaced; an arrow's body is a block, so it is kept */
export const withChildren = (node: Expr.Composite, f: (child: Expr.Expr<any>) => Expr.Expr<any>): Unbuilt<Expr.Composite> => {
  switch (node.kind) {
    case "prop":
      return { ...node, object: f(node.object) }
    case "index":
      return { ...node, object: f(node.object), index: f(node.index) }
    case "object":
      return { ...node, fields: Object.fromEntries(Object.entries(node.fields).map(([key, value]) => [key, f(value)])) }
    case "array":
      return { ...node, elements: node.elements.map(f) }
    case "binary":
      return { ...node, left: f(node.left), right: f(node.right) }
    case "unary":
      return { ...node, operand: f(node.operand) }
    case "template":
      return { ...node, exprs: node.exprs.map(f) }
    case "cond":
      return { ...node, condition: f(node.condition), then: f(node.then), else: f(node.else) }
    case "call":
      return { ...node, callee: f(node.callee), args: node.args.map(f) }
    case "instantiation":
      return { ...node, callee: f(node.callee) as typeof node.callee }
    case "arrow":
      return node
    default:
      return absurd(node)
  }
}

export const walk = (root: ValueNode | ReadonlyArray<ValueNode>, visit: (node: ValueNode) => void): void => {
  const go = (node: ValueNode): void => {
    visit(node)
    children(node).forEach(go)
  }
  if (Array.isArray(root)) root.forEach(go)
  else go(root as ValueNode)
}

export const annotations = (node: ValueNode): ReadonlyArray<Type.Type<any>> => {
  switch (node.kind) {
    case "let-declaration":
    case "const-declaration":
      return node.annotation === undefined ? [] : [node.annotation]
    case "param":
      return [node.type]
    case "function-declaration":
    case "arrow":
      return node.returnType === undefined ? node.typeParams : [...node.typeParams, node.returnType]
    case "type-declaration":
      return [...node.params, node.body]
    case "instantiation":
      return node.typeArgs
    default:
      return []
  }
}

export const typeChildren = (type: Type.Type<any>): ReadonlyArray<Type.Type<any>> => {
  const node = type as Type.AnyType
  switch (node.kind) {
    case "primitive":
    case "literal":
    case "infer-var":
      return []
    case "param":
      return node.extends === undefined ? [] : [node.extends]
    case "template-literal":
      return node.exprs
    case "object":
      return Object.values(node.fields).map((field) => Type.fieldOf(field).type)
    case "union":
    case "intersection":
      return node.members
    case "array":
      return [node.element]
    case "tuple":
      return node.items
    case "function":
      return [...node.params.map((item, index) => Type.functionParam(item, index).type), node.return]
    case "indexed-access":
      return [node.object, node.key]
    case "keyof":
      return [node.operand]
    case "logical":
      return [node.left, node.right]
    case "conditional":
      return [node.check, node.extends, node.then, node.else]
    case "mapped":
      return [node.source, node.body]
    case "type-ref":
    case "external":
      return node.args
    default:
      return absurd(node)
  }
}

/** Parameter references whose binder lies outside this type. */
export function* freeTypeParams(type: Type.Type<any>): Generator<Type.AnyTypeParam> {
  const node = type as Type.AnyType
  if (node.kind === "param") {
    yield node
  } else if (node.kind === "mapped") {
    yield* freeTypeParams(node.source)
    for (const param of freeTypeParams(node.body)) if (param.name !== node.key) yield param
  } else if (node.kind === "conditional") {
    yield* freeTypeParams(node.check)
    yield* freeTypeParams(node.extends)
    const names = new Set(Type.inferredParams(node.extends).map((param) => param.name))
    for (const param of freeTypeParams(node.then)) if (!names.has(param.name)) yield param
    yield* freeTypeParams(node.else)
  } else {
    for (const child of typeChildren(node)) yield* freeTypeParams(child)
  }
}

export const walkType = (root: Type.Type<any>, visit: (node: Type.AnyType) => void): void => {
  visit(root as Type.AnyType)
  typeChildren(root).forEach((child) => walkType(child, visit))
}
