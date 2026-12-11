import { describe, expect, test } from "bun:test"
import {
  BundlesFileSchema,
  CardsFileSchema,
  checkAuditArtifactLinks,
  FindingsFileSchema,
  GoalsFileSchema,
  GraphsFileSchema,
} from "../src/audit-artifacts"

const head = (stage: string) => ({ schemaVersion: 1, runId: "run-1", repo: "2023-03-wenwin", producer: { stage } })
const DRAW = "src/Lottery.sol:Lottery.executeDraw()"
const MATH = "src/LotteryMath.sol:LotteryMath.calculateNewProfit(int256,uint256,uint256,uint256,bool,uint256)"
const HEADER = "src/Lottery.sol:Lottery#header"

const cards = {
  ...head("card"),
  method: "slither",
  cards: [
    { id: HEADER, kind: "header", contract: "Lottery", file: "src/Lottery.sol", startLine: 20, endLine: 60, code: "contract Lottery {", declaresState: ["Lottery.currentNetProfit"], tokenEstimate: 300 },
    {
      id: DRAW, kind: "function", symbol: "Lottery.executeDraw", contract: "Lottery", file: "src/Lottery.sol",
      startLine: 133, endLine: 142, code: "function executeDraw() ...", visibility: "external", mutability: "nonpayable",
      readsState: ["Lottery.currentNetProfit"], writesState: ["Lottery.currentNetProfit"], calls: [MATH], tokenEstimate: 120,
    },
    { id: MATH, kind: "function", symbol: "LotteryMath.calculateNewProfit", contract: "LotteryMath", file: "src/LotteryMath.sol", startLine: 35, endLine: 56, code: "function calculateNewProfit(...)", tokenEstimate: 200 },
  ],
}
const graphs = {
  ...head("graph"),
  graphs: [{
    name: "SystemArchitecture", focus: "Các contract và cách chúng gọi nhau",
    nodes: [{ id: "n1", type: "function", title: "Chạy lượt quay", cardIds: [DRAW] }, { id: "n2", type: "library", title: "Toán lợi nhuận", cardIds: [MATH] }],
    edges: [{ from: "n1", to: "n2", type: "calls", cardIds: [DRAW] }],
  }],
}
const goals = {
  ...head("goal"),
  goals: [{
    id: "G-01", entryCardId: DRAW, question: "Lợi nhuận mới có được tính đúng khi không ai trúng jackpot không?",
    steps: [{ n: 1, startLine: 135, endLine: 138, action: "Tính lợi nhuận mới của protocol", kind: "Arithmetic" }],
    targetSteps: [1], focusCardIds: [DRAW, MATH], graphNames: ["SystemArchitecture"],
  }],
}
const bundles = {
  ...head("gather"),
  bundles: [{
    goalId: "G-01", tokenEstimate: 620, tokenBudget: 32_000,
    cards: [
      { id: DRAW, why: [{ source: "focus" }] },
      { id: MATH, why: [{ source: "graph", graph: "SystemArchitecture", nodeId: "n2", rank: 1 }] },
      { id: HEADER, why: [{ source: "header" }] },
    ],
    stateTable: [{ stateVar: "Lottery.currentNetProfit", writers: [DRAW], readers: [DRAW] }],
  }],
}
const findings = {
  ...head("hypo"),
  findings: [{
    findingId: "F-01", goalIds: ["G-01"], title: "Lợi nhuận bị tính sai", severity: "HIGH", confidence: "MEDIUM",
    targetSymbols: ["LotteryMath.calculateNewProfit"], rootCause: "Thiếu chia cho PERCENTAGE_BASE", impact: "currentNetProfit âm sai",
    citesEvidence: [{ filePath: "src/LotteryMath.sol", startLine: 40, endLine: 45, explanation: "Nhân hệ số phần trăm nhưng không chia" }],
    reportMarkdown: "## Target\nLotteryMath.calculateNewProfit\n## Root cause\n...\n## Impact\n...",
  }],
}

const parsed = () => ({
  cards: CardsFileSchema.parse(cards),
  graphs: GraphsFileSchema.parse(graphs),
  goals: GoalsFileSchema.parse(goals),
  bundles: BundlesFileSchema.parse(bundles),
  findings: FindingsFileSchema.parse(findings),
})

describe("audit artifacts", () => {
  test("bộ file mẫu hợp lệ và nối khớp nhau", () => {
    expect(checkAuditArtifactLinks(parsed())).toEqual([])
  })

  test("từ chối mã card sai quy ước và card thiếu symbol", () => {
    const bad = structuredClone(cards)
    bad.cards[1]!.id = "Lottery.executeDraw"
    expect(CardsFileSchema.safeParse(bad).success).toBe(false)
    const noSymbol = structuredClone(cards) as typeof cards
    delete (noSymbol.cards[1] as { symbol?: string }).symbol
    expect(CardsFileSchema.safeParse(noSymbol).success).toBe(false)
  })

  test("từ chối khoá nhãn/điểm ở mọi độ sâu (R2)", () => {
    const leaky = structuredClone(graphs) as Record<string, unknown>
    ;(leaky.graphs as Array<{ nodes: Array<Record<string, unknown>> }>)[0]!.nodes[0]!.label = "valid"
    expect(GraphsFileSchema.safeParse(leaky).success).toBe(false)
  })

  test("bản đồ đầu phải là SystemArchitecture, cạnh phải trỏ tới nút có thật", () => {
    const renamed = structuredClone(graphs)
    renamed.graphs[0]!.name = "AssetFlow"
    expect(GraphsFileSchema.safeParse(renamed).success).toBe(false)
    const dangling = structuredClone(graphs)
    dangling.graphs[0]!.edges[0]!.to = "n9"
    expect(GraphsFileSchema.safeParse(dangling).success).toBe(false)
  })

  test("goal phải trỏ tới bước có thật và focus chứa entry", () => {
    const bad = structuredClone(goals)
    bad.goals[0]!.targetSteps = [3]
    expect(GoalsFileSchema.safeParse(bad).success).toBe(false)
    const noEntry = structuredClone(goals)
    noEntry.goals[0]!.focusCardIds = [MATH]
    expect(GoalsFileSchema.safeParse(noEntry).success).toBe(false)
  })

  test("bundle không được vượt ngân sách token", () => {
    const over = structuredClone(bundles)
    over.bundles[0]!.tokenBudget = 100
    expect(BundlesFileSchema.safeParse(over).success).toBe(false)
  })

  test("finding chỉ HIGH/MEDIUM và cần attack hoặc impact", () => {
    const low = structuredClone(findings)
    low.findings[0]!.severity = "LOW"
    expect(FindingsFileSchema.safeParse(low).success).toBe(false)
    const bare = structuredClone(findings)
    bare.findings[0]!.impact = ""
    expect(FindingsFileSchema.safeParse(bare).success).toBe(false)
  })

  test("bắt mã card không có, tổng token sai và dòng trích nằm ngoài card", () => {
    const a = parsed()
    a.goals.goals[0]!.focusCardIds.push("src/Lottery.sol:Lottery.ghost()")
    a.bundles.bundles[0]!.tokenEstimate = 999
    a.findings.findings[0]!.citesEvidence[0]!.startLine = 10
    a.findings.findings[0]!.targetSymbols.push("Lottery.ghost")
    const paths = checkAuditArtifactLinks(a).map((i) => i.path)
    expect(paths).toEqual([
      "goals.0.focusCardIds.2",
      "bundles.0.tokenEstimate",
      "findings.0.targetSymbols.1",
      "findings.0.citesEvidence.0",
    ])
  })
})
