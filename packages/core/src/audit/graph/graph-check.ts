import { CardsFileSchema, GraphsFileSchema, checkAuditArtifactLinks, type Graph } from "@harness/protocol"

function summarize(graphs: Graph[], cardsAvailable: number) {
  const refs = new Set<string>()
  let nodes = 0
  let edges = 0
  let isolatedNodes = 0
  let edgesWithoutCards = 0
  for (const graph of graphs) {
    const connected = new Set<string>()
    nodes += graph.nodes.length
    edges += graph.edges.length
    for (const edge of graph.edges) {
      connected.add(edge.from)
      connected.add(edge.to)
      if (!edge.cardIds.length) edgesWithoutCards++
      for (const id of edge.cardIds) refs.add(id)
    }
    for (const node of graph.nodes) {
      if (!connected.has(node.id)) isolatedNodes++
      for (const id of node.cardIds) refs.add(id)
    }
  }
  // Only validated graphs reach this point. Each node has at least one known card.
  return { cardsAvailable, cardsReferenced: refs.size, nodes, groundedNodes: nodes, isolatedNodes, edges, edgesWithoutCards }
}

export function checkGraphs(cardsInput: unknown, graphsInput: unknown) {
  const input = CardsFileSchema.safeParse(cardsInput)
  if (!input.success) throw new Error(`Invalid cards.json at ${input.error.issues[0].path.join(".")}`)
  const output = GraphsFileSchema.safeParse(graphsInput)
  if (!output.success) throw new Error(`Invalid graphs.json at ${output.error.issues[0].path.join(".")}`)
  const cards = input.data
  const graphs = output.data
  if (!cards.cards.length) throw new Error("Empty cards.json")
  if (cards.repo !== graphs.repo) throw new Error("Mismatched repo")
  const [issue] = checkAuditArtifactLinks({ cards, graphs })
  if (issue) throw new Error(`Invalid artifact link at ${issue.path}`)

  const focuses = new Set<string>()
  for (const [i, graph] of graphs.graphs.entries()) {
    const focus = graph.focus.trim().replace(/\s+/g, " ").toLowerCase()
    if (!focus || focuses.has(focus)) throw new Error(`Empty or duplicate graphs.${i}.focus`)
    focuses.add(focus)
  }
  return {
    total: summarize(graphs.graphs, cards.cards.length),
    graphs: graphs.graphs.map((graph) => ({ name: graph.name, ...summarize([graph], cards.cards.length) })),
  }
}
