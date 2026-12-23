import { cutHeader, cutMember, type CardMutability, type CardVisibility, type Draft, type Expected, type SourceFile } from "./cut"
import { CardBuildError } from "./errors"
import { blankAssembly, blankSource, closingAt, squeeze } from "./source-text"

/**
 * Cards cut by matching brackets, for a project solc or Slither cannot process. Functions stay whole and modifier names
 * are read from the signature, but there is no state or call data, so the file must be marked `method: "text"`.
 * `typeSources` are files outside the scope, used only to turn parameter types into the ABI form card ids need.
 */
export const textCards = (sources: readonly SourceFile[], typeSources: readonly Buffer[] = []): { drafts: Draft[]; expected: Expected; unresolvedTypes: string[] } => {
  const texts = new Map(sources.map((source) => [source, blankSource(source.raw)]))
  const types = abiTypes([...texts.values(), ...typeSources.map(blankSource)])
  const drafts: Draft[] = []
  const expected: Expected = { members: 0, interfaces: 0 }
  const cutSource = (source: SourceFile, text: string) => {
    for (const { name, isInterface, isAbstract, start, open, end } of contractsOf(text)) {
      const members = membersOf(text, open + 1, end - 1)
      drafts.push(cutHeader(source, name, { start, end }, { isInterface, memberStarts: members.map((member) => member.start) }))
      if (isInterface) { expected.interfaces++; continue }
      expected.members += blankAssembly(text.slice(open, end)).match(memberKeyword)?.length ?? 0
      const declared = new Set(members.flatMap((member) => /^modifier\s+([\w$]+)/.exec(text.slice(member.start, member.signatureEnd))?.[1] ?? []))
      for (const member of members) drafts.push(cutText(source, name, text.slice(member.start, member.signatureEnd), member, { declared, isAbstract }, types.convert))
    }
  }
  for (const [source, text] of texts) try {
    cutSource(source, text)
  } catch (error) {
    throw new CardBuildError(`${source.file} cannot be cut by text: ${(error as Error).message}`)
  }
  return { drafts, expected, unresolvedTypes: [...types.unresolved].sort() }
}

