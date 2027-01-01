import { readFileSync } from "node:fs"
import { describe, expect, test } from "bun:test"
import { BundlesFileSchema, CardsFileSchema, GoalsFileSchema, checkAuditArtifactLinks } from "@harness/protocol"
import { buildAuditFindings } from "../../src/audit/finding-builder"
import { FindingRepairInstruction } from "../../src/audit/finding-search"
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
    expect(artifact.producer).toMatchObject({ stage: "hypo", model: "fake", flags: { windowLimitTokens: 131_072, unansweredGoals: 0 } })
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

  test("asks once more for valid JSON after an unusable reply and counts both attempts", async () => {
    const outputs = ["I inspected the code but did not follow the format.", JSON.stringify({ findings: [claim()] }), JSON.stringify(holds), JSON.stringify({ findings: [] })]
    const prompts: string[] = []
    const execute = async (run: MultiTurnRunInput): Promise<MultiTurnRunResult> => ({
      runId: "r", state: "completed", output: outputs.shift(), stepsExecuted: 1, toolCallsExecuted: 0, latencyMs: 0, observedLimits: [],
      usage: { promptTokens: 8, completionTokens: 2, totalTokens: 10, costUsd: 0.25 },
    })
    const wrapped = { execute: async (run: MultiTurnRunInput) => (prompts.push(run.prompt), execute(run)) }
    const { artifact, diagnostics } = await buildAuditFindings(input, { runner: wrapped, model: "fake", maxSearchRepairs: 1 })
    expect(prompts[1]).toContain(FindingRepairInstruction)
    expect(prompts).toHaveLength(4)
    expect(diagnostics).toMatchObject({
      totalTokens: 40, costUsd: 1, goals: [{ status: "ok", retries: 1 }, { status: "ok" }],
    })
    expect(artifact.producer.flags).toMatchObject({ searchRepairAttempts: 1, unansweredGoals: 0 })
    expect(artifact.findings).toHaveLength(1)
  })

  test("disabled repairs leave an invalid reply unanswered and charge only the original calls", async () => {
    const runner = runnerOf([{}, { findings: [] }])
    const { artifact, diagnostics } = await buildAuditFindings(input, { runner, model: "fake", maxSearchRepairs: 0 })
    expect(runner.prompts).toHaveLength(2)
    expect(artifact.producer.flags).toMatchObject({ searchRepairAttempts: 0, unansweredGoals: 1 })
    expect(diagnostics).toMatchObject({
      totalTokens: 20, costUsd: 1, goals: [{ status: "invalid_reply" }, { status: "ok" }],
    })
  })

  test("goes on after a failed goal and records that it has no answer", async () => {
    const { artifact, diagnostics } = await build(["provider down", { findings: [claim()] }, holds]).result
    expect(artifact.findings).toHaveLength(1)
    expect(artifact.producer.flags.unansweredGoals).toBe(1)
    expect(diagnostics.goals[0]!.status).toBe("run_failed")
  })

  test("shares one token cap between searches and refutations and says when it ran out", async () => {
    const caps: (number | undefined)[] = []
    // Like the real runner: stops before the call when the budget cannot pay for it (100,000 tokens here).
    const replies = [{ findings: [claim()] }, holds]
    const execute = async (run: MultiTurnRunInput): Promise<MultiTurnRunResult> => {
      const cap = run.limits?.totalTokenBudget
      caps.push(cap)
      const paid = cap! >= 100_000
      return {
        runId: "r", stepsExecuted: 1, toolCallsExecuted: 0, latencyMs: 0, observedLimits: [],
        ...(paid ? { state: "completed", output: JSON.stringify(replies.shift()) } : { state: "budget_exhausted", terminalReason: "context_budget" }),
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: paid ? 100_000 : 0, costUsd: 0 },
      }
    }
    const { artifact, diagnostics } = await buildAuditFindings(input, { runner: { execute }, model: "fake", maxStageTokens: 225_000 })
    expect(caps).toEqual([200_000, 125_000, 25_000])
    expect(diagnostics).toMatchObject({ totalTokens: 200_000, truncated: true, goals: [{ status: "ok" }, { status: "run_failed" }] })
    // What was found before the cap stays.
    expect(artifact.findings.map((finding) => finding.title)).toEqual(["Balance reduced twice"])
    expect(artifact.producer.flags).toMatchObject({ maxStageTokens: 225_000, truncated: true, unansweredGoals: 1 })
  })

  test("does not blame the token cap when a prompt outgrows the window", async () => {
    const execute = async (): Promise<MultiTurnRunResult> => ({
      runId: "r", state: "budget_exhausted", terminalReason: "context_budget", stepsExecuted: 1, toolCallsExecuted: 0, latencyMs: 0,
      observedLimits: [], usage: { promptTokens: 0, completionTokens: 0, totalTokens: 10, costUsd: 0 },
    })
    const { diagnostics } = await buildAuditFindings(input, { runner: { execute }, model: "fake", maxStageTokens: 300_000 })
    expect(diagnostics).toMatchObject({ truncated: false, goals: [{ status: "run_failed" }, { status: "run_failed" }] })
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
