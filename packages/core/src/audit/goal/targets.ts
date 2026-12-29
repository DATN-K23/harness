import type { Card } from "@harness/protocol"
import type { GoalConfig } from "./goal-config"
import { type CardIndex, calleesOf, cardTokens, transitiveEffects } from "./card-index"
import type { EntryCandidate } from "./entry-selection"
import type { Flow } from "./flow-builder"

/** Một đơn vị được tách bước + sinh goal: 1 hàm điểm vào (Function/Coverage) hoặc 1 luồng (Flow). */
export interface GoalTarget {
  id: string
  kind: "entry" | "flow"
  /** Hàm đầu: `entryCardId` của goal; bước neo trong khoảng dòng của card này. */
  entryCardId: string
  /** Card đưa code vào prompt tách bước, theo thứ tự (đầu là entry). */
  codeCardIds: string[]
  /** Thứ tự ưu tiên khi chia trần goal (0 = cao nhất). */
  rank: number
  contract: string
  reads: string[]
  writes: string[]
  externalCalls: string[]
  /** Card khác mà một bước được phép ghi vào `calls`. */
  allowedCalls: string[]
}

/** Hàm con đưa code vào prompt của 1 điểm vào: `calleeDepth` tầng, dừng khi chạm `calleeTokenCap`. */
const entryCodeCards = (index: CardIndex, entry: string, config: GoalConfig): string[] => {
  const out = [entry]
  let used = 0
  for (const id of calleesOf(index, entry, config.calleeDepth)) {
    const cost = cardTokens(index.byId.get(id)!)
    if (used + cost > config.calleeTokenCap) continue
    used += cost
    out.push(id)
  }
  return out
}

const effectsOf = (index: CardIndex, ids: string[]) => {
  const reads = new Set<string>()
  const writes = new Set<string>()
  const ext = new Set<string>()
  const calls = new Set<string>()
  for (const id of ids) {
    const fx = transitiveEffects(index, id)
    fx.reads.forEach((v) => reads.add(v))
    fx.writes.forEach((v) => writes.add(v))
    fx.externalCalls.forEach((v) => ext.add(v))
    calleesOf(index, id, 3).forEach((c) => calls.add(c))
  }
  ids.slice(1).forEach((id) => calls.add(id))
  return { reads: [...reads].sort(), writes: [...writes].sort(), externalCalls: [...ext].sort(), calls: [...calls] }
}

export const buildTargets = (index: CardIndex, entries: readonly EntryCandidate[], flows: readonly Flow[], config: GoalConfig): GoalTarget[] => {
  const targets: GoalTarget[] = []
  entries.forEach((entry, i) => {
    const codeCardIds = entryCodeCards(index, entry.cardId, config)
    const fx = effectsOf(index, [entry.cardId])
    targets.push({
      id: `E-${String(i + 1).padStart(2, "0")}`,
      kind: "entry",
      entryCardId: entry.cardId,
      codeCardIds,
      rank: i,
      contract: entry.contract,
      reads: fx.reads,
      writes: fx.writes,
      externalCalls: fx.externalCalls,
      allowedCalls: fx.calls,
    })
  })
  flows.forEach((flow, i) => {
    const fx = effectsOf(index, flow.cardIds)
    targets.push({
      id: flow.id,
      kind: "flow",
      entryCardId: flow.cardIds[0]!,
      codeCardIds: [...flow.cardIds],
      rank: entries.length + i,
      contract: index.byId.get(flow.cardIds[0]!)!.contract,
      reads: fx.reads,
      writes: fx.writes,
      externalCalls: fx.externalCalls,
      allowedCalls: fx.calls,
    })
  })
  return targets
}

/**
 * Danh sách card được phép làm focus (plan 6.1 mục 4): code của mục tiêu, hàm con 2 tầng, modifier, header, rồi các
 * hàm khác ghi cùng biến state. Theo thứ tự đó, cắt ở `neighborCap`.
 */
export const allowedFocusCards = (index: CardIndex, target: GoalTarget, config: GoalConfig): Card[] => {
  const ids: string[] = []
  const add = (id: string | undefined) => {
    if (id !== undefined && index.byId.has(id) && !ids.includes(id)) ids.push(id)
  }
  target.codeCardIds.forEach(add)
  target.codeCardIds.forEach((id) => calleesOf(index, id, 2).forEach(add))
  for (const id of [...ids]) index.byId.get(id)!.modifiers.forEach(add)
  for (const id of [...ids]) add(index.headerOf(index.byId.get(id)!.contract)?.id)
  for (const v of target.writes) (index.writers.get(v) ?? []).forEach(add)
  return ids.slice(0, config.neighborCap).map((id) => index.byId.get(id)!)
}
