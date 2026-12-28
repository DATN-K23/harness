import { afterEach, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { coverageOf, extract } from "../src/architecture/facts"
import { project, runArchitectureGraphify, withInspector } from "../src/architecture/graphify"
import { readCards } from "../src/architecture/views"

const tempDirs: string[] = []
afterEach(async () => {
  while (tempDirs.length) {
    await rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

const cardsPath = new URL("../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url).pathname
const fjordV3Dir = new URL("../../../docs/architecture/fjord-v3", import.meta.url).pathname
const cards = readCards(await Bun.file(cardsPath).json())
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
  expect(html).toContain("#info-panel { max-height: 55vh; overflow-y: auto;")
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

test("rejects legacy V3 artifact without architecture.json with clear unsupported message instead of fabricating views", async () => {
  let message = ""
  try {
    await runArchitectureGraphify(["--cards", cardsPath, "--dir", fjordV3Dir], { silent: true })
  } catch (err) {
    message = (err as Error).message
  }
  expect(message).toContain("Unsupported legacy V3 artifact")
  expect(message).toContain("architecture.json")
})

test("reports clear error when graphify binary is missing", async () => {
  const fjordDir = new URL("../../../docs/architecture/fjord", import.meta.url).pathname
  await expect(
    runArchitectureGraphify(["--cards", cardsPath, "--dir", fjordDir], {
      silent: true,
      which: () => null,
    }),
  ).rejects.toThrow("Install graphifyy")
})

test("supports Vietnamese, special characters, and long descriptions in graph projection and inspector", () => {
  const longText = "Hợp đồng đấu giá xử lý chuyển khoản ERC20 & ký tự đặc biệt (a + b, 50% → 100%) ".repeat(5).trim()
  const specialView = {
    name: "SystemArchitecture",
    focus: "Kiểm tra tiếng Việt, ký tự đặc biệt & nội dung dài",
    components: [
      { id: "AuctionCore", title: longText.slice(0, 400), sources: [1, 3] },
      { id: "PointsToken", title: "Điểm thưởng (BJB) — đồng bộ theo kỳ", sources: [12] },
    ],
    links: [
      { from: "AuctionCore", to: "PointsToken", relation: "chuyển & đốt (totalBids khác 0) — kỳ", sources: [3, 5] },
    ],
  }
  const { graph, coverage } = project([specialView], cards)
  expect(graph.nodes.find((n) => n.id === "SystemArchitecture:AuctionCore")?.description).toBe(longText.slice(0, 400))
  expect(coverage).toContain("4/57")
  const html = withInspector("<body><script>function showInfo(){}</script></body>", graph.nodes, cards)
  expect(html).toContain("Hợp đồng đấu giá")
  expect(html).toContain("#1 · src/FjordAuction.sol:FjordAuction#header")
})

test("exports Graphify outputs from new architecture-docs-v3 artifact and matches Markdown coverage", async () => {
  const { runArchitectureBuild } = await import("../src/architecture/main")
  const { runArchitectureVerifyV3 } = await import("../src/architecture/verify-v3")
  const root = await mkdtemp(join(tmpdir(), "arch-graphify-v3-"))
  tempDirs.push(root)
  const env = {
    DATABASE_URL: "local",
    PROVIDER_NAME: "opencode-go",
    OPENCODE_GO_API_KEY: "oc_sk_dummy_1234567890",
    OPENCODE_GO_MODEL: "claude-haiku-5-5",
    MODEL_MAX_CONTEXT_TOKENS: "872000",
    MODEL_MAX_OUTPUT_TOKENS: "8192",
    MODEL_TIMEOUT_MS: "120000",
    MODEL_REASONING_EFFORT: "low",
  }
  const makeGw = (replies: unknown[]) => {
    let i = 0
    return {
      async executeAttempt(req: { runId: string, stepIndex: number, attemptIndex: number }) {
        return {
          attemptId: `${req.runId}:${req.stepIndex}:${req.attemptIndex}`,
          finishReason: "stop" as const,
          content: JSON.stringify(replies[i++]),
          latencyMs: 5,
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, costUsd: 0, pricing: "unpriced" as const },
        }
      },
    }
  }
  const parent = join(root, "v1")
  await runArchitectureBuild(["--cards", cardsPath, "--out", parent, "--rounds", "1", "--slither", "--verify-evidence"], {
    env,
    gateway: makeGw([[{ name: "SystemArchitecture", focus: "Overview" }], { components: [{ id: "Auction", title: "Auction", sources: [1] }], links: [] }, [{ i: 1, issue: "ok" }]]),
    silent: true,
  })
  const v3Dir = join(root, "v3")
  await runArchitectureVerifyV3(["--cards", cardsPath, "--input", parent, "--out", v3Dir, "--reviewer", "gpt-5.6-luna"], {
    env,
    gateway: makeGw([
      [{ id: "1N1", issue: "", text: "", lines: [1] }],
      [{ id: "1N1", issue: "", text: "", lines: [1] }],
      [{ id: "1N1", pick: "original", lines: [1] }],
      [{ id: "1N1", pick: "original", lines: [1] }],
      [{ id: "1N1", defect: "none" }],
    ]),
    silent: true,
  })

  const fakeHtml = "<html><body><div id='info-content'><h3>Node</h3></div><script>function showInfo(){}</script></body></html>"
  const exported = await runArchitectureGraphify(["--cards", cardsPath, "--dir", v3Dir], {
    silent: true,
    which: () => "/usr/bin/fake-graphify",
    spawn: (_cmd, opts) => ({
      exited: writeFile(join(opts.cwd, "graphify-out", "graph.html"), fakeHtml).then(() => 0),
    }),
  })
  expect(exported.nodes).toBeGreaterThan(0)
  expect(exported.links).toBeGreaterThan(0)
  const graphJson = JSON.parse(await readFile(join(v3Dir, "graphify-out", "graph.json"), "utf8"))
  const labelsJson = JSON.parse(await readFile(join(v3Dir, "graphify-out", "labels.json"), "utf8"))
  const coverageMd = await readFile(join(v3Dir, "graphify-out", "coverage.md"), "utf8")
  const graphHtml = await readFile(join(v3Dir, "graphify-out", "graph.html"), "utf8")
  expect(Array.isArray(graphJson.nodes)).toBe(true)
  expect(Object.values(labelsJson)).toContain("EXTRACTED · Slither")
  expect(Object.values(labelsJson)).toContain("INFERRED · SystemArchitecture")
  expect(coverageMd).toContain("Danh mục card")
  expect(graphHtml).toContain("src/FjordAuction.sol:FjordAuction#header")
})

test("preserves prior graphify-out files intact if export is interrupted midway", async () => {
  const root = await mkdtemp(join(tmpdir(), "arch-graphify-interrupt-"))
  tempDirs.push(root)
  const fjordDir = new URL("../../../docs/architecture/fjord", import.meta.url).pathname
  for (const name of ["config.json", "architecture.json", "architecture.md"]) {
    await writeFile(join(root, name), await readFile(join(fjordDir, name)))
  }
  await expect(
    runArchitectureGraphify(["--cards", cardsPath, "--dir", root], {
      silent: true,
      which: () => "/usr/bin/fake-graphify",
      spawn: () => ({ exited: Promise.resolve(1) }),
    }),
  ).rejects.toThrow("Graphify failed")
  expect(await Bun.file(join(root, "graphify-out", "graph.html")).exists()).toBe(false)
})
