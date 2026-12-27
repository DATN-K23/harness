import { blankSource, lineAt, linesOf } from "./source-text"

export type CardVisibility = "external" | "public" | "internal" | "private"
export type CardMutability = "view" | "pure" | "payable" | "nonpayable"

/** A card before the shared checks, plus what the checks and warnings need. */
export interface DraftCard {
  id: string
  kind: "function" | "modifier" | "header"
  symbol?: string
  contract: string
  file: string
  startLine: number
  endLine: number
  code: string
  visibility?: CardVisibility
  mutability?: CardMutability
  modifiers?: string[]
  modifierNames?: string[]
  readsState?: string[]
  writesState?: string[]
  declaresState?: string[]
  calls?: string[]
  externalCalls?: string[]
  inheritedBy?: string[]
}
export interface Draft {
  card: DraftCard
  /** Byte offset of the declaration, the key Slither facts are joined on. */
  start: number
  isInterface?: boolean
  lateState?: string[]
  balanced?: boolean
  assembly?: boolean
  sstore?: boolean
  /** The state and call lists may be incomplete, see `SlitherFact.partial`. */
  partial?: boolean
}
export interface SourceFile { file: string; raw: Buffer; text: string }
/** What the source declares, to compare with what was cut. `members` leaves out interface functions. */
export interface Expected { members: number; interfaces: number }
export interface Span { start: number; end: number }

/** The contract from its first line to the line before its first function or modifier; an interface is kept whole. */
export const cutHeader = (source: SourceFile, contract: string, span: Span, options: {
  isInterface: boolean; memberStarts: readonly number[]; state?: readonly { name: string; start: number }[]; inheritedBy?: readonly string[]
}): Draft => {
  const startLine = lineAt(source.raw, span.start)
  const endLine = options.isInterface || options.memberStarts.length === 0
    ? lineAt(source.raw, span.end - 1)
    : Math.max(startLine, lineAt(source.raw, Math.min(...options.memberStarts)) - 1)
  const state = options.state ?? []
  return {
    start: span.start, isInterface: options.isInterface,
    lateState: state.filter(({ start }) => lineAt(source.raw, start) > endLine).map(({ name }) => name),
    card: {
      id: `${source.file}:${contract}#header`, kind: "header", contract, file: source.file, startLine, endLine,
      code: linesOf(source.text, startLine, endLine), declaresState: state.map(({ name }) => name), inheritedBy: [...options.inheritedBy ?? []].sort(),
    },
  }
}

/** One whole function or modifier. `idSuffix` is `name(types)` for a function and the bare name for a modifier. */
export const cutMember = (source: SourceFile, contract: string, name: string, idSuffix: string, span: Span, rest: Partial<DraftCard>): Draft => {
  const startLine = lineAt(source.raw, span.start)
  const endLine = lineAt(source.raw, span.end - 1)
  const body = blankSource(source.raw.subarray(span.start, span.end))
  return {
    start: span.start, balanced: body.split("{").length === body.split("}").length,
    assembly: /\bassembly\b/.test(body), sstore: /\bsstore\b/.test(body),
    card: {
      id: `${source.file}:${contract}.${idSuffix}`, kind: "function", symbol: `${contract}.${name}`, contract, file: source.file,
      startLine, endLine, code: linesOf(source.text, startLine, endLine), ...rest,
    },
  }
}
