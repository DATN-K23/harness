import { expect, test } from "bun:test"
import { checkGraphs } from "../../../src/audit/graph/graph-check"

const cards = await Bun.file(new URL("../../../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url)).json()
const { schemaVersion, repo, runId, snapshotId } = cards
const node = {
  id: "auction",
  title: "FjordAuction",
  type: "contract",
  cardIds: ["src/FjordAuction.sol:FjordAuction#header"],
}
const graph = { name: "SystemArchitecture", focus: "Components", nodes: [node], edges: [] }
const file = { schemaVersion, repo, runId, snapshotId, producer: { stage: "graph" }, graphs: [graph] }

test("Fjord example references one of 57 cards", () => {
  expect(checkGraphs(cards, file).total).toEqual({
    cardsAvailable: 57, cardsReferenced: 1, nodes: 1, groundedNodes: 1, isolatedNodes: 1, edges: 0, edgesWithoutCards: 0,
  })
})

test("counts nodes per graph and cards once across graphs", () => {
  const other = {
    ...graph, name: "Interfaces", focus: "Interfaces",
    nodes: [node, { ...node, id: "second" }],
    edges: [{ from: "auction", to: "second", type: "related" }],
  }
  const report = checkGraphs(cards, { ...file, graphs: [graph, other] })
  expect(report.total).toMatchObject({ cardsReferenced: 1, nodes: 3, isolatedNodes: 1, edgesWithoutCards: 1 })
  expect(report.graphs[1].isolatedNodes).toBe(0)
})

for (const key of ["repo", "runId", "snapshotId"]) {
  test(`reject mismatched ${key}`, () => {
    expect(() => checkGraphs(cards, { ...file, [key]: "other" })).toThrow(key)
  })
}

test("reject unknown card without echoing the value", () => {
  const bad = { ...node, cardIds: ["src/Missing.sol:Missing#header"] }
  expect(() => checkGraphs(cards, { ...file, graphs: [{ ...graph, nodes: [bad] }] })).toThrow(/cardIds\.0$/)
})

test("reject normalized duplicate focus", () => {
  const other = { ...graph, name: "Other", focus: " COMPONENTS " }
  expect(() => checkGraphs(cards, { ...file, graphs: [graph, other] })).toThrow("focus")
})
