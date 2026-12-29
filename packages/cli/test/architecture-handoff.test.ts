import { afterEach, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { GraphsFileSchema, type ModelGatewayPort } from "@harness/protocol"
import { checkGraphs, digestOf } from "@harness/core"
import { runArchitectureBuild } from "../src/architecture/main"
import { runArchitectureExport } from "../src/architecture/export"
import { runCli } from "../src/index"

const cardsPath = new URL("../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url).pathname
const root = new URL("../../../", import.meta.url).pathname

const tempDirs: string[] = []
afterEach(async () => {
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true })
})

const testEnv = {
  DATABASE_URL: "local",
  PROVIDER_NAME: "opencode-go",
  OPENCODE_GO_API_KEY: "oc_sk_test_dummy_key_1234567890",
  OPENCODE_GO_MODEL: "claude-haiku-5-5",
  MODEL_MAX_CONTEXT_TOKENS: "872000",
  MODEL_MAX_OUTPUT_TOKENS: "4096",
  MODEL_TIMEOUT_MS: "60000",
  MODEL_REASONING_EFFORT: "low",
}

const view = { name: "SystemArchitecture", focus: "Components and relations" }
const update = {
  components: [
    { id: "Auction", title: "Auction contract", sources: [1, 3] },
    { id: "Factory", title: "Factory contract", sources: [2] },
  ],
  links: [{ from: "Factory", to: "Auction", relation: "creates", sources: [2, 1] }],
}

function makeGateway(responses: unknown[]) {
  let calls = 0
  const gateway: ModelGatewayPort = {
    async executeAttempt(req) {
      const idx = calls++
      return {
        attemptId: `${req.runId}:${req.stepIndex}:${req.attemptIndex}`,
        finishReason: "stop",
        content: JSON.stringify(responses[idx]),
        latencyMs: 7,
        usage: { promptTokens: 50, completionTokens: 10, totalTokens: 60, costUsd: 0, pricing: "unpriced" },
      }
    },
  }
  return { gateway, calls: () => calls }
}

async function buildFixture(rootDir: string) {
  const src = join(rootDir, "src")
  const g = makeGateway([[view], update])
  await runArchitectureBuild(["--cards", cardsPath, "--out", src, "--rounds", "1", "--slither"], {
    env: testEnv,
    gateway: g.gateway,
    silent: true,
  })
  expect(g.calls()).toBe(2)
  return src
}

