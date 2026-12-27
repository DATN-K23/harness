import { expect, test } from "bun:test"
import { runCli } from "../src/index"

const cards = "docs/audit/samples/2024-08-fjord.cards.json"
const example = "docs/audit/samples/2024-08-fjord.example.graphs.json"
const root = new URL("../../../", import.meta.url).pathname
async function run(...args: string[]) {
  const out: string[] = []
  const err: string[] = []
  const status = await runCli(["graph", ...args], {
    env: {}, cwd: root, useSharedServer: true,
    stdout: s => out.push(s), stderr: s => err.push(s),
    gatewayFactory() { throw Error("Unexpected gateway") },
  })
  return { status, out: out.join("\n"), err: err.join("\n") }
}

test("graph check validates the sample relative to the caller without a provider", async () => {
  const result = await run("--", "check", "--cards", cards, "--graphs", example)
  expect(result.status).toBe(0)
  expect(JSON.parse(result.out).total).toMatchObject({ nodes: 1, edges: 0, cardsReferenced: 1, cardsAvailable: 57 })
})

test("graph check rejects an architecture document as a protocol file", async () => {
  const result = await run("check", "--cards", cards, "--graphs", "docs/architecture/fjord-verified/architecture.json")
  expect(result.status).toBe(1)
  expect(result.err).toContain("Invalid graphs.json")
})

test("graph help and local dispatch do not need the shared server", async () => {
  const help = await run("--help")
  expect(help.status).toBe(0)
  for (const action of ["build", "verify-v2", "verify-v3", "graphify", "export", "check"]) {
    expect(help.out).toContain(action)
    const result = await run(action)
    expect(result.status).toBe(1)
    expect(result.err).toContain("--cards")
  }
  expect((await run("unknown")).status).toBe(1)
})

test("committed Fjord handoff pair is valid protocol v1 with actual coverage report", async () => {
  const result = await run("check", "--cards", "runs/sample-fjord/cards.json", "--graphs", "runs/sample-fjord/graphs.json")
  expect(result.status).toBe(0)
  expect(JSON.parse(result.out)).toEqual({
    total: {
      cardsAvailable: 57,
      cardsReferenced: 45,
      nodes: 36,
      groundedNodes: 36,
      isolatedNodes: 0,
      edges: 60,
      edgesWithoutCards: 0,
    },
    graphs: [
      { name: "SystemArchitecture", cardsAvailable: 57, cardsReferenced: 25, nodes: 9, groundedNodes: 9, isolatedNodes: 0, edges: 11, edgesWithoutCards: 0 },
      { name: "AuctionSubsystem", cardsAvailable: 57, cardsReferenced: 26, nodes: 8, groundedNodes: 8, isolatedNodes: 0, edges: 17, edgesWithoutCards: 0 },
      { name: "StakingSubsystem", cardsAvailable: 57, cardsReferenced: 42, nodes: 11, groundedNodes: 11, isolatedNodes: 0, edges: 19, edgesWithoutCards: 0 },
      { name: "PointsSubsystem", cardsAvailable: 57, cardsReferenced: 27, nodes: 8, groundedNodes: 8, isolatedNodes: 0, edges: 13, edgesWithoutCards: 0 },
    ],
  })
  const graphs = await Bun.file(new URL("../../../runs/sample-fjord/graphs.json", import.meta.url)).json()
  expect(graphs.schemaVersion).toBe(1)
  expect(graphs.producer.stage).toBe("graph")
  expect(graphs.producer.model).toBe("claude-haiku-5-5")
  expect(graphs.graphs[0].name).toBe("SystemArchitecture")
})
