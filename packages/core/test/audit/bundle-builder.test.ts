import { mkdtempSync, readFileSync } from "node:fs"
import { mkdir, readFile, readdir, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, onTestFinished, test } from "bun:test"
import {
  BundlesFileSchema,
  CardsFileSchema,
  GraphsFileSchema,
  GoalsFileSchema,
  checkAuditArtifactLinks,
  type ModelAttemptRequest,
  type ModelAttemptResponse,
  type ModelGatewayPort,
} from "@harness/protocol"
import {
  addStatePivots,
  buildAuditBundles,
  buildCandidates,
  BundleBudgetError,
  type BundleBuilderOptions,
} from "../../src/audit/bundle-builder"

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"))

const cardArtifact = CardsFileSchema.parse(fixture("cards"))
const graphArtifact = GraphsFileSchema.parse(fixture("graphs"))
const goalArtifact = GoalsFileSchema.parse(fixture("goals"))
const input = { cards: cardArtifact, graphs: graphArtifact, goals: goalArtifact }

const withdrawId = "src/Vault.sol:Vault.withdraw(address,uint256)"
const depositId = "src/Vault.sol:Vault.deposit()"
const previewId = "src/Vault.sol:Vault.previewBalance()"
const reconcileId = "src/Vault.sol:Vault.reconcile(uint256)"
const feeId = "src/Vault.sol:Vault.setFee(uint256)"
const modifierId = "src/Vault.sol:Vault.onlyOwner()"
const headerId = "src/Vault.sol:Vault#header"

const rankedNodes: Record<string, string> = {
  SystemArchitecture: JSON.stringify({ rankedNodeIds: ["n-fee", "unknown-node", "n-withdraw", "n-deposit"] }),
  AssetFlow: JSON.stringify({ rankedNodeIds: ["n-withdraw"] }),
  Authorization: JSON.stringify({ rankedNodeIds: ["n-withdraw", "n-fee"] }),
}

const response = (request: ModelAttemptRequest, content: string): ModelAttemptResponse => ({
  attemptId: `fixture-${request.stepIndex}`,
  finishReason: "stop",
  content,
  usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, costUsd: 0 },
  latencyMs: 1,
})

class FixtureGateway implements ModelGatewayPort {
  readonly requests: ModelAttemptRequest[] = []

  constructor(
    private readonly outputs: Record<string, string | "provider-error"> = rankedNodes,
  ) {}

  async executeAttempt(request: ModelAttemptRequest): Promise<ModelAttemptResponse> {
    this.requests.push(request)
    const userItem = request.items.find((item) => item.type === "candidate_finding")
    const input = JSON.parse(userItem?.content ?? "{}") as { graph?: { name?: string } }
    const output = this.outputs[input.graph?.name ?? ""] ?? JSON.stringify({ rankedNodeIds: [] })
    if (output === "provider-error") {
      return {
        ...response(request, ""),
        content: undefined,
        error: { isRetryable: false, category: "invalid_request", message: "fixture provider error" },
      }
    }
    return response(request, output)
  }
}

const makeBuilderDeps = (gateway: ModelGatewayPort, options?: BundleBuilderOptions) => {
  const root = mkdtempSync(join(tmpdir(), "harness-b2-"))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  return { gateway, profileId: "fixture-profile", model: "fixture-model-v1", options, runsDir: join(root, "runs") }
}

