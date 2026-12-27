import { expect, test } from "bun:test"
import { GraphsFileSchema, checkAuditArtifactLinks } from "@harness/protocol"
import { checkGraphs } from "../../src/audit/graph/graph-check"
import { cardsContentDigest } from "../../src/architecture-docs/cache"
import { createGraphHandoff, exportGraphs } from "../../src/architecture-docs/graphs"
import { readCards, type View } from "../../src/architecture-docs/views"
import { digestOf } from "../../src/util/digest"

const rawCards = await Bun.file(new URL("../../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url)).json()
const cards = readCards(rawCards)

const settings = {
  maxGraphs: 4,
  rounds: 2,
  maxRepairs: 1,
  temperature: 0,
  version: 2,
  promptDigest: "sha256:" + "a".repeat(64),
  model: "claude-haiku-5-5",
  provider: "opencode-go",
  endpointDigest: "sha256:" + "b".repeat(64),
  context: 872000,
  output: 4096,
  timeoutMs: 60000,
  outputField: "max_tokens" as const,
  effort: null,
  inputPrice: null,
  outputPrice: null,
  slither: true,
  verifyEvidence: false,
  apiKey: "sk-should-never-be-recorded",
}

const views: View[] = [
  {
    name: "SystemArchitecture",
    focus: "Components and structural relationships",
    components: [
      { id: "Zeta", title: "Zeta contract", sources: [3, 1, 3] },
      { id: "Alpha", title: "Alpha contract", sources: [2] },
    ],
    links: [{ from: "Zeta", to: "Alpha", relation: "calls", sources: [3, 1] }],
  },
  {
    name: "AssetFlow",
    focus: "Asset movement between contracts",
    components: [{ id: "Alpha", title: "Alpha contract", sources: [2] }],
    links: [],
  },
]

const usage = { promptTokens: 100, completionTokens: 20, totalTokens: 120, costUsd: 0.25 }
const attempts = [
  { phase: "discovery", retry: 0, latencyMs: 5, tokens: 10 },
  { phase: "SystemArchitecture/1", retry: 0, latencyMs: 5, tokens: 30 },
  { phase: "SystemArchitecture/2", retry: 1, latencyMs: 5, tokens: 40 },
  { phase: "AssetFlow/1", retry: 0, latencyMs: 5, tokens: 25 },
]

test("exports deterministic schema-v1 graphs with sorted nodes, edges, cardIds and protocol producer metadata", () => {
  const handoff = createGraphHandoff(cards, { views, usage, attempts }, settings)
  const parsed = GraphsFileSchema.parse(handoff.graphs)
  expect(parsed.schemaVersion).toBe(1)
  expect(parsed.runId).toBe(cards.runId)
  expect(parsed.snapshotId).toBe(cards.snapshotId)
  expect(parsed.repo).toBe(cards.repo)
  expect(parsed.producer).toMatchObject({
    stage: "graph",
    model: "claude-haiku-5-5",
    flags: {
      maxGraphs: 4,
      rounds: 2,
      maxRepairs: 1,
      temperature: 0,
      version: 2,
      slither: true,
      verifyEvidence: false,
      mergeVersion: 1,
      extractionMethod: "slither",
    },
  })
  expect(parsed.graphs.map((g) => g.name)).toEqual(["SystemArchitecture", "AssetFlow"])
  const system = parsed.graphs[0]
  expect(system.nodes.map((n) => n.id)).toEqual(["Alpha", "Zeta"])
  expect(system.nodes[1]).toEqual({
    id: "Zeta",
    type: "component",
    title: "Zeta contract",
    cardIds: [cards.cards[0].id, cards.cards[2].id].sort(),
  })
  expect(system.edges).toEqual([
    {
      from: "Zeta",
      to: "Alpha",
      type: "calls",
      cardIds: [cards.cards[0].id, cards.cards[2].id].sort(),
    },
  ])
  expect(checkAuditArtifactLinks({ cards, graphs: parsed })).toEqual([])

  const second: string[] = []
  for (let i = 0; i < 2; i++) second.push(JSON.stringify(exportGraphs(cards, views, settings)))
  expect(second[0]).toBe(second[1])
  expect(second[0]).toBe(JSON.stringify(handoff.graphs))
})

test("records shared run graph metadata, config snapshot, safe telemetry and manifest digest", () => {
  const handoff = createGraphHandoff(cards, { views, usage, attempts }, settings)
  const graph = handoff.manifest.graph
  expect(handoff.manifest.runId).toBe(cards.runId)
  expect(handoff.manifest.snapshotId).toBe(cards.snapshotId)
  expect(handoff.manifest.repo).toBe(cards.repo)
  expect(handoff.manifest.digest).toBe(
    digestOf({
      cards,
      graphs: handoff.graphs,
      runId: handoff.manifest.runId,
      snapshotId: handoff.manifest.snapshotId,
      repo: handoff.manifest.repo,
      graph,
    }),
  )
  expect(graph).toMatchObject({
    artifactSchemaVersion: 1,
    producer: handoff.graphs.producer,
    mergeVersion: 1,
    extractionMethod: "slither",
    inputDigest: cardsContentDigest(cards),
    cardsDigest: digestOf(cards),
    cardCount: 57,
    snapshotId: cards.snapshotId,
    repo: cards.repo,
    prompt: { version: 2, digest: settings.promptDigest },
    limits: { maxGraphs: 4, rounds: 2, maxRepairs: 1, context: 872000, output: 4096, timeoutMs: 60000 },
    generation: {
      model: "claude-haiku-5-5",
      provider: "opencode-go",
      endpointDigest: settings.endpointDigest,
      temperature: 0,
      effort: null,
      output: 4096,
      outputField: "max_tokens",
      inputPrice: null,
      outputPrice: null,
    },
    telemetry: {
      status: "completed",
      stopReason: "completed",
      totalModelCalls: 4,
      retryCount: 1,
      usage,
      views: [
        { name: "SystemArchitecture", roundsExecuted: 2, stopReason: "completed" },
        { name: "AssetFlow", roundsExecuted: 1, stopReason: "completed" },
      ],
    },
  })
  expect(JSON.stringify(handoff.manifest)).not.toContain("sk-should-never-be-recorded")
  expect(JSON.stringify(handoff.graphs)).not.toContain("sk-should-never-be-recorded")
  expect(handoff.coverage).toEqual(checkGraphs(cards, handoff.graphs))
  expect(handoff.coverage.total).toMatchObject({ nodes: 3, edges: 1, cardsReferenced: 3 })
})

test("reuses graph bodies for a new runId while binding input, header and model in the manifest", () => {
  const original = createGraphHandoff(cards, { views, usage, attempts }, settings)
  const renamed = createGraphHandoff({ ...cards, runId: "another-run" }, { views, usage, attempts }, settings)
  expect(renamed.graphs.graphs).toEqual(original.graphs.graphs)
  expect(renamed.graphs.runId).toBe("another-run")
  expect(renamed.manifest.graph.inputDigest).toBe(original.manifest.graph.inputDigest)
  expect(renamed.manifest.digest).not.toBe(original.manifest.digest)

  const changedModel = createGraphHandoff(cards, { views, usage, attempts }, { ...settings, model: "other-model" })
  expect(changedModel.graphs.producer.model).toBe("other-model")
  expect(changedModel.manifest.graph.generation.model).toBe("other-model")
  expect(changedModel.manifest.digest).not.toBe(original.manifest.digest)

  const changedCards = structuredClone(cards)
  changedCards.cards[0].code += "\n// changed"
  const changed = createGraphHandoff(changedCards, { views, usage, attempts }, settings)
  expect(changed.manifest.graph.inputDigest).not.toBe(original.manifest.graph.inputDigest)
  expect(changed.manifest.digest).not.toBe(original.manifest.digest)
})

test("rejects unknown sources, duplicate focus and invalid graph headers with safe paths", () => {
  expect(() => exportGraphs(cards, [{ ...views[0], components: [{ id: "Bad", title: "Bad", sources: [58] }], links: [] }]))
    .toThrow("graphs.0.nodes.0.cardIds")
  expect(() => exportGraphs(cards, [views[0], { ...views[1], focus: " COMPONENTS AND STRUCTURAL RELATIONSHIPS " }]))
    .toThrow("graphs.1.focus")
  expect(() => exportGraphs(cards, [views[1], views[0]])).toThrow("Invalid graphs.json at graphs.0.name")
  expect(() => exportGraphs(cards, [{ ...views[0], name: "Wrong Name" }])).toThrow("Invalid graphs.json at graphs.0.name")
  expect(() => exportGraphs(cards, [{ ...views[0], components: [] }])).toThrow("Invalid graphs.json at graphs.0.nodes")
  expect(() => exportGraphs(cards, [{ ...views[0], links: [{ from: "Zeta", to: "Missing", relation: "calls", sources: [1] }] }]))
    .toThrow("graphs.0.edges.0")
})
