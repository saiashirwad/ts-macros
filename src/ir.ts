export type { Block } from "./block.ts"
export type { BindingBuilder, BindingDeclaration, BuiltFunction, FunctionBuilder, TypeBuilder, TypeDeclaration } from "./declaration.ts"
export type {
  AnyExpr,
  AnyParam,
  ArrayExpr,
  Arrow,
  Binary,
  BinaryOperator,
  CallExpr,
  Cond,
  Expr,
  ExternalExpr,
  GenericSignature,
  Index,
  Indexed,
  Instantiation,
  LiteralExpr,
  Metadata,
  ObjectExpr,
  ObjectExprFields,
  Param,
  Projected,
  Prop,
  Ref,
  TemplateExpr,
  Unary,
  UnaryOperator,
  UndefinedExpr,
} from "./expr.ts"
export type {
  AndRefinement,
  ArrayRefinement,
  EqRefinement,
  InRefinement,
  InstanceRefinement,
  NotNullishRefinement,
  PredicateRefinement,
  RefinedGuard,
  TypeofRefinement,
} from "./guard.ts"
export type { BindingId, ValueBinding } from "./node.ts"
export type { Program } from "./program.ts"
export { type Expression, type Handle, type NodeOf, nodeOf } from "./proxy.ts"
export { bindingNames, validateScopes } from "./scope.ts"
export type {
  AssignStatement,
  BreakStatement,
  ContinueStatement,
  ExprStatement,
  ForOfBuilder,
  ForOfStatement,
  GuardBuilder,
  IfBuilder,
  IfClause,
  IfStatement,
  ReturnStatement,
  Statement,
  ThrowStatement,
  WhileBuilder,
  WhileStatement,
} from "./statement.ts"
export { sameType } from "./types/algebra.ts"
export type { Generic, Inferred, Op, Type, Variable } from "./types/core.ts"
export { type AnyType, type Field, fieldOf, type Fields, type GenericType, type Primitive, type TypeRef } from "./types/nodes.ts"
export { annotations, children, typeChildren, type ValueNode, walk, walkType } from "./walk.ts"
