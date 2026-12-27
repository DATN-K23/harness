import type { AstNode } from "./solc"

/** AST ids of the declarations a function body names directly. */
export interface DirectRefs { calls: Set<number>; used: Set<number>; written: Set<number> }

const child = (node: AstNode, key: string) => node[key] as AstNode | null | undefined
const refOf = (node: AstNode | null | undefined) => node?.referencedDeclaration as number | undefined
const isNode = (value: unknown): value is AstNode => typeof value === "object" && value !== null && "nodeType" in value

/** The variable at the start of `a.b[c].d`, or every one of them for a tuple. */
const basesOf = (node: AstNode | null | undefined): number[] => {
  if (!node) return []
  if (node.nodeType === "TupleExpression") return (node.components as (AstNode | null)[]).flatMap(basesOf)
  const inner = node.nodeType === "IndexAccess" ? child(node, "baseExpression") : node.nodeType === "MemberAccess" ? child(node, "expression") : undefined
  // `Base.total` is the variable itself: the name in front is a contract, not a value.
  return [...refOf(node) === undefined ? [] : [refOf(node)!], ...basesOf(inner)]
}

/**
 * What solc itself resolved. Slither looks names up again and can miss one, for example a state variable hidden by a local
 * of the same name, so these are added to its lists. Pointers and assembly are not followed here; Slither does the former.
 */
export const directRefs = (body: unknown): DirectRefs => {
  const refs: DirectRefs = { calls: new Set(), used: new Set(), written: new Set() }
  const write = (target: AstNode | null | undefined) => basesOf(target).forEach((id) => refs.written.add(id))
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit)
    if (!isNode(value)) return
    // A member of external function type is a getter called on another contract, not a read of this one's storage.
    const type = (value.typeDescriptions as { typeIdentifier?: string | null } | undefined)?.typeIdentifier ?? ""
    if (value.nodeType === "Identifier" || (value.nodeType === "MemberAccess" && !type.startsWith("t_function_external"))) {
      if (refOf(value) !== undefined) refs.used.add(refOf(value)!)
    } else if (value.nodeType === "Assignment") write(child(value, "leftHandSide"))
    else if (value.nodeType === "UnaryOperation" && ["++", "--", "delete"].includes(value.operator as string)) write(child(value, "subExpression"))
    else if (value.nodeType === "FunctionCall") {
      let callee = child(value, "expression")
      while (callee?.nodeType === "FunctionCallOptions") callee = child(callee, "expression")
      if (refOf(callee) !== undefined) refs.calls.add(refOf(callee)!)
      if (callee?.nodeType === "MemberAccess" && /^t_function_array(?:push|pop)/.test((callee.typeDescriptions as { typeIdentifier?: string }).typeIdentifier ?? "")) write(child(callee, "expression"))
    }
    Object.values(value).forEach(visit)
  }
  visit(body)
  return refs
}