test("CLI export writes valid cards.json, graphs.json, run config and coverage report from an architecture artifact", async () => {
  const rootDir = await mkdtemp(join(tmpdir(), "arch-handoff-"))
  tempDirs.push(rootDir)
  const src = await buildFixture(rootDir)
  const out = join(rootDir, "handoff")

  const result = await runArchitectureExport(["--cards", cardsPath, "--input", src, "--out", out], { silent: true })
  expect(result.cacheHit).toBe(false)
  expect(result.graphs).toBe(1)
  expect(result.coverage.total).toMatchObject({
    cardsAvailable: 57,
    cardsReferenced: 3,
    nodes: 2,
    groundedNodes: 2,
    isolatedNodes: 0,
    edges: 1,
    edgesWithoutCards: 0,
  })

  const cardsRaw = await Bun.file(join(out, "cards.json")).json()
  const graphsRaw = await Bun.file(join(out, "graphs.json")).json()
  const configRaw = await Bun.file(join(out, "config.json")).json()
  const coverageRaw = await Bun.file(join(out, "coverage.json")).json()
  const graphs = GraphsFileSchema.parse(graphsRaw)
  expect(cardsRaw).toEqual(await Bun.file(cardsPath).json())
  expect(graphs.runId).toBe(cardsRaw.runId)
  expect(graphs.snapshotId).toBe(cardsRaw.snapshotId)
  expect(graphs.repo).toBe(cardsRaw.repo)
  expect(graphs.producer).toMatchObject({
    stage: "graph",
    model: "claude-haiku-5-5",
    flags: { slither: true, verifyEvidence: false, maxGraphs: 4, rounds: 1, mergeVersion: 1, extractionMethod: "slither" },
  })
  expect(graphs.graphs[0].nodes).toEqual([
    { id: "Auction", type: "component", title: "Auction contract", cardIds: [cardsRaw.cards[0].id, cardsRaw.cards[2].id].sort() },
    { id: "Factory", type: "component", title: "Factory contract", cardIds: [cardsRaw.cards[1].id] },
  ])
  expect(checkGraphs(cardsRaw, graphsRaw)).toEqual(coverageRaw)
  expect(configRaw).toMatchObject({
    runId: cardsRaw.runId,
    snapshotId: cardsRaw.snapshotId,
    repo: cardsRaw.repo,
    graph: {
      artifactSchemaVersion: 1,
      producer: graphs.producer,
      mergeVersion: 1,
      extractionMethod: "slither",
      cardCount: 57,
      prompt: { version: 2, digest: graphs.producer.flags.promptDigest },
      limits: { maxGraphs: 4, rounds: 1, maxRepairs: 1, context: 872000, output: 4096, timeoutMs: 60000 },
      generation: { model: "claude-haiku-5-5", provider: "opencode-go", output: 4096, outputField: "max_tokens" },
      telemetry: {
        status: "completed",
        stopReason: "completed",
        totalModelCalls: 2,
        retryCount: 0,
        usage: { promptTokens: 100, completionTokens: 20, totalTokens: 120, costUsd: null },
        views: [{ name: "SystemArchitecture", roundsExecuted: 1, stopReason: "max_rounds" }],
      },
    },
  })
  expect(configRaw.graph.inputDigest).toMatch(/^sha256:[0-9a-f]{64}$/)
  expect(JSON.stringify(configRaw)).not.toContain("oc_sk_test_dummy_key")
})

test("graph export is available through the main CLI and help", async () => {
  const rootDir = await mkdtemp(join(tmpdir(), "arch-handoff-cli-"))
  tempDirs.push(rootDir)
  const src = await buildFixture(rootDir)
  const out = join(rootDir, "handoff")
  const stdout: string[] = []
  const stderr: string[] = []
  const status = await runCli(["graph", "--", "export", "--cards", cardsPath, "--input", src, "--out", out], {
    env: {},
    cwd: root,
    useSharedServer: true,
    stdout: (s) => stdout.push(s),
    stderr: (s) => stderr.push(s),
  })
  expect(status).toBe(0)
  expect(stderr.join("")).toBe("")
  expect(stdout.join("")).toContain("Exported 1 graphs")
  expect(await Bun.file(join(out, "graphs.json")).exists()).toBe(true)
  expect(await Bun.file(join(out, "cards.json")).exists()).toBe(true)

  const helpOut: string[] = []
  const helpStatus = await runCli(["graph", "--help"], {
    env: {},
    cwd: root,
    useSharedServer: true,
    stdout: (s) => helpOut.push(s),
    stderr: () => {},
  })
  expect(helpStatus).toBe(0)
  expect(helpOut.join("")).toContain("export --cards FILE --input DIR --out DIR")
})

