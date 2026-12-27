import { expect, test } from "bun:test"
import { coverageOf, extract } from "../src/architecture/facts"
import { project, withInspector } from "../src/architecture/graphify"
import { readCards } from "../src/architecture/views"

const cards = readCards(await Bun.file(new URL("../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url)).json())
const { views } = await Bun.file(new URL("../../../docs/architecture/fjord/architecture.json", import.meta.url)).json()

test("Fjord keeps separate views, parallel links, and original citation counts", () => {
  const { graph, coverage } = project(views, cards)
  const ids = new Set(graph.nodes.map(n => n.id))
  expect(ids.size).toBe(32)
  expect(graph.links.every(l => ids.has(l.source) && ids.has(l.target))).toBe(true)
  expect(graph.links.filter(l => l.confidence === "INFERRED")).toHaveLength(42)
  expect(graph.links.filter(l => l.confidence === "EXTRACTED")).toHaveLength(28)
  expect(graph.links.filter(l => l.source === "AuctionLifecycle:Bidder" && l.target === "AuctionLifecycle:FjordAuction")).toHaveLength(2)
  expect(coverage).toContain("33/57")
  expect(coverage).toContain("24 card")
  expect(JSON.stringify(graph)).not.toContain(cards.cards[0].code)
})

test("refuse mismatched card indices and missing endpoints", () => {
  const [view] = structuredClone(views)
  view.links[0].sources = [58]
  expect(() => project([view], cards)).toThrow("Unknown source")
  view.links[0].sources = [1]
  view.links[0].to = "Missing"
  expect(() => project([view], cards)).toThrow("endpoint")
})

test("inspector includes card lines without embedding raw markup", () => {
  const { graph } = project(views, cards)
  graph.nodes[0].description = "</script><b>"
  const html = withInspector("<body><script>function showInfo(){}</script></body>", graph.nodes, cards)
  expect(html).toContain("#1 · src/FjordAuction.sol:FjordAuction#header · L13–119")
  expect(html).not.toContain("</script><b>")
  expect(() => withInspector("", graph.nodes, cards)).toThrow("inspector")
})

test("Slither projection uses only source cards and never upgrades model claims", () => {
  const layer = extract(cards)
  const { graph } = project(views, cards, layer)
  const facts = graph.links.filter(l => l.confidence === "EXTRACTED")
  expect(facts).toHaveLength(layer.links.length)
  expect(facts.every(l => l.source_file === "cards.json" && l.sources.length)).toBe(true)
  expect(graph.links.filter(l => l.confidence === "INFERRED")).toHaveLength(42)
  expect(coverageOf(layer, views).inferred).toHaveLength(33)
  expect(coverageOf(layer, views).combined).toHaveLength(57)
  for (const link of layer.links) {
    for (const source of link.sources) {
      const card = cards.cards[source - 1]
      expect(card.contract).toBe(link.from)
      expect(card[link.field].length).toBeGreaterThan(0)
    }
  }
  layer.links[0].sources.push(55)
  expect(() => project(views, cards, layer)).toThrow("Invalid Slither facts")
})