describe("B2 artifact persistence", () => {
  test("saves only the validated artifact and replaces it on a successful rerun", async () => {
    const deps = makeBuilderDeps(new FixtureGateway())
    const directory = join(deps.runsDir, cardArtifact.runId)
    const file = join(directory, "bundles.json")
    const first = await buildAuditBundles(input, deps)
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(first.artifact)

    await expect(buildAuditBundles(input, { ...deps, options: { tokenBudget: 1 } }))
      .rejects.toBeInstanceOf(BundleBudgetError)
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(first.artifact)

    const next = await buildAuditBundles(input, { ...deps, options: { tokenBudget: 121 } })
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(next.artifact)
    expect(await readdir(directory)).toEqual(["bundles.json"])
  })

  test("rejects unsafe run IDs before model requests or file writes", async () => {
    const gateway = new FixtureGateway()
    const deps = makeBuilderDeps(gateway)
    for (const runId of [".", "..", "../outside", "..\\outside", "C:outside"]) {
      const invalid = structuredClone(input)
      for (const artifact of Object.values(invalid)) artifact.runId = runId
      await expect(buildAuditBundles(invalid, deps)).rejects.toThrow("runId")
    }
    expect(gateway.requests).toHaveLength(0)
    expect(await readdir(join(deps.runsDir, ".."))).toEqual([])
  })

  test("rejects a run directory linked outside the runs directory", async () => {
    const deps = makeBuilderDeps(new FixtureGateway())
    const outside = join(deps.runsDir, "..", "outside")
    await mkdir(outside)
    await mkdir(deps.runsDir)
    await symlink(outside, join(deps.runsDir, cardArtifact.runId), "junction")
    await expect(buildAuditBundles(input, deps)).rejects.toThrow()
    expect(await readdir(outside)).toEqual([])
  })

  test("propagates a failed rename and removes temporary files", async () => {
    const deps = makeBuilderDeps(new FixtureGateway())
    const directory = join(deps.runsDir, cardArtifact.runId)
    await mkdir(join(directory, "bundles.json"), { recursive: true })
    await expect(buildAuditBundles(input, deps)).rejects.toThrow()
    expect(await readdir(directory)).toEqual(["bundles.json"])
  })
})

describe("B2 candidate scoring", () => {
  const cardsById = new Map(cardArtifact.cards.map((card) => [card.id, card]))
  const goal = goalArtifact.goals[0]!
  const ranked = (graphName: string, ...nodeIds: string[]) => ({
    graphName, nodeIds, status: "succeeded" as const, rejectedNodeCount: 0,
  })

  test("uses one-based RRF ranks and only the best vote per card in each graph", () => {
    const graphs = structuredClone(graphArtifact.graphs)
    const graph = graphs.find((g) => g.name === "SystemArchitecture")!
    graph.nodes.push({ ...graph.nodes.find((n) => n.id === "n-deposit")!, id: "n-alias" })
    const ranks = [ranked(graph.name, "n-preview", "n-deposit", "n-alias")]
    const { candidateById, reasons } = buildCandidates(goal, graphs, ranks, cardsById, 2)

    expect(candidateById.get(previewId)?.score).toBeCloseTo(1 / 3, 10)
    expect(candidateById.get(depositId)?.score).toBeCloseTo(1 / 4, 10)
    expect([...reasons.get(depositId)!.values()]).toEqual([
      { source: "graph", graph: graph.name, nodeId: "n-deposit", rank: 2 },
    ])
  })

  test("averages RRF votes over eligible graphs, excluding graphs without the card", () => {
    const ranks = [
      ranked("SystemArchitecture", "n-deposit", "n-fee"),
      ranked("AssetFlow", "n-preview", "n-deposit"),
      ranked("Authorization", "n-fee"),
    ]
    const { candidateById } = buildCandidates(goal, graphArtifact.graphs, ranks, cardsById, 1)
    expect(candidateById.get(depositId)?.score).toBeCloseTo((1 / 2 + 1 / 3) / 2, 10)
    expect(candidateById.get(previewId)?.score).toBeCloseTo(1 / 4, 10)
  })

  test("counts an empty successful graph for IVF and excludes a failed graph", () => {
    const vote = ranked("SystemArchitecture", "n-deposit")
    const empty = ranked("AssetFlow")
    const failed = { ...empty, status: "provider_error" as const }
    const withEmpty = buildCandidates(goal, graphArtifact.graphs, [vote, empty], cardsById, 1)
    const withFailure = buildCandidates(goal, graphArtifact.graphs, [vote, failed], cardsById, 1)
    expect(withEmpty.candidateById.get(depositId)?.score).toBe(0.25)
    expect(withFailure.candidateById.get(depositId)?.score).toBe(0.5)
  })

  test("adds a single first-rank focus bonus after IVF even for repeated focus IDs", () => {
    const focused = { ...goal, focusCardIds: [withdrawId, withdrawId, depositId] }
    const ranks = [ranked("SystemArchitecture", "n-withdraw"), ranked("AssetFlow")]
    const { candidateById } = buildCandidates(focused, graphArtifact.graphs, ranks, cardsById, 3)
    expect(candidateById.get(withdrawId)?.score).toBe(0.125 + 0.25)
    expect(candidateById.get(depositId)?.score).toBe(0.25)
  })

  test("weights pivots by role and degree using the strongest seed, and propagates to modifiers", () => {
    const ranks = [ranked("AssetFlow", "n-withdraw", "n-deposit")]
    const { candidateById, reasons } = buildCandidates(goal, graphArtifact.graphs, ranks, cardsById, 1)
    addStatePivots(candidateById, reasons, cardArtifact.cards, { maxStateCardsPerVariable: 5, maxStateDegree: 4 })

    // Four functions touch balance. The strongest seed has 0.5 from its graph and 0.5 from focus.
    expect(candidateById.get(withdrawId)?.score).toBe(1)
    expect(candidateById.get(depositId)?.score).toBeCloseTo(1 / 3, 10)
    expect(candidateById.get(reconcileId)?.score).toBe(0.5)
    expect(candidateById.get(previewId)?.score).toBeCloseTo(0.35, 10)
    expect(candidateById.get(modifierId)?.score).toBe(1)
    expect([...reasons.get(modifierId)!.values()]).toContainEqual({
      source: "state", stateVar: "Vault.balance", role: "guard",
    })
  })
})

