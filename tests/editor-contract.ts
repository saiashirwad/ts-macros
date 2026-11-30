import * as $ from "ts-macros"

type Id = string & { readonly __brand: "Id" }
type Tree = { value: number; children: Tree[] }

export const editorProgram = $.build(function*() {
  const savedId = yield* $.const("savedId", $.external<Id>("id"))
  const savedTree = yield* $.const("savedTree", $.external<Tree>("tree"))
  const fresh = yield* $.const("fresh", "draft")
  const status = yield* $.let("status", "draft", $.Union($.Literal("draft"), $.Literal("done")))
  yield* $.assign(status, "done")
  const row = yield* $.const("row", $.object({ label: "draft", count: 1 }))
  const children = savedTree.children
  const uppercase = row.label.toUpperCase()
  const takeTree = $.external<(value: Tree) => number>("takeTree")
  const result = yield* $.const("result", $.add(takeTree(savedTree), 1))
  const identity = $.arrow({
    typeParams: [$.TypeParam("T")],
    params: ({ T }) => [$.param("value", T)],
    returns: ({ T }) => T,
    body: ({ value }) => value,
  })
  const same = yield* $.const("same", $.instantiate(identity, $.Number)(7))
  const Result = yield* $.type("Result", {
    params: [$.TypeParam("T"), $.TypeParam("E")],
    body: ({ T, E }) => $.Union($.Object({ ok: $.Literal(true), value: T }), $.Object({ ok: $.Literal(false), error: E })),
  })
  const parse = yield* $.fn("parse", {
    params: [$.param("raw", $.String)],
    returns: Result($.String, $.Number),
    body: ({ raw }) => ({ ok: true, value: raw }),
  })
  const outcome = yield* $.const("outcome", parse("hello"))
  return { savedId, savedTree, fresh, status, row, children, uppercase, result, same, outcome }
})

export type RowValue = $.Denotes<typeof editorProgram.result.row>
export const rowValue: RowValue = { label: "draft", count: 1 }
export const treeValue: $.Denotes<typeof editorProgram.result.savedTree> = { value: 1, children: [] }
export const stateValue: $.Denotes<typeof editorProgram.result.status> = "done"
