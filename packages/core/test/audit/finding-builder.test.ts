import { readFileSync } from "node:fs"
import { describe, expect, test } from "bun:test"
import { BundlesFileSchema, CardsFileSchema, GoalsFileSchema, checkAuditArtifactLinks } from "@harness/protocol"
import { buildAuditFindings } from "../../src/audit/finding-builder"
import type { MultiTurnRunInput, MultiTurnRunResult } from "../../src/runner/multi-turn-runner"

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"))

const cards = CardsFileSchema.parse(fixture("cards"))
const goalsFile = GoalsFileSchema.parse(fixture("goals"))
const goals = { ...goalsFile, goals: [goalsFile.goals[0]!, { ...goalsFile.goals[0]!, id: "G-02" }] }
const bundleOf = (goalId: string) => ({
  goalId, cards: [{ id: "src/Vault.sol:Vault.withdraw(address,uint256)", why: [{ source: "focus" as const }] }], tokenEstimate: 45, tokenBudget: 4096,
})
const bundles = BundlesFileSchema.parse({
  schemaVersion: 1, runId: cards.runId, snapshotId: cards.snapshotId, repo: cards.repo, producer: { stage: "gather" },
  bundles: [bundleOf("G-01"), bundleOf("G-02")],
})
const input = { cards, goals, bundles }

const claim = (change: Record<string, unknown> = {}) => ({
  title: "Balance reduced twice", severity: "HIGH", confidence: "MEDIUM", targetSymbols: ["Vault.withdraw"],
  rootCause: "withdraw reduces the balance twice for one payment", attack: "Alice calls withdraw.", impact: "Funds stay locked.",
  citesEvidence: [{ filePath: "src/Vault.sol", startLine: 25, endLine: 26, explanation: "reduction" }], ...change,
})
const holds = { result: "holds", reason: "nothing stops it", guard: null }

/** Plays one reply per run; a string instead of an object makes that run fail. */
const runnerOf = (replies: unknown[]) => {
  const prompts: string[] = []
  return {
    prompts,
    execute: async (run: MultiTurnRunInput): Promise<MultiTurnRunResult> => {
      const reply = replies[prompts.push(run.prompt) - 1]
      const failed = typeof reply === "string"
      return {
        runId: "r", state: failed ? "failed" : "completed", ...(failed ? { error: reply } : { output: JSON.stringify(reply) }),
        stepsExecuted: 1, toolCallsExecuted: 0, latencyMs: 0, observedLimits: [],
        usage: { promptTokens: 8, completionTokens: 2, totalTokens: 10, costUsd: 0.5 },
      }
    },
  }
}
const build = (replies: unknown[], files: Parameters<typeof buildAuditFindings>[0] = input) => {
  const runner = runnerOf(replies)
  return { runner, result: buildAuditFindings(files, { runner, model: "fake" }) }
}

describe("buildAuditFindings", () => {
  test("keeps what survives the check and the refutation, and reports what was dropped and spent", async () => {
    const other = claim({ title: "Fee has no limit", targetSymbols: ["Vault.setFee"], rootCause: "setFee accepts any value", citesEvidence: [{ filePath: "src/Vault.sol", startLine: 47, endLine: 47, explanation: "no limit" }] })
    const { runner, result } = build([
      { findings: [claim(), claim({ targetSymbols: ["Vault.gone"], title: "Invented" }), other] },
      holds,
      { result: "refuted", reason: "owner only", guard: { filePath: "src/Vault.sol", startLine: 14, endLine: 16 } },
      { findings: [] },
    ])
    const { artifact, diagnostics } = await result
    expect(runner.prompts).toHaveLength(4)
    expect(artifact.findings.map((finding) => [finding.findingId, finding.title])).toEqual([["F-01", "Balance reduced twice"]])
    expect(artifact.producer).toMatchObject({ stage: "hypo", model: "fake", flags: { windowLimitTokens: 32_768, unansweredGoals: 0 } })
    expect(checkAuditArtifactLinks({ ...input, findings: artifact })).toEqual([])
    expect(diagnostics).toMatchObject({ totalTokens: 40, costUsd: 2, goals: [{ rejected: [{ finding: { title: "Invented" } }], refuted: [{ title: "Fee has no limit" }] }, { goalId: "G-02" }] })
  })

  test("merges one vulnerability found through two goals and keeps the more certain claim", async () => {
    const again = claim({ title: "Double reduction", confidence: "HIGH", rootCause: "withdraw reduces the balance twice for a single payment" })
    const { artifact, diagnostics } = await build([{ findings: [claim()] }, holds, { findings: [again] }, holds]).result
    expect(artifact.findings).toHaveLength(1)
    expect(artifact.findings[0]).toMatchObject({ findingId: "F-01", title: "Double reduction", confidence: "HIGH", goalIds: ["G-01", "G-02"] })
    expect(diagnostics.merged).toEqual([{ kept: "Double reduction", dropped: "Balance reduced twice" }])
  })

  test.each([
    ["another root cause", { rootCause: "the external transfer runs before state is updated, so a hook can enter again" }],
    ["other lines", { citesEvidence: [{ filePath: "src/Vault.sol", startLine: 21, endLine: 22, explanation: "x" }] }],
    ["another function", { targetSymbols: ["Vault.deposit"] }],
  ])("keeps two claims apart when they name %s", async (_name, change) => {
    const { artifact } = await build([{ findings: [claim(), claim(change)] }, holds, holds, { findings: [] }]).result
    expect(artifact.findings.map((finding) => finding.findingId)).toEqual(["F-01", "F-02"])
  })

  test("goes on after a failed goal and records that it has no answer", async () => {
    const { artifact, diagnostics } = await build(["provider down", { findings: [claim()] }, holds]).result
    expect(artifact.findings).toHaveLength(1)
    expect(artifact.producer.flags.unansweredGoals).toBe(1)
    expect(diagnostics.goals[0]!.status).toBe("run_failed")
  })

  test("refuses inputs that do not fit together before asking the model", async () => {
    for (const files of [
      { ...input, bundles: { ...bundles, bundles: [bundles.bundles[0]!] } },
      { ...input, goals: { ...goals, repo: "other" } },
      { ...input, goals: { ...goals, snapshotId: "other" } },
    ]) {
      const { runner, result } = build([], files)
      await result.then(() => { throw new Error("accepted") }, (error: Error) => expect(error.message).toStartWith("B3 "))
      expect(runner.prompts).toEqual([])
    }
  })
})
