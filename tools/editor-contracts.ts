export type HoverProbe = {
  id: string
  method: "hover"
  anchor: string
  offset: number
  require: string[]
  once?: string[]
  maxLength: number
}

export type SignatureProbe = {
  id: string
  method: "signatureHelp"
  anchor: string
  offset: number
  require: string[]
  activeParameter: number
}

export type CompletionProbe = {
  id: string
  method: "completion"
  anchor: string
  offset: number
  require: string[]
}

export type Probe = HoverProbe | SignatureProbe | CompletionProbe

export const editorFile = "tests/editor-contract.ts"

export const probes: Probe[] = [
  { id: "saved-id", method: "hover", anchor: "const savedId", offset: 9, require: ["$.Ref<Id, \"const\">"], maxLength: 250 },
  { id: "saved-tree", method: "hover", anchor: "const savedTree", offset: 9, require: ["$.Ref<Tree, \"const\">"], maxLength: 250 },
  {
    id: "fresh-literal",
    method: "hover",
    anchor: "const fresh",
    offset: 8,
    require: ["$.Ref<\"draft\", \"fresh\">"],
    maxLength: 250,
  },
  {
    id: "union-state",
    method: "hover",
    anchor: "const status",
    offset: 8,
    require: ["\"draft\"", "\"done\"", "\"let\"", "\"typed\""],
    maxLength: 250,
  },
  {
    id: "object-binding",
    method: "hover",
    anchor: "const row =",
    offset: 8,
    require: ["$.Ref<{", "label: string", "count: number", "\"object\""],
    maxLength: 400,
  },
  { id: "tree-children", method: "hover", anchor: "const children =", offset: 9, require: ["$.Expr<Tree[], \"writable\">"], maxLength: 250 },
  { id: "primitive-call", method: "hover", anchor: "const uppercase =", offset: 9, require: ["$.Expr<string"], maxLength: 250 },
  { id: "tree-members", method: "completion", anchor: "savedTree.children", offset: 10, require: ["children", "value"] },
  { id: "string-members", method: "completion", anchor: "row.label.toUpperCase", offset: 10, require: ["toUpperCase", "length"] },
  { id: "call-result", method: "hover", anchor: "const result", offset: 8, require: ["$.Ref<number, \"const\">"], maxLength: 250 },
  { id: "generic-call", method: "hover", anchor: "const same", offset: 8, require: ["$.Ref<number,"], maxLength: 250 },
  {
    id: "named-result",
    method: "hover",
    anchor: "const outcome",
    offset: 8,
    require: ["$.Ref<{", "}, \"named\">"],
    once: ["ok: true", "value: string", "ok: false", "error: number"],
    maxLength: 200,
  },
  {
    id: "object-denotation",
    method: "hover",
    anchor: "type RowValue",
    offset: 8,
    require: ["label: string", "count: number"],
    maxLength: 250,
  },
  { id: "recursive-denotation", method: "hover", anchor: "const treeValue", offset: 9, require: ["Tree"], maxLength: 250 },
  {
    id: "tree-call-signature",
    method: "signatureHelp",
    anchor: "takeTree(savedTree)",
    offset: 10,
    require: ["Tree", "number"],
    activeParameter: 0,
  },
  { id: "expression-members", method: "completion", anchor: "$.add(", offset: 2, require: ["add", "prop", "instantiate"] },
  { id: "program-members", method: "completion", anchor: "editorProgram.result.row", offset: 14, require: ["result", "statements"] },
  { id: "contextual-object", method: "completion", anchor: "RowValue = { label: \"draft\"", offset: 13, require: ["label"] },
  { id: "contextual-state", method: "completion", anchor: "status> = \"done\"", offset: 11, require: ["draft", "done"] },
]