describe("B2 card ordering and token budget", () => {
  const goals = structuredClone(goalArtifact)
  goals.goals[0]!.graphNames = ["SystemArchitecture"]

  const assemble = (
    nodeIds: string[],
    options: BundleBuilderOptions = {},
    cards = cardArtifact,
    graphs = graphArtifact,
  ) => {
    const gateway = new FixtureGateway({ SystemArchitecture: JSON.stringify({ rankedNodeIds: nodeIds }) })
    // Isolate graph order from the four functions sharing Vault.balance.
    return buildAuditBundles({ cards, graphs, goals }, makeBuilderDeps(gateway, { maxStateDegree: 3, ...options }))
  }

  test("prefers the higher score over a shorter card and fits the default 4096 exactly", async () => {
    const cards = structuredClone(cardArtifact)
    // Required focus + modifier + header use 97. Either optional card fits on its own.
    cards.cards.find((card) => card.id === depositId)!.tokenEstimate = 3_999
    const result = await assemble(["n-withdraw", "n-deposit", "n-preview"], {}, cards)
    const bundle = result.artifact.bundles[0]!
    expect(result.artifact.producer.flags.tokenBudget).toBe(4_096)
    expect(bundle.tokenBudget).toBe(4_096)
    expect(bundle.tokenEstimate).toBe(4_096)
    expect(bundle.cards.map((card) => card.id)).toEqual([withdrawId, modifierId, headerId, depositId])
    expect(result.diagnostics.budgetOmissions).toEqual([{ goalId: "G-01", cardId: previewId, reason: "token_budget" }])
  })

  test("skips an oversized card, then uses the remaining budget for the next card", async () => {
    const result = await assemble(["n-withdraw", "n-deposit", "n-preview"], { tokenBudget: 115 })
    const bundle = result.artifact.bundles[0]!
    expect(bundle.cards.map((card) => card.id)).toEqual([withdrawId, modifierId, headerId, previewId])
    expect(bundle.tokenEstimate).toBe(115)
    expect(result.artifact.producer.flags.tokenBudget).toBe(115)
    expect(result.diagnostics.budgetOmissions).toEqual([{ goalId: "G-01", cardId: depositId, reason: "token_budget" }])
    expect(bundle.stateTable.find((row) => row.stateVar === "Vault.balance")?.writers).toEqual([withdrawId])
  })

  test("breaks equal scores by card ID regardless of nomination order", async () => {
    const graphs = structuredClone(graphArtifact)
    const graph = graphs.graphs.find((g) => g.name === "SystemArchitecture")!
    const pair = graph.nodes.find((n) => n.id === "n-deposit")!
    for (const pairIds of [[previewId, depositId], [depositId, previewId]]) {
      pair.cardIds = pairIds
      const result = await assemble(["n-withdraw", "n-deposit"], { tokenBudget: 125 }, cardArtifact, graphs)
      expect(result.artifact.bundles[0]!.cards.map((card) => card.id)).toEqual([
        withdrawId, modifierId, headerId, depositId,
      ])
    }
  })

  test("counts shared dependencies once and keeps the first graph node ahead of optional cards", async () => {
    // A second, empty graph lowers the first node's score below the optional balance writers.
    const gateway = new FixtureGateway({
      SystemArchitecture: JSON.stringify({ rankedNodeIds: ["n-fee", "n-withdraw"] }),
      AssetFlow: JSON.stringify({ rankedNodeIds: ["n-withdraw"] }),
    })
    const result = await buildAuditBundles(input, makeBuilderDeps(gateway, { tokenBudget: 121 }))
    const bundle = result.artifact.bundles[0]!
    expect(bundle.cards.map((card) => card.id)).toEqual([withdrawId, modifierId, headerId, feeId])
    expect(bundle.tokenEstimate).toBe(121)
  })

  test("reports a skipped first node only once when the required context uses the whole budget", async () => {
    const result = await assemble(["n-fee"], { tokenBudget: 97 })
    expect(result.artifact.bundles[0]!.tokenEstimate).toBe(97)
    expect(result.diagnostics.budgetOmissions).toEqual([{ goalId: "G-01", cardId: feeId, reason: "token_budget" }])
  })

  test("rejects zero, negative and fractional budgets before making any request", async () => {
    const gateway = new FixtureGateway()
    for (const tokenBudget of [0, -1, 10.5]) {
      await expect(buildAuditBundles(input, makeBuilderDeps(gateway, { tokenBudget }))).rejects.toThrow("tokenBudget")
    }
    expect(gateway.requests).toHaveLength(0)
  })
})

