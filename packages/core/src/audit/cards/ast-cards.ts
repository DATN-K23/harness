import { directRefs } from "./ast-refs"
import { cutHeader, cutMember, type CardMutability, type CardVisibility, type Draft, type Expected, type SourceFile } from "./cut"
import type { SlitherFact } from "./slither"
import type { AstNode, CompiledUnit } from "./solc"
import { squeeze } from "./source-text"

const spanOf = (node: AstNode) => {
  const [start, length] = node.src.split(":").map(Number)
  return { start, end: start + length }
}
interface Placed { file: string; node: AstNode; contract: string }
const placeKey = (file: string | undefined, start: number) => `${file}@${start}`

export interface CompiledProject { sources: readonly SourceFile[]; units: readonly CompiledUnit[]; facts: readonly SlitherFact[] }

const union = (...lists: readonly (readonly string[])[]) => [...new Set(lists.flat())].sort()
const isMember = (node: AstNode) => node.nodeType === "FunctionDefinition" || node.nodeType === "ModifierDefinition"
const nameOf = (node: AstNode) => node.name || (node.kind as string)

/**
 * Cards from the solc AST (boundaries, modifiers, inheritance) joined with Slither facts (signature, state, calls).
 * `calls` holds only functions that have a card here; everything else is named in `externalCalls`. All projects go in
 * together, because a contract may inherit from or call into another project of the same contest.
 */
export const astCards = (projects: readonly CompiledProject[]): { drafts: Draft[]; expected: Expected }[] => {
  const ids = new Map<string, string>()
  const heirs = new Map<string, Set<string>>()
  const collected = projects.map((project) => collect(project, ids, heirs))
  return collected.map((project) => cut(project, ids, heirs))
}

const collect = ({ sources, units, facts }: CompiledProject, ids: Map<string, string>, heirs: Map<string, Set<string>>) => {
  const byFile = new Map(sources.map((source) => [source.file, source]))
  const factAt = new Map(facts.map((fact) => [placeKey(fact.file, fact.start), fact]))
  const contracts = new Map<string, { source: SourceFile; node: AstNode; byId: Map<number, Placed> }>()
  for (const unit of units) {
    const byId = new Map<number, Placed>()
    for (const [file, { ast }] of Object.entries(unit.sources)) for (const contract of ast.nodes ?? []) if (contract.nodeType === "ContractDefinition")
      for (const node of [contract, ...contract.nodes ?? []]) byId.set(node.id, { file, node, contract: contract.name! })
    for (const { file, node } of byId.values()) {
      const source = byFile.get(file)
      const key = `${file}:${node.name}`
      if (node.nodeType !== "ContractDefinition" || !source || contracts.has(key)) continue
      contracts.set(key, { source, node, byId })
      for (const id of node.linearizedBaseContracts as number[]) if (id !== node.id) {
        const base = byId.get(id)!
        const baseKey = `${base.file}:${base.node.name}`
        heirs.set(baseKey, (heirs.get(baseKey) ?? new Set()).add(node.name!))
      }
    }
  }

  const expected: Expected = { members: 0, interfaces: [...contracts.values()].filter(({ node }) => node.contractKind === "interface").length }
  for (const { source, node } of contracts.values()) if (node.contractKind !== "interface") for (const member of (node.nodes ?? []).filter(isMember)) {
    expected.members++
    const key = placeKey(source.file, spanOf(member).start)
    const fact = factAt.get(key)
    if (!fact) throw new Error(`Slither returned nothing for ${node.name}.${nameOf(member)} in ${source.file}`)
    ids.set(key, `${source.file}:${node.name}.${member.nodeType === "ModifierDefinition" ? member.name : squeeze(fact.signature)}`)
  }
  return { contracts, factAt, expected }
}

const cut = ({ contracts, factAt, expected }: ReturnType<typeof collect>, ids: ReadonlyMap<string, string>, heirs: ReadonlyMap<string, Set<string>>) => {
  const drafts: Draft[] = []
  for (const [key, { source, node, byId }] of contracts) {
    const contract = node.name!
    const members = (node.nodes ?? []).filter(isMember)
    const inheritedBy = [...heirs.get(key) ?? []].sort()
    drafts.push(cutHeader(source, contract, spanOf(node), {
      isInterface: node.contractKind === "interface", memberStarts: members.map((member) => spanOf(member).start), inheritedBy,
      state: (node.nodes ?? []).filter((child) => child.nodeType === "VariableDeclaration").map((child) => ({ name: `${contract}.${child.name}`, start: spanOf(child).start })),
    }))
    if (node.contractKind === "interface") continue
    for (const member of members) {
      const span = spanOf(member)
      const fact = factAt.get(placeKey(source.file, span.start))!
      const called = fact.calls.map((call) => ({ id: ids.get(placeKey(call.file, call.start)), name: call.name }))
      const direct = directRefs(member.body)
      const stateNames = (found: ReadonlySet<number>) => [...found].flatMap((id) => {
        const at = byId.get(id)
        return at?.node.stateVariable && !at.node.constant ? [`${at.contract}.${at.node.name}`] : []
      })
      const writesState = union(fact.writes, stateNames(direct.written))
      const directCalls = [...direct.calls].flatMap((id) => {
        const at = byId.get(id)
        return at?.node.nodeType === "FunctionDefinition" ? ids.get(placeKey(at.file, spanOf(at.node).start)) ?? [] : []
      })
      const common = {
        readsState: union(fact.reads, stateNames(direct.used).filter((name) => !writesState.includes(name))), writesState, inheritedBy,
        calls: union(called.flatMap(({ id }) => id ?? []), directCalls),
        externalCalls: [...new Set([...fact.external, ...called.flatMap(({ id, name }) => id ? [] : [name])])].sort(),
      }
      const id = ids.get(placeKey(source.file, span.start))!.slice(source.file.length + contract.length + 2)
      if (member.nodeType === "ModifierDefinition") {
        drafts.push({ ...cutMember(source, contract, member.name!, id, span, { kind: "modifier", ...common }), partial: fact.partial })
        continue
      }
      // The same list also names base constructors; those are contracts, not modifiers.
      const wraps = (member.modifiers as { modifierName: { referencedDeclaration: number } }[])
        .flatMap(({ modifierName }) => byId.get(modifierName.referencedDeclaration) ?? []).filter((found) => found.node.nodeType === "ModifierDefinition")
      drafts.push({ ...cutMember(source, contract, nameOf(member), id, span, {
        visibility: member.visibility as CardVisibility, mutability: member.stateMutability as CardMutability,
        modifierNames: wraps.map((found) => found.node.name!),
        modifiers: [...new Set(wraps.flatMap((found) => ids.get(placeKey(found.file, spanOf(found.node).start)) ?? []))], ...common,
      }), partial: fact.partial })
    }
  }
  return { drafts, expected }
}
