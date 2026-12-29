import type { Card, CardsFile } from "@harness/protocol"

/** Tra card nhanh và các quan hệ B1 cần: hàm con (bao đóng `calls`), ai ghi/đọc biến state nào. Không gọi model. */
export interface CardIndex {
  readonly cards: readonly Card[]
  readonly byId: ReadonlyMap<string, Card>
  /** Biến state -> mã card ghi nó (theo `writesState` của chính card, không bao đóng). */
  readonly writers: ReadonlyMap<string, readonly string[]>
  readonly readers: ReadonlyMap<string, readonly string[]>
  readonly headerOf: (contract: string) => Card | undefined
}

export const buildCardIndex = (file: CardsFile): CardIndex => {
  const byId = new Map(file.cards.map((card) => [card.id, card]))
  const writers = new Map<string, string[]>()
  const readers = new Map<string, string[]>()
  const push = (map: Map<string, string[]>, key: string, id: string) => {
    const list = map.get(key) ?? []
    if (!list.includes(id)) list.push(id)
    map.set(key, list)
  }
  const headers = new Map<string, Card>()
  for (const card of file.cards) {
    if (card.kind === "header") headers.set(card.contract, card)
    for (const v of card.writesState) push(writers, v, card.id)
    for (const v of card.readsState) push(readers, v, card.id)
  }
  return { cards: file.cards, byId, writers, readers, headerOf: (contract) => headers.get(contract) }
}

/**
 * Các hàm trong phạm vi mà `rootId` gọi tới, theo thứ tự gặp (BFS), tối đa `depth` tầng, có chặn vòng lặp.
 * Không gồm chính `rootId`. Mã không có trong cards.json bị bỏ qua (Card đã kiểm; đây là phòng hờ).
 */
export const calleesOf = (index: CardIndex, rootId: string, depth: number): string[] => {
  const seen = new Set([rootId])
  const order: string[] = []
  let frontier = [rootId]
  for (let level = 0; level < depth && frontier.length > 0; level++) {
    const next: string[] = []
    for (const id of frontier) {
      for (const callee of index.byId.get(id)?.calls ?? []) {
        if (seen.has(callee) || !index.byId.has(callee)) continue
        seen.add(callee)
        order.push(callee)
        next.push(callee)
      }
    }
    frontier = next
  }
  return order
}

/** Số tầng tối đa khi tính "tác dụng theo bao đóng" (plan 4.1): đủ cho helper lồng helper, không quét cả repo. */
export const EffectDepth = 3

export interface TransitiveEffects {
  writes: string[]
  reads: string[]
  externalCalls: string[]
  payable: boolean
}

/** Ghi/đọc state và gọi ra ngoài của card cùng các hàm nội bộ nó gọi (tối đa `EffectDepth` tầng). */
export const transitiveEffects = (index: CardIndex, rootId: string, depth = EffectDepth): TransitiveEffects => {
  const ids = [rootId, ...calleesOf(index, rootId, depth)]
  const writes = new Set<string>()
  const reads = new Set<string>()
  const externalCalls = new Set<string>()
  for (const id of ids) {
    const card = index.byId.get(id)
    if (card === undefined) continue
    card.writesState.forEach((v) => writes.add(v))
    card.readsState.forEach((v) => reads.add(v))
    card.externalCalls.forEach((c) => externalCalls.add(c))
  }
  return {
    writes: [...writes],
    reads: [...reads],
    externalCalls: [...externalCalls],
    payable: index.byId.get(rootId)?.mutability === "payable",
  }
}

/** Code của card, mỗi dòng có số dòng thật ở đầu (`142| ...`), để model trả đúng số dòng. */
export const numberedCode = (card: Card): string =>
  card.code
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((line, i) => `${card.startLine + i}| ${line}`)
    .join("\n")

export const cardTokens = (card: Card): number => (card.tokenEstimate > 0 ? card.tokenEstimate : Math.ceil(card.code.length / 4))

/** Tên ngắn của hàm từ mã card: `src/A.sol:A.f(uint256)` -> `f`. */
export const memberName = (id: string): string => {
  const afterColon = id.slice(id.indexOf(":") + 1)
  const hash = afterColon.indexOf("#")
  if (hash !== -1) return afterColon.slice(hash)
  return afterColon.slice(afterColon.indexOf(".") + 1).replace(/\(.*$/, "")
}
