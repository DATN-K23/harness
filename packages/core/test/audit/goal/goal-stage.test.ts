import { describe, expect, test } from "bun:test"
import { GoalsFileSchema, checkAuditArtifactLinks } from "@harness/protocol"
import { planGoalStage, runGoalStage } from "../../../src/audit/goal/goal-stage"
import { FakeGoalGateway } from "./helpers"
import { wenwinCardsFile, wenwinGraphsFile } from "./fixtures/wenwin"
import { vaultCardsFile, vaultGraphsFile } from "./fixtures/vault"

const ForbiddenInRequest = /target_entrypoint|required_functions|expected_root_cause|assumptions|cases\.json|finding\/valid/

describe("B1 goal stage (gateway giả, không gọi model thật)", () => {
  test("wenwin: ra goals.json hợp lệ, link khớp, cờ R1 ghi đủ", async () => {
    const cards = wenwinCardsFile()
    const graphs = wenwinGraphsFile()
    const { goals, trace } = await runGoalStage({ cards, graphs }, { gateway: new FakeGoalGateway({ goalsPerTarget: 2 }), model: "fake" })
    expect(GoalsFileSchema.safeParse(goals).success).toBe(true)
    expect(checkAuditArtifactLinks({ cards, graphs, goals })).toEqual([])
    expect(goals.goals.length).toBeGreaterThan(0)
    expect(goals.goals.length).toBeLessThanOrEqual(10)
    expect(goals.goals.map((g) => g.id)[0]).toBe("G-01")
    expect(goals.goals.every((g) => g.priors.length === 0 && g.focusCardIds[0] === g.entryCardId)).toBe(true)
    const flags = goals.producer.flags
    for (const key of ["targeting", "knowledgeGrounding", "maxGoalsTotal", "flowGoalShare", "stepsPromptDigest", "synthesisPromptDigest", "truncated"]) {
      expect(flags).toHaveProperty(key)
    }
    expect(flags.knowledgeGrounding).toBe("none")
    expect(flags.graphsProvided).toBe(true)
    expect(flags.flowsSelected).toBe(3)
    expect(trace.totals.modelCalls).toBe(trace.calls.length)
    expect(trace.flows.length).toBe(3)
  })

  test("goal theo luồng không vượt flowGoalShare", async () => {
    const { goals, trace } = await runGoalStage(
      { cards: wenwinCardsFile(), config: { maxGoalsTotal: 10, flowGoalShare: 0.2 } },
      { gateway: new FakeGoalGateway({ goalsPerTarget: 3 }) },
    )
    const flowSteps = trace.targets.filter((t) => t.kind === "flow").map((t) => t.steps)
    const entrySteps = trace.targets.filter((t) => t.kind === "entry").map((t) => t.steps)
    const fromFlow = goals.goals.filter((g) => flowSteps.includes(g.steps) && !entrySteps.includes(g.steps))
    expect(fromFlow.length).toBeLessThanOrEqual(2)
    expect(goals.goals.length).toBeLessThanOrEqual(10)
  })

  test("concurrency 1 và 4 cho kết quả giống hệt", async () => {
    const run = (concurrency: number) =>
      runGoalStage({ cards: wenwinCardsFile(), graphs: wenwinGraphsFile(), config: { concurrency } }, { gateway: new FakeGoalGateway({ goalsPerTarget: 2 }) })
    const a = await run(1)
    const b = await run(4)
    expect(b.goals.goals).toEqual(a.goals.goals)
    expect({ ...b.goals.producer.flags, concurrency: 1 } as Record<string, unknown>).toEqual(a.goals.producer.flags)
    expect(b.trace.calls.map((c) => c.callId)).toEqual(a.trace.calls.map((c) => c.callId))
  })

  test("request gửi model không chứa nhãn dataset (R2) và tắt tool", async () => {
    const gateway = new FakeGoalGateway()
    await runGoalStage({ cards: wenwinCardsFile(), graphs: wenwinGraphsFile() }, { gateway })
    expect(gateway.requests.length).toBeGreaterThan(0)
    for (const r of gateway.requests) {
      expect(r.toolsDisabled).toBe(true)
      expect(r.items.map((i) => i.content).join("\n")).not.toMatch(ForbiddenInRequest)
    }
  })

  test("cards có file report/dataset thì dừng ngay (R2)", async () => {
    const cards = vaultCardsFile()
    const first = cards.cards[0]!
    cards.cards[0] = { ...first, file: "test/findings/PoC.sol", id: first.id.replace(first.file, "test/findings/PoC.sol") }
    await expect(runGoalStage({ cards }, { gateway: new FakeGoalGateway() })).rejects.toThrow("R2")
  })

  test("profileId gửi gateway là tên model thật để RealModelGateway dùng đúng model", async () => {
    const gateway = new FakeGoalGateway()
    await runGoalStage({ cards: vaultCardsFile() }, { gateway, model: "oc/deepseek-v4.1-flash-free" })
    expect(gateway.requests.length).toBeGreaterThan(0)
    expect(gateway.requests.every((r) => r.profileId === "oc/deepseek-v4.1-flash-free")).toBe(true)
  })

  test("reply sai lần đầu thì hỏi lại 1 lần rồi dùng được", async () => {
    let broken = 0
    const gateway = new FakeGoalGateway({
      override: (r, kind) => {
        if (kind === "steps" && r.attemptIndex === 0 && broken++ === 0) return { content: "not json" }
        return undefined
      },
    })
    const { trace } = await runGoalStage({ cards: vaultCardsFile(), config: { concurrency: 1 } }, { gateway })
    expect(trace.targets.every((t) => t.status === "ok")).toBe(true)
    expect(trace.calls.some((c) => c.attempt === 1 && c.purpose === "steps")).toBe(true)
  })

  test("lời tách bước có từ đánh giá (vulnerable) bị coi là sai, hết lượt thì bỏ mục tiêu", async () => {
    const gateway = new FakeGoalGateway({
      override: (r, kind) =>
        kind === "steps" && r.items[1]!.content.includes("Vault.withdraw")
          ? { content: JSON.stringify({ steps: [{ n: 1, startLine: 1, endLine: 1, action: "This is vulnerable to reentrancy", kind: "ExternalCall" }] }) }
          : undefined,
    })
    const { goals, trace } = await runGoalStage({ cards: vaultCardsFile() }, { gateway })
    const skipped = trace.targets.filter((t) => t.status === "skipped")
    expect(skipped.length).toBeGreaterThan(0)
    expect(skipped[0]!.reason).toContain("invalid_reply")
    expect(goals.producer.flags.targetsSkipped).toBe(skipped.length)
  })

  test("lỗi provider: bỏ mục tiêu, không ném lỗi", async () => {
    const gateway = new FakeGoalGateway({
      override: (_r, kind) => (kind === "synthesis" ? { finishReason: "error", content: "", error: { category: "invalid_request" as const, message: "boom", isRetryable: false } } : undefined),
    })
    const { goals, trace } = await runGoalStage({ cards: vaultCardsFile() }, { gateway })
    expect(goals.goals).toEqual([])
    expect(trace.targets.every((t) => t.status === "skipped")).toBe(true)
  })

  test("hết trần token thì dừng gọi và ghi truncated", async () => {
    const { goals } = await runGoalStage(
      { cards: wenwinCardsFile(), config: { maxStageTokens: 1500, concurrency: 1 } },
      { gateway: new FakeGoalGateway({ tokensPerCall: 500 }) },
    )
    expect(goals.producer.flags.truncated).toBe(true)
  })

  test("không có graphs hoặc useGraphs tắt thì goal không có graphNames", async () => {
    const off = await runGoalStage({ cards: vaultCardsFile(), graphs: vaultGraphsFile(), config: { useGraphs: false } }, { gateway: new FakeGoalGateway() })
    expect(off.goals.goals.every((g) => g.graphNames.length === 0)).toBe(true)
    expect(off.goals.producer.flags.useGraphs).toBe(false)
  })

  test("card dạng text fallback: ghi cờ inputTextFallback", async () => {
    const cards = vaultCardsFile()
    const { goals } = await runGoalStage({ cards: { ...cards, method: "text", warnings: ["slither failed"], producer: { ...cards.producer, flags: { textFallback: true } } } }, { gateway: new FakeGoalGateway() })
    expect(goals.producer.flags.inputTextFallback).toBe(true)
  })

  test("dry-run không gọi model, có ước tính", () => {
    const plan = planGoalStage({ cards: wenwinCardsFile(), graphs: wenwinGraphsFile() })
    expect(plan.selection.selected.length).toBe(8)
    expect(plan.targets.length).toBe(11)
    expect(plan.estimate.modelCalls).toBe(22)
  })
})
