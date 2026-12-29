import { describe, expect, test } from "bun:test"
import { buildCardIndex } from "../../../src/audit/goal/card-index"
import { resolveGoalConfig } from "../../../src/audit/goal/goal-config"
import { selectEntries, stripComments } from "../../../src/audit/goal/entry-selection"
import { VaultIds, vaultCards, vaultCardsFile } from "./fixtures/vault"

const index = () => buildCardIndex(vaultCardsFile())
const ids = (list: { cardId: string }[]) => list.map((e) => e.cardId)

describe("B1 chọn hàm điểm vào", () => {
  test("loại view/pure, internal, constructor mặc định; giữ hàm ghi state", () => {
    const sel = selectEntries(index(), resolveGoalConfig())
    expect(ids(sel.selected)).toEqual(expect.arrayContaining([VaultIds.deposit, VaultIds.withdraw, VaultIds.setFee, VaultIds.notify]))
    const reasons = Object.fromEntries(sel.rejected.map((r) => [r.cardId, r.reason]))
    expect(reasons[VaultIds.totalAssets]).toBe("view_or_pure")
    expect(reasons[VaultIds.convert]).toBe("not_entry_visibility")
    expect(reasons[VaultIds.constructor]).toBe("constructor_disabled")
  })

  test("bắt ghi state qua hàm internal (deposit tự nó không ghi gì)", () => {
    const deposit = selectEntries(index(), resolveGoalConfig()).selected.find((e) => e.cardId === VaultIds.deposit)!
    expect(deposit.effects.writes).toEqual(expect.arrayContaining(["Vault.shares", "Vault.totalShares"]))
  })

  test("hàm chỉ admin gọi được bị xếp sau, tắt cờ thì không bị trừ điểm", () => {
    const on = selectEntries(index(), resolveGoalConfig()).selected
    const setFee = on.find((e) => e.cardId === VaultIds.setFee)!
    expect(setFee.adminOnly).toBe(true)
    expect(on.at(-1)!.cardId).toBe(VaultIds.setFee)
    const off = selectEntries(index(), resolveGoalConfig({ deprioritizeAdminOnly: false })).selected.find((e) => e.cardId === VaultIds.setFee)!
    expect(off.weight).toBe(setFee.weight + 4)
  })

  test("includeConstructors bật thì constructor được xét", () => {
    const sel = selectEntries(index(), resolveGoalConfig({ includeConstructors: true }))
    expect(ids([...sel.selected, ...sel.overflow])).toContain(VaultIds.constructor)
  })

  test("Coverage-Driven: contract nhỏ vẫn có chỗ khi trần chật; tắt coverage thì mất", () => {
    const withCoverage = selectEntries(index(), resolveGoalConfig({ maxEntries: 2 }))
    expect(ids(withCoverage.selected)).toContain(VaultIds.notify)
    expect(withCoverage.uncoveredContracts).toEqual([])
    const noCoverage = selectEntries(index(), resolveGoalConfig({ maxEntries: 2, targeting: ["function"] }))
    expect(ids(noCoverage.selected)).not.toContain(VaultIds.notify)
    expect(noCoverage.uncoveredContracts).toEqual(["Rewards"])
  })

  test("thứ tự cố định, không phụ thuộc thứ tự card trong file", () => {
    const a = selectEntries(index(), resolveGoalConfig())
    const b = selectEntries(buildCardIndex(vaultCardsFile([...vaultCards()].reverse())), resolveGoalConfig())
    expect(ids(b.selected)).toEqual(ids(a.selected))
  })

  test("comment không bị hiểu là phép chia", () => {
    expect(stripComments("a = b; // x / y\n/* p / q */ c")).not.toContain("/")
  })
})
