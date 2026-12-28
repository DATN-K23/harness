import type { Card } from "@harness/protocol"
import type { GoalConfig } from "./goal-config"
import { type CardIndex, memberName, transitiveEffects, type TransitiveEffects } from "./card-index"

/**
 * Khâu 1 của B1 (plan mục 4): chọn hàm điểm vào bằng code, không gọi model.
 * Function-Driven: lọc + xếp hạng theo điểm. Coverage-Driven: mỗi contract có ứng viên được ít nhất 1 chỗ trước.
 */
export interface EntryCandidate {
  cardId: string
  contract: string
  symbol: string
  /** Điểm xếp hạng (tên `score` bị chặn R2). */
  weight: number
  reasons: string[]
  adminOnly: boolean
  effects: TransitiveEffects
}

export interface EntryRejection {
  cardId: string
  reason: "not_function" | "not_entry_visibility" | "constructor_disabled" | "view_or_pure" | "excluded_path" | "no_effect"
}

export interface EntrySelection {
  selected: EntryCandidate[]
  /** Ứng viên hợp lệ nhưng không lọt trần `maxEntries`, theo thứ hạng. */
  overflow: EntryCandidate[]
  rejected: EntryRejection[]
  /** Contract có ứng viên mà không có hàm nào được chọn (Coverage-Driven hết chỗ). */
  uncoveredContracts: string[]
}

const ExcludedPath = /(^|\/)(test|tests|mock|mocks|script|scripts|interfaces?)\/|\.t\.sol$|(^|\/)Mock[^/]*\.sol$/i
const MoneyMove = /\b(transfer|transferFrom|safeTransfer\w*|mint|burn|send|sendValue)\s*\(|\.call\s*\{\s*value/
const MoneyMoveName = /\.(transfer|transferFrom|safeTransfer\w*|mint|burn|send|sendValue)$/
const Division = /[\w)\]]\s*\/\s*[\w(]|\bmulDiv\w*\s*\(/
const AdminModifier = /^only[A-Z_]|^only$|^auth$|^restricted$/
const AdminCheck = /msg\.sender\s*==\s*(owner|admin|governance)\b|\b_check(Owner|Role)\s*\(|\bhasRole\s*\(/

/** Bỏ comment để `//` và `/*` không bị hiểu là phép chia. */
export const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

const isConstructor = (card: Card) => memberName(card.id) === "constructor"
const isReceiveOrFallback = (card: Card) => ["receive", "fallback"].includes(memberName(card.id))

const reject = (card: Card, config: GoalConfig, index: CardIndex): EntryRejection["reason"] | undefined => {
  if (card.kind !== "function") return "not_function"
  if (ExcludedPath.test(card.file)) return "excluded_path"
  if (isConstructor(card)) {
    if (!config.includeConstructors) return "constructor_disabled"
  } else if (!isReceiveOrFallback(card) && card.visibility !== "public" && card.visibility !== "external") {
    return "not_entry_visibility"
  }
  if (card.mutability === "view" || card.mutability === "pure") return "view_or_pure"
  const effects = transitiveEffects(index, card.id)
  if (effects.writes.length === 0 && effects.externalCalls.length === 0 && !effects.payable) return "no_effect"
  return undefined
}

export const isAdminOnly = (card: Card) =>
  card.modifierNames.some((name) => AdminModifier.test(name)) || AdminCheck.test(stripComments(card.code))

const weigh = (
  card: Card,
  effects: TransitiveEffects,
  sharedWrites: boolean,
  config: GoalConfig,
): { weight: number; reasons: string[]; adminOnly: boolean } => {
  const reasons: string[] = []
  let weight = 0
  const add = (points: number, reason: string) => {
    weight += points
    reasons.push(`${points > 0 ? "+" : ""}${points} ${reason}`)
  }
  if (effects.writes.length > 0) add(Math.min(10, 2 * effects.writes.length), `ghi ${effects.writes.length} biến state`)
  const code = stripComments(card.code)
  if (MoneyMove.test(code) || effects.externalCalls.some((c) => MoneyMoveName.test(c))) add(4, "chuyển tiền/mint/burn")
  if (effects.payable) add(2, "payable")
  if (Division.test(code)) add(2, "có phép chia/tỉ lệ")
  if (sharedWrites) add(3, "ghi biến mà điểm vào khác cũng ghi")
  if (effects.externalCalls.length > 0) add(2, "gọi ra ngoài phạm vi")
  const adminOnly = isAdminOnly(card)
  if (adminOnly && config.deprioritizeAdminOnly) add(-4, "chỉ admin/role gọi được")
  return { weight, reasons, adminOnly }
}

const byRank = (a: EntryCandidate, b: EntryCandidate) => b.weight - a.weight || (a.cardId < b.cardId ? -1 : a.cardId > b.cardId ? 1 : 0)

export const selectEntries = (index: CardIndex, config: GoalConfig): EntrySelection => {
  const rejected: EntryRejection[] = []
  const valid: Array<{ card: Card; effects: TransitiveEffects }> = []
  for (const card of index.cards) {
    const reason = reject(card, config, index)
    if (reason === undefined) valid.push({ card, effects: transitiveEffects(index, card.id) })
    else if (card.kind === "function") rejected.push({ cardId: card.id, reason })
  }

  const writersByVar = new Map<string, number>()
  for (const { effects } of valid) for (const v of effects.writes) writersByVar.set(v, (writersByVar.get(v) ?? 0) + 1)

  const ranked = valid
    .map(({ card, effects }): EntryCandidate => {
      const shared = effects.writes.some((v) => (writersByVar.get(v) ?? 0) >= 2)
      const { weight, reasons, adminOnly } = weigh(card, effects, shared, config)
      return { cardId: card.id, contract: card.contract, symbol: card.symbol ?? card.id, weight, reasons, adminOnly, effects }
    })
    .sort(byRank)

  const chosen = new Set<string>()
  if (config.targeting.includes("coverage")) {
    const byContract = new Map<string, EntryCandidate[]>()
    for (const c of ranked) byContract.set(c.contract, [...(byContract.get(c.contract) ?? []), c])
    const contractWrites = (list: EntryCandidate[]) => new Set(list.flatMap((c) => c.effects.writes)).size
    const contracts = [...byContract.entries()].sort(
      ([a, la], [b, lb]) => contractWrites(lb) - contractWrites(la) || (a < b ? -1 : a > b ? 1 : 0),
    )
    for (const [, list] of contracts) {
      if (chosen.size >= config.maxEntries) break
      chosen.add(list[0]!.cardId)
    }
  }
  for (const c of ranked) {
    if (chosen.size >= config.maxEntries) break
    chosen.add(c.cardId)
  }

  const selected = ranked.filter((c) => chosen.has(c.cardId))
  const overflow = ranked.filter((c) => !chosen.has(c.cardId))
  const coveredContracts = new Set(selected.map((c) => c.contract))
  const uncoveredContracts = [...new Set(overflow.map((c) => c.contract))].filter((c) => !coveredContracts.has(c)).sort()
  return { selected, overflow, rejected, uncoveredContracts }
}
