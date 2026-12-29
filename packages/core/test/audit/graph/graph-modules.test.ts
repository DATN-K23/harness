import { expect, test } from "bun:test"
import { GraphsFileSchema, checkAuditArtifactLinks } from "@harness/protocol"
import { ScriptedModelGateway, textResponse } from "../../../src/testing"
import { defaults } from "../../../src/architecture-docs/build"
import { buildGraphView } from "../../../src/audit/graph/graph-builder"
import { discoverGraphViews } from "../../../src/audit/graph/graph-discovery"
import { readCards, graphCatalog } from "../../../src/audit/graph/graph-input"
import { isolated, merge, topics, type Topic, type View } from "../../../src/audit/graph/graph-merge"
import { runGraphBuild } from "../../../src/audit/graph/graph-runner"

const rawCards = await Bun.file(new URL("../../../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url)).json()
const cards = readCards(rawCards)

test("graph input validates cards, links and exposes a 1-based catalog", () => {
  expect(() => readCards(null)).toThrow("Invalid cards")
  expect(() => readCards({ ...cards, cards: [] })).toThrow("Invalid cards")
  const broken = structuredClone(cards)
  broken.cards[0].modifiers = ["src/Missing.sol:Missing.onlyOwner"]
  broken.cards[0].modifierNames = ["onlyOwner"]
  expect(() => readCards(broken)).toThrow("Invalid cards")
  expect(graphCatalog(cards).slice(0, 2)).toEqual([
    { n: 1, id: cards.cards[0].id, kind: cards.cards[0].kind },
    { n: 2, id: cards.cards[1].id, kind: cards.cards[1].kind },
  ])
  expect(graphCatalog(cards)).toHaveLength(57)
})

test("graph merge owns view validation, ordering and conflict-safe immutable updates", () => {
  const topic = topics([{ name: "SystemArchitecture", focus: "Components and relations" }], 4)[0]!
  const base: View = { ...topic, components: [], links: [] }
  const first = merge(base, {
    components: [
      { id: "Zeta", title: "Zeta contract", sources: [3] },
      { id: "Alpha", title: "Alpha contract", sources: [1] },
    ],
    links: [],
  }, 57)
  expect(base.components).toEqual([])
  expect(first.components.map((component) => component.id)).toEqual(["Alpha", "Zeta"])
  expect(isolated(first)).toEqual(["Alpha", "Zeta"])
  expect(() => merge(first, {
    components: [{ id: "Alpha", title: "Changed title", sources: [1] }],
    links: [],
  }, 57)).toThrow("Conflicting title")
  expect(first.components[0]!.title).toBe("Alpha contract")
  expect(() => merge(first, {
    components: [],
    links: [{ from: "Alpha", to: "Missing", relation: "calls", sources: [1] }],
  }, 57)).toThrow("Unknown link endpoint")
  expect(() => topics([
    { name: "SystemArchitecture", focus: "Same focus" },
    { name: "OtherView", focus: " same  focus " },
  ], 4)).toThrow("Duplicate name or focus")
})

test("graph discovery sends the catalog and selected limits, then validates returned topics", async () => {
  const requests: Array<{ data: unknown; identity: unknown }> = []
  const selected = await discoverGraphViews(
    { catalog: graphCatalog(cards), limit: 4 },
    async (_task, data, identity, parse) => {
      requests.push({ data, identity })
      return parse([
        { name: "SystemArchitecture", focus: "Components and relations" },
        { name: "AssetFlow", focus: "Movement of tokens across contracts" },
      ])
    },
  )
  expect(selected.map((topic) => topic.name)).toEqual(["SystemArchitecture", "AssetFlow"])
  expect(requests[0]!.data).toEqual({ catalog: graphCatalog(cards), limit: 4 })
  expect(requests[0]!.identity).toMatchObject({ limit: 4 })

  await expect(discoverGraphViews(
    { catalog: graphCatalog(cards), limit: 4 },
    async (_task, _data, _identity, parse) => parse([
      { name: "WrongFirst", focus: "Components" },
    ]),
  )).rejects.toThrow("First name must be SystemArchitecture")
})

test("graph builder loops rounds, stops on convergence and records isolated counts before and after", async () => {
  const topic: Topic = { name: "SystemArchitecture", focus: "Components and relations" }
  const updates = [
    {
      components: [
        { id: "Auction", title: "Auction contract", sources: [1] },
        { id: "Points", title: "Points token", sources: [2] },
      ],
      links: [],
    },
    {
      components: [{ id: "Auction", title: "Auction contract", sources: [2] }],
      links: [{ from: "Auction", to: "Points", relation: "transfers points", sources: [1, 2] }],
    },
    { components: [], links: [] },
  ]
  let round = 0
  const result = await buildGraphView({
    topic,
    rounds: 3,
    askRound: async (_round, current) => {
      const raw = structuredClone(updates[round++]!)
      return { next: merge(current, raw, 57), raw }
    },
  })
  expect(round).toBe(3)
  expect(result.view.components.map((component) => component.id)).toEqual(["Auction", "Points"])
  expect(result.view.links).toHaveLength(1)
  expect(result.rounds).toEqual([
    {
      round: 1,
      nodesBefore: 0,
      nodesAfter: 2,
      edgesBefore: 0,
      edgesAfter: 0,
      isolatedBefore: 0,
      isolatedAfter: 2,
      addedComponents: 2,
      addedRelationships: 0,
      duplicateUpdates: 0,
    },
    {
      round: 2,
      nodesBefore: 2,
      nodesAfter: 2,
      edgesBefore: 0,
      edgesAfter: 1,
      isolatedBefore: 2,
      isolatedAfter: 0,
      addedComponents: 0,
      addedRelationships: 1,
      duplicateUpdates: 1,
    },
    {
      round: 3,
      nodesBefore: 2,
      nodesAfter: 2,
      edgesBefore: 1,
      edgesAfter: 1,
      isolatedBefore: 0,
      isolatedAfter: 0,
      addedComponents: 0,
      addedRelationships: 0,
      duplicateUpdates: 0,
    },
  ])
  expect(result.stopReason).toBe("converged")
  expect(result.addedComponents).toBe(2)
  expect(result.addedRelationships).toBe(1)
  expect(result.duplicateUpdates).toBe(1)
  expect(result.referencedCards).toBe(2)
})

test("graph runner produces validated schema-v1 graphs with per-round manifest telemetry", async () => {
  const gateway = new ScriptedModelGateway([
    textResponse(JSON.stringify([{ name: "SystemArchitecture", focus: "Components and relations" }])),
    textResponse(JSON.stringify({
      components: [
        { id: "Auction", title: "Auction contract", sources: [1] },
        { id: "Points", title: "Points token", sources: [2] },
      ],
      links: [],
    })),
    textResponse(JSON.stringify({
      components: [],
      links: [{ from: "Auction", to: "Points", relation: "transfers points", sources: [1, 2] }],
    })),
  ])
  const result = await runGraphBuild(
    cards,
    { ...defaults, model: "fixture", context: 100000, output: 2048, rounds: 2, maxGraphs: 1 },
    gateway,
  )
  const graphs = GraphsFileSchema.parse(result.graphs)
  expect(graphs.graphs[0]!.name).toBe("SystemArchitecture")
  expect(checkAuditArtifactLinks({ cards, graphs })).toEqual([])
  expect(result.coverage.total).toEqual({
    cardsAvailable: 57,
    cardsReferenced: 2,
    nodes: 2,
    groundedNodes: 2,
    isolatedNodes: 0,
    edges: 1,
    edgesWithoutCards: 0,
  })
  expect(result.manifest.graph.telemetry.views).toEqual([
    {
      name: "SystemArchitecture",
      roundsExecuted: 2,
      stopReason: "max_rounds",
      rounds: [
        {
          round: 1,
          nodesBefore: 0,
          nodesAfter: 2,
          edgesBefore: 0,
          edgesAfter: 0,
          isolatedBefore: 0,
          isolatedAfter: 2,
          addedComponents: 2,
          addedRelationships: 0,
          duplicateUpdates: 0,
        },
        {
          round: 2,
          nodesBefore: 2,
          nodesAfter: 2,
          edgesBefore: 0,
          edgesAfter: 1,
          isolatedBefore: 2,
          isolatedAfter: 0,
          addedComponents: 0,
          addedRelationships: 1,
          duplicateUpdates: 0,
        },
      ],
    },
  ])
  expect(result.manifest.graph.telemetry.totalModelCalls).toBe(3)
})
