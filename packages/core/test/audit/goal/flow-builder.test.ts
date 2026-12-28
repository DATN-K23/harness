import { describe, expect, test } from "bun:test"
import { CardsFileSchema } from "@harness/protocol"
import { buildCardIndex } from "../../../src/audit/goal/card-index"
import { buildFlows, callChain, resolveInterfaceCall } from "../../../src/audit/goal/flow-builder"
import { resolveGoalConfig } from "../../../src/audit/goal/goal-config"
import { selectEntries } from "../../../src/audit/goal/entry-selection"
import wenwin from "./fixtures/wenwin/cards.json"

const index = () => buildCardIndex(CardsFileSchema.parse(wenwin))
const short = (id: string) => id.slice(id.indexOf(":") + 1).replace(/\(.*$/, "")
const flowsOf = (overrides = {}) => {
  const config = resolveGoalConfig(overrides)
  const idx = index()
  const sel = selectEntries(idx, config)
  return buildFlows(idx, [...sel.selected, ...sel.overflow], sel.selected, config)
}

describe("B1 Flow-Driven", () => {
  test("luồng gọi xuyên contract: RNSourceController -> Lottery -> LotteryMath (case kiểu WENWIN-H01)", () => {
    const flow = flowsOf().find((f) => f.kind === "call" && short(f.cardIds[0]!) === "RNSourceController.onRandomNumberFulfilled")!
    expect(flow.cardIds.map(short)).toEqual(expect.arrayContaining(["Lottery.receiveRandomNumber", "LotteryMath.calculateNewProfit"]))
    expect(flow.contracts.length).toBeGreaterThanOrEqual(3)
  })

  test("lời gọi qua interface được nối về hàm thật: ILottery.claimRewards -> Lottery.claimRewards", () => {
    expect(short(resolveInterfaceCall(index(), "ILottery.claimRewards")!)).toBe("Lottery.claimRewards")
    expect(resolveInterfaceCall(index(), "IERC20.transfer")).toBeUndefined()
    const flow = flowsOf().find((f) => short(f.cardIds[0]!) === "Staking.getReward")!
    expect(flow.cardIds.map(short)).toContain("Lottery.claimRewards")
  })

  test("không có hop limit: chuỗi chỉ dừng ở trần token", () => {
    const idx = index()
    const entry = [...idx.byId.keys()].find((id) => short(id) === "RNSourceController.onRandomNumberFulfilled")!
    expect(callChain(idx, entry, 100_000).length).toBeGreaterThan(callChain(idx, entry, 400).length)
  })

  test("có luồng qua biến state chung, trần maxFlows, tắt flow thì rỗng", () => {
    expect(flowsOf().some((f) => f.kind === "shared_state")).toBe(true)
    expect(flowsOf({ maxFlows: 1 })).toHaveLength(1)
    expect(flowsOf({ targeting: ["function", "coverage"] })).toEqual([])
    expect(flowsOf().map((f) => f.id)).toEqual(["FLOW-01", "FLOW-02", "FLOW-03"])
  })
})
