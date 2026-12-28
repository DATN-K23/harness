import { describe, expect, test } from "bun:test"
import type { GoalsFile } from "@harness/protocol"
import { parseGoalEvalCases, scoreGoals } from "../../src/eval/audit-goal-score"
import { VaultIds, vaultCardsFile } from "../audit/goal/fixtures/vault"

const goal = (id: string, entry: string, focus: string[]) => ({
  id,
  entryCardId: entry,
  steps: [{ n: 1, startLine: 1, endLine: 1, action: "a", kind: "Validation" as const, stateReads: [], stateWrites: [], calls: [], guards: [] }],
  question: "q",
  targetSteps: [1],
  focusCardIds: [entry, ...focus],
  graphNames: [],
  priors: [],
})

describe("scorer B1", () => {
  const cards = vaultCardsFile()
  const goals = {
    schemaVersion: 1,
    runId: cards.runId,
    snapshotId: cards.snapshotId,
    repo: cards.repo,
    producer: { stage: "goal", flags: {} },
    goals: [goal("G-01", VaultIds.deposit, [VaultIds.mint, VaultIds.notify]), goal("G-02", VaultIds.setFee, [])],
  } as GoalsFile

  test("đọc case tối thiểu, bỏ assumptions", () => {
    const parsed = parseGoalEvalCases([{ id: "c1", target_entrypoint: "Vault.deposit", required_functions: ["Vault.deposit"], assumptions: ["x"] }])
    expect(parsed[0]).toEqual({ id: "c1", target_entrypoint: "Vault.deposit", required_functions: ["Vault.deposit"] })
    expect(() => parseGoalEvalCases({})).toThrow()
  })

  test("chấm theo vùng code", () => {
    const report = scoreGoals({
      cards,
      goals,
      selectedSymbols: ["Vault.deposit", "Vault.setFee"],
      cases: [
        { id: "c1", target_entrypoint: "Vault.deposit", required_functions: ["Vault.deposit", "Vault._mintShares", "Rewards.notify"] },
        { id: "c2", target_entrypoint: "Vault.withdraw", required_functions: ["Vault.withdraw"] },
        { id: "c3", target_entrypoint: "Other.f", required_functions: ["Other.f"] },
      ],
    })
    expect(report.outOfScopeCases).toEqual(["c3"])
    expect(report.metrics.inScopeCases).toBe(2)
    expect(report.metrics.entryHit).toBe(0.5)
    expect(report.metrics.selectionCeiling).toBe(0.5)
    expect(report.metrics.focusRequiredRecall).toBe(0.5)
    expect(report.metrics.flowHit).toBe(1)
    expect(report.metrics.onTargetRate).toBe(0.5)
    expect(report.metrics.goals).toBe(2)
  })
})
