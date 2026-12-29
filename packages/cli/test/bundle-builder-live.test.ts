import { readFileSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, onTestFinished, test } from "bun:test"
import { buildAuditBundles } from "@harness/core"
import { RealModelGateway } from "@harness/llm"
import { CardsFileSchema, GoalsFileSchema, GraphsFileSchema, checkAuditArtifactLinks } from "@harness/protocol"

const fixture = (name: string): unknown => {
  const path = new URL(`../../core/test/audit/fixtures/${name}.json`, import.meta.url)
  return JSON.parse(readFileSync(path, "utf8"))
}

// Opt in explicitly. Ordinary CI and local test runs must never contact a provider.
test.skipIf(process.env.HARNESS_B2_LIVE_TEST !== "1")("B2 receives a usable ranking from a real model", async () => {
  const { MODEL_API_KEY: apiKey, MODEL_NAME: model, MODEL_BASE_URL: baseURL } = process.env
  if (!model || !apiKey) throw new Error("The live B2 test requires MODEL_NAME and MODEL_API_KEY")

  const cards = CardsFileSchema.parse(fixture("cards"))
  const graphs = GraphsFileSchema.parse(fixture("graphs"))
  const goals = GoalsFileSchema.parse(fixture("goals"))
  const goal = goals.goals[0]!
  goal.graphNames = ["AssetFlow"]
  goal.question = "Which operations read or update the stored balance?"
  const gateway = new RealModelGateway({ apiKey, model, baseURL, timeoutMs: 30_000 })
  const runsDir = await mkdtemp(join(tmpdir(), "harness-b2-live-"))
  onTestFinished(() => rm(runsDir, { recursive: true, force: true }))
  const { artifact, diagnostics } = await buildAuditBundles(
    { cards, graphs, goals },
    { gateway, model, profileId: model, runsDir, options: { maxOutputTokens: 1_024 } },
  )

  expect(diagnostics.graphRanks).toEqual([
    { goalId: goal.id, graphName: "AssetFlow", status: "succeeded", rejectedNodeCount: 0 },
  ])
  const bundle = artifact.bundles[0]!
  const reasons = bundle.cards.flatMap((card) => card.why)
  expect(reasons.some((r) => r.source === "graph" && r.graph === "AssetFlow" && r.rank === 1)).toBe(true)
  expect(bundle.tokenEstimate).toBeLessThanOrEqual(bundle.tokenBudget)
  expect(checkAuditArtifactLinks({ cards, graphs, goals, bundles: artifact })).toEqual([])
}, 35_000)