const memberKeyword = /\b(?:(?:function|modifier)\s+[A-Za-z_$]|constructor\s*\(|(?:receive|fallback)\s*\([^)]*\)\s*(?:external|payable|virtual|override)|function\s*\(\s*\)(?:[^;={()]|\([^()]*\))*\{)/g

const contractsOf = (text: string) => {
  const found: { name: string; isInterface: boolean; isAbstract: boolean; start: number; open: number; end: number }[] = []
  const pattern = /\b(?:abstract\s+contract|contract|library|interface)\s+([A-Za-z_$][\w$]*)[^{};]*\{/g
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    const open = pattern.lastIndex - 1
    const end = closingAt(text, open)
    found.push({ name: match[1], isInterface: match[0].startsWith("interface"), isAbstract: match[0].startsWith("abstract"), start: match.index, open, end })
    pattern.lastIndex = end
  }
  return found
}

/** Functions declared outside any contract; the shared schema has no card id for them. `text` is a blanked source. */
export const freeFunctions = (text: string) => {
  const outside = contractsOf(text).reduceRight((rest, { start, end }) => rest.slice(0, start) + rest.slice(end), text)
  return [...blankAssembly(outside).matchAll(/\bfunction\s+([\w$]+)/g)].map(([, name]) => name)
}

interface Member { start: number; signatureEnd: number; end: number }

const membersOf = (text: string, from: number, to: number): Member[] => {
  const members: Member[] = []
  let begin = from
  for (let i = from; i < to; i++) {
    if (text[i] === "(") { i = closingAt(text, i) - 1; continue }
    if (text[i] !== "{" && text[i] !== ";") continue
    const end = text[i] === "{" ? closingAt(text, i) : i + 1
    const lead = /^\s*/.exec(text.slice(begin, i))![0].length
    // A state variable of function type also starts with `function`, but has no name before its parenthesis.
    if (/^(?:(?:function|modifier)\s+[A-Za-z_$]|(?:constructor|receive|fallback)\s*\(|function\s*\([^)]*\)[^;=]*$)/.test(text.slice(begin + lead, i)) &&
        (text[i] === "{" || !/^function\s*\(/.test(text.slice(begin + lead, i))))
      members.push({ start: begin + lead, signatureEnd: i, end })
    begin = end
    i = end - 1
  }
  return members
}

const reserved = new Set(["external", "public", "internal", "private", "view", "pure", "payable", "virtual", "override", "returns", "constant"])

const cutText = (source: SourceFile, contract: string, signature: string, span: Member,
  { declared, isAbstract }: { declared: ReadonlySet<string>; isAbstract: boolean }, convert: (type: string) => string): Draft => {
  const head = /^(function|modifier|constructor|receive|fallback)\s*([\w$]*)\s*/.exec(signature)!
  const keyword = head[1]
  // `function () external` is the unnamed fallback of Solidity before 0.6.
  const name = head[2] || (keyword === "function" ? "fallback" : keyword)
  if (keyword === "modifier") return cutMember(source, contract, name, name, span, { kind: "modifier" })
  let rest = signature.slice(head[0].length)
  let parameters = ""
  if (rest.startsWith("(")) {
    const end = closingAt(rest, 0)
    parameters = rest.slice(1, end - 1)
    rest = rest.slice(end)
  }
  const words = [...rest.replace(/\b(?:returns|override)\s*\([^)]*\)/g, " ").matchAll(/([A-Za-z_$][\w$.]*)\s*(?:\((?:[^()]|\([^()]*\))*\))?/g)].map(([, word]) => word)
  const pick = <T extends string>(...options: T[]) => words.find((word): word is T => (options as string[]).includes(word))
  // A constructor names base contracts the same way; only a modifier this contract declares is certain there.
  const modifierNames = words.filter((word) => !reserved.has(word) && (keyword !== "constructor" || declared.has(word))).map((word) => word.split(".").at(-1)!)
  return cutMember(source, contract, name, `${name}(${splitList(parameters).map(convert).join(",")})`, span, {
    visibility: pick<CardVisibility>("external", "public", "internal", "private") ??
      (keyword === "receive" || keyword === "fallback" ? "external" : keyword === "constructor" && isAbstract ? "internal" : "public"),
    mutability: pick<CardMutability>("view", "pure", "payable") ?? "nonpayable",
    modifierNames, modifiers: [...new Set(modifierNames)].filter((word) => declared.has(word)).map((word) => `${source.file}:${contract}.${word}`),
  })
}

const splitList = (text: string) => {
  const parts: string[] = []
  let depth = 0
  let last = 0
  for (let i = 0; i < text.length; i++) {
    if ("([".includes(text[i])) depth++
    else if (")]".includes(text[i])) depth--
    else if (text[i] === "," && depth === 0) { parts.push(text.slice(last, i)); last = i + 1 }
  }
  return [...parts, text.slice(last)].map((part) => part.trim()).filter(Boolean)
}

/** Source types to the ABI form Slither prints, as far as declarations in the given files allow. */
const abiTypes = (texts: readonly string[]) => {
  const known = new Map<string, string | string[]>()
  // Two declarations of one name: the first is used, and the type is reported because it may be the wrong one.
  const ambiguous = new Set<string>()
  const learn = (pattern: RegExp, value: (match: RegExpMatchArray) => string | string[]) => {
    for (const text of texts) for (const match of text.matchAll(pattern)) {
      const found = value(match)
      const current = known.get(match[1])
      if (current === undefined) known.set(match[1], found)
      else if (squeeze(String(current)) !== squeeze(String(found))) ambiguous.add(match[1])
    }
  }
  learn(/\b(?:contract|interface)\s+([\w$]+)/g, () => "address")
  learn(/\benum\s+([\w$]+)/g, () => "uint8")
  learn(/\btype\s+([\w$]+)\s+is\s+([\w$]+)/g, (match) => match[2])
  learn(/\bstruct\s+([\w$]+)\s*\{([^}]*)\}/g, (match) => match[2].split(";").filter((field) => field.trim()))
  const unresolved = new Set<string>()
  const convert = (declaration: string, depth = 0): string => {
    const text = declaration.trim()
    if (/^(?:mapping|function)\b/.test(text)) return squeeze(text.slice(0, closingAt(text, text.indexOf("("))))
    const match = /^([\w$.]+)\s*((?:\[[^\]]*\]\s*)*)/.exec(text)
    if (!match) return squeeze(text)
    const [, written, suffix] = match
    if (/[A-Za-z_$]/.test(suffix)) unresolved.add(written + squeeze(suffix)) // array length given by a constant
    const base = ({ uint: "uint256", int: "int256", byte: "bytes1" } as Record<string, string>)[written] ?? written
    if (/^(?:u?int\d+|bytes\d*|address|bool|string)$/.test(base)) return base + squeeze(suffix)
    const found = known.get(written.split(".").at(-1)!)
    if (ambiguous.has(written.split(".").at(-1)!)) unresolved.add(written)
    if (found === undefined || depth > 6) { unresolved.add(written); return written + squeeze(suffix) }
    return (Array.isArray(found) ? `(${found.map((field) => convert(field, depth + 1)).join(",")})` : found) + squeeze(suffix)
  }
  return { convert: (type: string) => convert(type), unresolved }
}