describe("B2 audit bundle builder", () => {
  test("builds a linked bundle from simulated phase artifacts and graph rankings", async () => {
    const gateway = new FixtureGateway()
    const result = await buildAuditBundles(
      { cards: cardArtifact, graphs: graphArtifact, goals: goalArtifact },
      makeBuilderDeps(gateway),
    )
    const parsed = BundlesFileSchema.parse(result.artifact)
    const bundle = parsed.bundles[0]!
    const selected = new Set(bundle.cards.map((card) => card.id))

    expect(parsed.producer).toMatchObject({ stage: "gather", model: "fixture-model-v1" })
    expect(gateway.requests).toHaveLength(3)
    expect(bundle.goalId).toBe("G-01")
    expect(bundle.tokenEstimate).toBe(bundle.cards.reduce((sum, card) => {
      const source = cardArtifact.cards.find((entry) => entry.id === card.id)!
      return sum + source.tokenEstimate
    }, 0))
    expect(bundle.tokenEstimate).toBeLessThanOrEqual(bundle.tokenBudget)
    expect(checkAuditArtifactLinks({ ...input, bundles: parsed })).toEqual([])

    expect(selected.has(withdrawId)).toBe(true)
    expect(selected.has(depositId)).toBe(true)
    expect(selected.has(previewId)).toBe(true)
    expect(selected.has(modifierId)).toBe(true)
    expect(selected.has(headerId)).toBe(true)

    const withdraw = bundle.cards.find((card) => card.id === withdrawId)!
    expect(withdraw.why).toContainEqual({ source: "focus" })
    expect(withdraw.why).toContainEqual({ source: "graph", graph: "SystemArchitecture", nodeId: "n-withdraw", rank: 2 })

    const deposit = bundle.cards.find((card) => card.id === depositId)!
    expect(deposit.why).toContainEqual({ source: "state", stateVar: "Vault.balance", role: "writer" })
    const state = bundle.stateTable.find((row) => row.stateVar === "Vault.balance")!
    expect(state.writers).toContain(withdrawId)
    expect(state.writers).toContain(depositId)
    expect(state.readers).toContain(previewId)
    expect(state.guards).toContain(modifierId)
    const rank = result.diagnostics.graphRanks.find((r) => r.graphName === "SystemArchitecture")
    expect(rank?.rejectedNodeCount).toBe(1)
  })

  test("only asks the graphs named by the goal", async () => {
    const gateway = new FixtureGateway()
    const scopedGoals = structuredClone(goalArtifact)
    scopedGoals.goals[0]!.graphNames = ["AssetFlow"]
    const result = await buildAuditBundles(
      { cards: cardArtifact, graphs: graphArtifact, goals: GoalsFileSchema.parse(scopedGoals) },
      makeBuilderDeps(gateway),
    )

    expect(gateway.requests).toHaveLength(1)
    expect(result.diagnostics.graphRanks.map((rank) => rank.graphName)).toEqual(["AssetFlow"])
  })

  test("keeps budgets, graph filters, omissions and state tables isolated across goals", async () => {
    const goals = structuredClone(goalArtifact)
    const first = goals.goals[0]!
    first.graphNames = ["SystemArchitecture"]
    goals.goals.push({
      ...first,
      id: "G-02",
      entryCardId: depositId,
      focusCardIds: [depositId],
      graphNames: ["AssetFlow"],
      question: "Which operations read the balance after a deposit?",
      steps: [{ ...first.steps[1]!, n: 1, startLine: 31, endLine: 37, action: "Record the amount deposited" }],
      targetSteps: [1],
    })
    const gateway = new FixtureGateway({
      SystemArchitecture: JSON.stringify({ rankedNodeIds: ["n-withdraw", "n-preview"] }),
      AssetFlow: JSON.stringify({ rankedNodeIds: ["n-deposit", "n-preview"] }),
    })
    const result = await buildAuditBundles(
      { ...input, goals },
      makeBuilderDeps(gateway, { tokenBudget: 97, maxStateDegree: 3 }),
    )
    expect(gateway.requests.map((request) => request.stepIndex)).toEqual([1, 2])
    expect(result.diagnostics.graphRanks.map((r) => [r.goalId, r.graphName])).toEqual([
      ["G-01", "SystemArchitecture"],
      ["G-02", "AssetFlow"],
    ])
    expect(result.artifact.bundles.map((b) => [b.goalId, b.tokenBudget, b.tokenEstimate])).toEqual([
      ["G-01", 97, 97],
      ["G-02", 97, 86],
    ])
    expect(result.artifact.bundles.map((b) => b.cards.map((c) => c.id))).toEqual([
      [withdrawId, modifierId, headerId],
      [depositId, headerId, previewId],
    ])
    expect(result.artifact.bundles[1]!.stateTable[0]!.writers).toEqual([depositId])
    expect(result.diagnostics.budgetOmissions).toEqual([{ goalId: "G-01", cardId: previewId, reason: "token_budget" }])
  })

  test("rejects repeated or unknown node IDs without leaving gaps in ranks", async () => {
    const gateway = new FixtureGateway({
      SystemArchitecture: JSON.stringify({ rankedNodeIds: ["n-deposit", "n-deposit", "absent", "n-preview"] }),
    })
    const result = await buildAuditBundles(input, makeBuilderDeps(gateway))
    const rank = result.diagnostics.graphRanks.find((r) => r.graphName === "SystemArchitecture")
    expect(rank).toMatchObject({ rejectedNodeCount: 2, status: "succeeded" })
    const preview = result.artifact.bundles[0]!.cards.find((card) => card.id === previewId)
    expect(preview?.why).toContainEqual({ source: "graph", graph: "SystemArchitecture", nodeId: "n-preview", rank: 2 })
  })

  for (const [label, reply, status] of [
    ["null response", null, "provider_error"],
    ["null content", { content: null }, "provider_error"],
    ["JSON null", { content: "null" }, "invalid_response"],
    ["null ranking", { content: '{"rankedNodeIds":null}' }, "invalid_response"],
    ["valid empty ranking", { content: '{"rankedNodeIds":[]}' }, "succeeded"],
  ] as const) {
    test(`handles ${label} without losing the focus card`, async () => {
      // Deliberately simulate adapters that break the non-null TypeScript contract at runtime.
      const gateway: ModelGatewayPort = {
        async executeAttempt(request) {
          if (reply === null) return null as unknown as ModelAttemptResponse
          return { ...response(request, ""), ...reply } as ModelAttemptResponse
        },
      }
      const result = await buildAuditBundles(input, makeBuilderDeps(gateway))
      expect(result.diagnostics.graphRanks.map((r) => r.status)).toEqual([status, status, status])
      expect(result.artifact.producer.flags.graphRankFailureCount).toBe(status === "succeeded" ? 0 : 3)
      expect(result.artifact.bundles[0]!.cards[0]).toMatchObject({ id: withdrawId })
      const reasons = result.artifact.bundles[0]!.cards.flatMap((card) => card.why)
      expect(reasons.some((r) => r.source === "graph")).toBe(false)
    })
  }

  test("keeps focus-based assembly available when graph calls fail", async () => {
    const gateway = new FixtureGateway({
      SystemArchitecture: "provider-error",
      AssetFlow: "provider-error",
      Authorization: "provider-error",
    })
    const result = await buildAuditBundles(
      { cards: cardArtifact, graphs: graphArtifact, goals: goalArtifact },
      makeBuilderDeps(gateway),
    )
    const bundle = result.artifact.bundles[0]!

    expect(result.diagnostics.graphRanks.every((rank) => rank.status === "provider_error")).toBe(true)
    expect(result.artifact.producer.flags.graphRankFailureCount).toBe(3)
    expect(bundle.cards.map((card) => card.id)).toContain("src/Vault.sol:Vault.withdraw(address,uint256)")
  })

  test("rejects malformed rank output and does not pass through extra fields", async () => {
    const gateway = new FixtureGateway({
      SystemArchitecture: JSON.stringify({ rankedNodeIds: ["n-fee"], score: 0.9 }),
      AssetFlow: JSON.stringify({ rankedNodeIds: [] }),
      Authorization: JSON.stringify({ rankedNodeIds: [] }),
    })
    const result = await buildAuditBundles(
      { cards: cardArtifact, graphs: graphArtifact, goals: goalArtifact },
      makeBuilderDeps(gateway),
    )

    const rank = result.diagnostics.graphRanks.find((r) => r.graphName === "SystemArchitecture")
    expect(rank?.status).toBe("invalid_response")
    expect(result.artifact.bundles[0]!.cards.some((card) => "score" in card)).toBe(false)
  })

  test("fails clearly when the focus card and required contract context exceed budget", async () => {
    const gateway = new FixtureGateway()
    await expect(
      buildAuditBundles(
        { cards: cardArtifact, graphs: graphArtifact, goals: goalArtifact },
        makeBuilderDeps(gateway, { tokenBudget: 96 }),
      ),
    ).rejects.toBeInstanceOf(BundleBudgetError)
  })

  test("caps state pivots per variable while preserving explicitly ranked cards", async () => {
    const gateway = new FixtureGateway({
      SystemArchitecture: JSON.stringify({ rankedNodeIds: ["n-withdraw"] }),
      AssetFlow: JSON.stringify({ rankedNodeIds: ["n-withdraw"] }),
      Authorization: JSON.stringify({ rankedNodeIds: ["n-withdraw"] }),
    })
    const result = await buildAuditBundles(
      { cards: cardArtifact, graphs: graphArtifact, goals: goalArtifact },
      makeBuilderDeps(gateway, { maxStateCardsPerVariable: 2 }),
    )
    const ids = new Set(result.artifact.bundles[0]!.cards.map((card) => card.id))

    expect(ids.has("src/Vault.sol:Vault.withdraw(address,uint256)")).toBe(true)
    expect(ids.has("src/Vault.sol:Vault.deposit()")).toBe(true)
    expect(ids.has("src/Vault.sol:Vault.previewBalance()")).toBe(false)
  })

  test("does not spend state-pivot capacity twice on a function that reads and writes the same variable", async () => {
    const gateway = new FixtureGateway({
      SystemArchitecture: JSON.stringify({ rankedNodeIds: ["n-withdraw"] }),
      AssetFlow: JSON.stringify({ rankedNodeIds: ["n-withdraw"] }),
      Authorization: JSON.stringify({ rankedNodeIds: ["n-withdraw"] }),
    })
    const result = await buildAuditBundles(
      { cards: cardArtifact, graphs: graphArtifact, goals: goalArtifact },
      makeBuilderDeps(gateway, { maxStateCardsPerVariable: 4 }),
    )
    const ids = new Set(result.artifact.bundles[0]!.cards.map((card) => card.id))

    expect(ids.has("src/Vault.sol:Vault.deposit()")).toBe(true)
    expect(ids.has("src/Vault.sol:Vault.reconcile(uint256)")).toBe(true)
    expect(ids.has("src/Vault.sol:Vault.previewBalance()")).toBe(true)
  })

  test("rejects artifacts that do not share a run and snapshot", async () => {
    const gateway = new FixtureGateway()
    const changed = structuredClone(graphArtifact)
    changed.snapshotId = "different-snapshot"
    await expect(buildAuditBundles(
      { cards: cardArtifact, graphs: changed, goals: goalArtifact },
      makeBuilderDeps(gateway),
    )).rejects.toThrow("B2 input links are invalid")
    expect(gateway.requests).toHaveLength(0)
  })
})
