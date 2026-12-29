import { access, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  BundlesFileSchema,
  CardsFileSchema,
  GraphsFileSchema,
  GoalsFileSchema,
  checkAuditArtifactLinks,
  type ModelAttemptRequest,
  type ModelAttemptResponse,
  type ModelGatewayPort,
} from "../../../packages/protocol/src/index.ts"
import { buildAuditBundles, type BundleBuilderDeps } from "../../../packages/core/src/audit/bundle-builder.ts"

const handoverDir = dirname(fileURLToPath(import.meta.url))
const inputDir = join(handoverDir, "inputs")
const outputRoot = join(handoverDir, "output")
const cards = CardsFileSchema.parse(JSON.parse(await readFile(join(inputDir, "cards.json"), "utf8")))
const graphs = GraphsFileSchema.parse(JSON.parse(await readFile(join(inputDir, "graphs.json"), "utf8")))
const actualGoalsPath = join(inputDir, "goals.json")
let goals: ReturnType<typeof GoalsFileSchema.parse>
let goalInput: string
try {
  await access(actualGoalsPath)
  goals = GoalsFileSchema.parse(JSON.parse(await readFile(actualGoalsPath, "utf8")))
  goalInput = "B1 artifact from inputs/goals.json"
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  const entryCard = cards.cards.find((card) => card.symbol === "FjordAuction.bid")
  if (!entryCard) throw new Error("The Fjord Card artifact does not contain FjordAuction.bid")
  goals = GoalsFileSchema.parse({
    schemaVersion: cards.schemaVersion,
    runId: cards.runId,
    snapshotId: cards.snapshotId,
    repo: cards.repo,
    producer: {
      stage: "goal",
      model: "locally-authored-smoke-goal",
      flags: { source: "B2 handover smoke input", usesB1Artifact: false },
    },
    goals: [
      {
        id: "G-01",
        entryCardId: entryCard.id,
        steps: [
          {
            n: 1,
            startLine: entryCard.startLine,
            endLine: entryCard.endLine,
            action: "Check bid conditions, update auction accounting, and transfer bid tokens",
            kind: "StateWrite",
            stateReads: entryCard.readsState,
            stateWrites: entryCard.writesState,
            calls: entryCard.calls,
            guards: entryCard.modifierNames,
          },
        ],
        question: "Do bid checks, accounting updates, and token transfers preserve the auction invariants?",
        targetSteps: [1],
        focusCardIds: [entryCard.id],
        graphNames: graphs.graphs.map((graph) => graph.name),
        priors: [],
      },
    ],
  })
  await writeFile(join(inputDir, "goals-smoke.json"), JSON.stringify(goals, null, 2) + "\n", "utf8")
  goalInput = "locally-authored smoke goal saved as inputs/goals-smoke.json"
}

class DeterministicGraphRanker implements ModelGatewayPort {
  requests = 0

  async executeAttempt(request: ModelAttemptRequest): Promise<ModelAttemptResponse> {
    this.requests += 1
    const userItem = request.items.find((item) => item.type === "candidate_finding")
    const prompt = JSON.parse(userItem?.content ?? "{}") as {
      goal?: { focusCardIds?: string[] }
      graph?: { nodes?: Array<{ id: string; cardIds: string[] }> }
    }
    const focusCardIds = new Set(prompt.goal?.focusCardIds ?? [])
    const rankedNodeIds = (prompt.graph?.nodes ?? [])
      .filter((node) => node.cardIds.some((cardId) => focusCardIds.has(cardId)))
      .slice(0, 3)
      .map((node) => node.id)
    return {
      attemptId: "b2-smoke-" + request.stepIndex,
      finishReason: "stop",
      content: JSON.stringify({ rankedNodeIds }),
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 },
      latencyMs: 0,
    }
  }
}

const gateway = new DeterministicGraphRanker()
const model = "deterministic-mock-fjord-smoke"
const deps: BundleBuilderDeps = {
  gateway,
  profileId: "b2-handover-smoke",
  model,
  runsDir: outputRoot,
}
const result = await buildAuditBundles({ cards, graphs, goals }, deps)
const rankFailures = result.diagnostics.graphRanks.filter((rank) => rank.status !== "succeeded")
if (rankFailures.length > 0) throw new Error("B2 graph ranking failed: " + JSON.stringify(rankFailures))
if (result.artifact.bundles.length !== goals.goals.length) {
  throw new Error("B2 did not create one bundle for each goal")
}

const outputPath = join(outputRoot, cards.runId, "bundles.json")
const persistedArtifact = BundlesFileSchema.parse(JSON.parse(await readFile(outputPath, "utf8")))
const linkIssues = checkAuditArtifactLinks({ cards, graphs, goals, bundles: persistedArtifact })
if (linkIssues.length > 0) throw new Error("B2 output link validation failed: " + JSON.stringify(linkIssues))

const bundle = persistedArtifact.bundles[0]
const summary = {
  date: new Date().toISOString(),
  sourceCommit: "origin/dev@059cc03",
  sourceArtifacts: [
    "runs/sample-fjord/cards.json",
    "runs/sample-fjord/graphs.json",
  ],
  goalInput,
  gateway: "deterministic mock, no provider request",
  model: persistedArtifact.producer.model,
  runId: persistedArtifact.runId,
  snapshotId: persistedArtifact.snapshotId,
  repo: persistedArtifact.repo,
  cardCount: cards.cards.length,
  graphCount: graphs.graphs.length,
  graphRanks: result.diagnostics.graphRanks,
  gatewayRequestCount: gateway.requests,
  bundleCount: persistedArtifact.bundles.length,
  bundleCardCount: bundle?.cards.length ?? 0,
  bundleTokenEstimate: bundle?.tokenEstimate ?? 0,
  linkIssues,
  output: "output/" + cards.runId + "/bundles.json",
}
const summaryDirectory = join(outputRoot, cards.runId)
await writeFile(join(summaryDirectory, "run-summary.json"), JSON.stringify(summary, null, 2) + "\n", "utf8")
console.log(JSON.stringify(summary, null, 2))