test("handoff export caches identical output, rejects tampered or changed inputs, and keeps old runs intact for a new runId", async () => {
  const rootDir = await mkdtemp(join(tmpdir(), "arch-handoff-cache-"))
  tempDirs.push(rootDir)
  const src = await buildFixture(rootDir)
  const out = join(rootDir, "handoff")

  const first = await runArchitectureExport(["--cards", cardsPath, "--input", src, "--out", out], { silent: true })
  expect(first.cacheHit).toBe(false)
  const snapshot = async (name: string) => readFile(join(out, name), "utf8")
  const [cards1, graphs1, config1, coverage1] = await Promise.all(
    ["cards.json", "graphs.json", "config.json", "coverage.json"].map(snapshot),
  )

  const second = await runArchitectureExport(["--cards", cardsPath, "--input", src, "--out", out], { silent: true })
  expect(second.cacheHit).toBe(true)
  expect(second.coverage).toEqual(first.coverage)
  expect(await snapshot("graphs.json")).toBe(graphs1)
  expect(await snapshot("cards.json")).toBe(cards1)
  expect(await snapshot("config.json")).toBe(config1)
  expect(await snapshot("coverage.json")).toBe(coverage1)

  const graphsPath = join(out, "graphs.json")
  await writeFile(graphsPath, graphs1.replace('"title": "Auction contract"', '"title": "Tampered"'))
  await expect(runArchitectureExport(["--cards", cardsPath, "--input", src, "--out", out], { silent: true }))
    .rejects.toThrow("Output differs")
  await writeFile(graphsPath, graphs1)

  const tamperedGraphs = JSON.parse(graphs1)
  tamperedGraphs.graphs[0].nodes[0].title = "Tampered"
  await writeFile(graphsPath, JSON.stringify(tamperedGraphs, null, 2) + "\n")
  const tamperedConfig = JSON.parse(config1)
  const { digest: _digest, ...base } = tamperedConfig
  tamperedConfig.digest = digestOf({ cards: JSON.parse(cards1), graphs: tamperedGraphs, ...base })
  await writeFile(join(out, "config.json"), JSON.stringify(tamperedConfig, null, 2) + "\n")
  await expect(runArchitectureExport(["--cards", cardsPath, "--input", src, "--out", out], { silent: true }))
    .rejects.toThrow("Output differs")
  await writeFile(graphsPath, graphs1)
  await writeFile(join(out, "config.json"), config1)

  const changedCardsPath = join(rootDir, "changed.cards.json")
  const changedCards = await Bun.file(cardsPath).json()
  changedCards.cards[0].code += "\n// changed"
  await writeFile(changedCardsPath, JSON.stringify(changedCards))
  await expect(runArchitectureExport(["--cards", changedCardsPath, "--input", src, "--out", out], { silent: true }))
    .rejects.toThrow("Architecture or cards digest mismatch")
  expect(await snapshot("graphs.json")).toBe(graphs1)

  // Build a separate source dir with the same artifact but a changed model in its manifest.
  const changedSrc = join(rootDir, "src-model")
  await Bun.write(join(changedSrc, "architecture.json"), await readFile(join(src, "architecture.json")))
  await Bun.write(join(changedSrc, "architecture.md"), await readFile(join(src, "architecture.md")))
  const changedManifest = JSON.parse(await readFile(join(src, "config.json"), "utf8"))
  changedManifest.config.settings.model = "other-model"
  await writeFile(join(changedSrc, "config.json"), JSON.stringify(changedManifest))
  await expect(runArchitectureExport(["--cards", cardsPath, "--input", changedSrc, "--out", out], { silent: true }))
    .rejects.toThrow("Output differs")

  await expect(runArchitectureExport(["--cards", cardsPath, "--input", src, "--out", out, "--no-cache"], { silent: true }))
    .rejects.toThrow("Choose a new directory")

  const renamedPath = join(rootDir, "renamed.cards.json")
  const renamed = await Bun.file(cardsPath).json()
  renamed.runId = "fjord-run-2"
  await writeFile(renamedPath, JSON.stringify(renamed))
  const out2 = join(rootDir, "handoff-run-2")
  const rerun = await runArchitectureExport(["--cards", renamedPath, "--input", src, "--out", out2], { silent: true })
  expect(rerun.cacheHit).toBe(false)
  const graphs2 = await Bun.file(join(out2, "graphs.json")).json()
  expect(graphs2.runId).toBe("fjord-run-2")
  expect(graphs2.graphs).toEqual(JSON.parse(graphs1).graphs)
  expect(graphs2.snapshotId).toBe(cards1 && JSON.parse(cards1).snapshotId)
  expect(await snapshot("graphs.json")).toBe(graphs1)
  expect(await snapshot("config.json")).toBe(config1)
})
