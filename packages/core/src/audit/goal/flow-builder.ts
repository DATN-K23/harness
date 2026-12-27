import type { GoalConfig } from "./goal-config"
import { type CardIndex, calleesOf, cardTokens, memberName } from "./card-index"
import type { EntryCandidate } from "./entry-selection"

/**
 * Khâu 1b của B1 (plan mục 4.5, Flow-Driven): dựng luồng xuyên contract hoặc qua biến state chung, chỉ bằng code.
 * Không dùng hop limit (sơ đồ modeling để màu đỏ): luồng dừng khi hết hàm trong phạm vi hoặc chạm `flowTokenCap`.
 */
export interface Flow {
  id: string
  kind: "call" | "shared_state"
  /** Theo thứ tự chạy; phần tử đầu là hàm đầu luồng (entryCardId của goal). */
  cardIds: string[]
  contracts: string[]
  /** Biến state mà luồng chạm (call: các biến bị ghi; shared_state: biến hàm trước ghi, hàm sau đọc). */
  stateVars: string[]
  moneyMove: boolean
  tokenEstimate: number
  /** Thứ hạng để chọn luồng (không dùng tên `score`, bị chặn R2). */
  weight: number
}

const MoneyMoveName = /\.(transfer|transferFrom|safeTransfer\w*|mint|burn|send|sendValue)$/

/**
 * Hàm trong phạm vi mà một lời gọi qua interface trỏ tới: `ILottery.claim` -> card `Lottery.claim` nếu có đúng một.
 * Chỉ khớp tên contract bỏ chữ `I` đầu, để không đoán bừa.
 */
export const resolveInterfaceCall = (index: CardIndex, call: string): string | undefined => {
  const dot = call.lastIndexOf(".")
  if (dot <= 0) return undefined
  const iface = call.slice(0, dot)
  const member = call.slice(dot + 1)
  const contract = /^I[A-Z]/.test(iface) ? iface.slice(1) : iface
  const hits = index.cards.filter((c) => c.kind === "function" && c.contract === contract && memberName(c.id) === member)
  return hits.length === 1 ? hits[0]!.id : undefined
}

const nextCalls = (index: CardIndex, id: string): string[] => {
  const card = index.byId.get(id)
  if (card === undefined) return []
  const viaInterface = card.externalCalls.map((c) => resolveInterfaceCall(index, c)).filter((x): x is string => x !== undefined)
  return [...card.calls.filter((c) => index.byId.has(c)), ...viaInterface]
}

/** Chuỗi gọi từ `entry` (BFS, chặn vòng lặp), dừng khi tổng token vượt `tokenCap`. */
export const callChain = (index: CardIndex, entry: string, tokenCap: number): string[] => {
  const chain = [entry]
  const seen = new Set(chain)
  let tokens = cardTokens(index.byId.get(entry)!)
  let frontier = [entry]
  while (frontier.length > 0) {
    const next: string[] = []
    for (const id of frontier) {
      for (const callee of nextCalls(index, id)) {
        if (seen.has(callee)) continue
        const cost = cardTokens(index.byId.get(callee)!)
        if (tokens + cost > tokenCap) return chain
        seen.add(callee)
        tokens += cost
        chain.push(callee)
        next.push(callee)
      }
    }
    frontier = next
  }
  return chain
}

const sumTokens = (index: CardIndex, ids: string[]) => ids.reduce((n, id) => n + cardTokens(index.byId.get(id)!), 0)
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export const buildFlows = (
  index: CardIndex,
  candidates: readonly EntryCandidate[],
  selected: readonly EntryCandidate[],
  config: GoalConfig,
): Flow[] => {
  if (!config.targeting.includes("flow") || config.maxFlows === 0) return []
  const flows: Omit<Flow, "id">[] = []

  for (const entry of candidates) {
    const chain = callChain(index, entry.cardId, config.flowTokenCap)
    const cards = chain.map((id) => index.byId.get(id)!)
    const contracts = [...new Set(cards.map((c) => c.contract))]
    const foreignWrites = cards.filter((c) => c.contract !== entry.contract).flatMap((c) => c.writesState)
    if (contracts.length < 2 || foreignWrites.length === 0) continue
    const stateVars = [...new Set(cards.flatMap((c) => c.writesState))].sort()
    const moneyMove = cards.some((c) => c.externalCalls.some((x) => MoneyMoveName.test(x)))
    flows.push({ kind: "call", cardIds: chain, contracts, stateVars, moneyMove, tokenEstimate: sumTokens(index, chain), weight: 0 })
  }

  const pairs = new Map<string, Omit<Flow, "id">>()
  for (const writer of candidates) {
    for (const reader of candidates) {
      if (writer.cardId === reader.cardId) continue
      const shared = writer.effects.writes.filter((v) => reader.effects.reads.includes(v)).sort()
      if (shared.length === 0) continue
      const key = [writer.cardId, reader.cardId].sort().join("|")
      const existing = pairs.get(key)
      if (existing !== undefined && existing.stateVars.length >= shared.length) continue
      const ids = [writer.cardId, reader.cardId]
      pairs.set(key, {
        kind: "shared_state",
        cardIds: ids,
        contracts: [...new Set([writer.contract, reader.contract])],
        stateVars: shared,
        moneyMove: [writer, reader].some((c) => c.effects.externalCalls.some((x) => MoneyMoveName.test(x))),
        tokenEstimate: sumTokens(index, ids),
        weight: 0,
      })
    }
  }
  flows.push(...pairs.values())

  // Bỏ luồng đã nằm gọn trong phần code mà một hàm điểm vào được chọn tự xem (chính nó + hàm con calleeDepth tầng).
  const ownViews = selected.map((e) => new Set([e.cardId, ...calleesOf(index, e.cardId, config.calleeDepth)]))
  const novel = flows.filter((f) => !ownViews.some((view) => f.cardIds.every((id) => view.has(id))))
  // Bỏ luồng gọi là tập con của luồng gọi khác.
  const minimal = novel.filter(
    (f) =>
      !novel.some(
        (g) => g !== f && g.kind === f.kind && g.cardIds.length > f.cardIds.length && f.cardIds.every((id) => g.cardIds.includes(id)),
      ),
  )
  return minimal
    .map((f) => ({ ...f, weight: 3 * f.contracts.length + f.stateVars.length + (f.moneyMove ? 2 : 0) }))
    .sort((a, b) => b.weight - a.weight || cmp(a.cardIds.join(","), b.cardIds.join(",")))
    .slice(0, config.maxFlows)
    .map((f, i) => ({ id: `FLOW-${String(i + 1).padStart(2, "0")}`, ...f }))
}
