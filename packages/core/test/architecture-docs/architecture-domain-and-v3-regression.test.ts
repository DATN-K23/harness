import { describe, expect, test } from "bun:test"
import type { ModelGatewayPort } from "@harness/protocol"
import { forbiddenKeyPaths } from "@harness/protocol"
import { build, defaults } from "../../src/architecture-docs/build"
import { render } from "../../src/architecture-docs/render"
import { isolated, merge, readCards, topics } from "../../src/architecture-docs/views"
import { verifyViewsV3 } from "../../src/architecture-docs/verify-v3-engine"
import { reportV3 } from "../../src/architecture-docs/report-v3"
import { inventory, lineIndex } from "../../src/architecture-docs/verification-v2"
import { extract } from "../../src/architecture-docs/facts"

const rawCards = await Bun.file(new URL("../../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url)).json()
const cards = readCards(rawCards)

describe("Input validation and Research Controls (R2, Source Immutability)", () => {
  test("rejects invalid JSON shape, empty cards array, duplicate card IDs, and broken card references", () => {
    expect(() => readCards(null)).toThrow("Invalid cards")
    expect(() => readCards({})).toThrow("Invalid cards")
    expect(() => readCards({ ...cards, cards: [] })).toThrow("Invalid cards")

    const dup = structuredClone(cards)
    dup.cards[1]!.id = dup.cards[0]!.id
    expect(() => readCards(dup)).toThrow("Invalid cards")

    const badMod = structuredClone(cards)
    badMod.cards[0]!.modifiers = ["src/Missing.sol:Missing.onlyOwner"]
    badMod.cards[0]!.modifierNames = ["onlyOwner"]
    expect(() => readCards(badMod)).toThrow("Invalid cards")
  })

  test("enforces R2 Ground-Truth Isolation by rejecting cards containing groundTruthLabel, score, label or apiKey", () => {
    expect(() => readCards({ ...cards, groundTruthLabel: "vulnerable" })).toThrow("Invalid cards")
    expect(() => readCards({ ...cards, producer: { ...cards.producer, flags: { score: 95 } } })).toThrow("Invalid cards")
    expect(() => readCards({ ...cards, producer: { ...cards.producer, flags: { apiKey: "secret" } } })).toThrow("Invalid cards")
  })

  test("redacts embedded credentials in card code before sending requests to ModelGatewayPort", async () => {
    const withSecret = structuredClone(cards)
    const fakeKey = "sk-proj-1234567890abcdefghijklmnop"
    withSecret.cards[0]!.code += `\n// key=${fakeKey}`

    const capturedPayloads: string[] = []
    let callIdx = 0
    const responses = [
      [{ name: "SystemArchitecture", focus: "Overview" }],
      { components: [{ id: "Auction", title: "Auction", sources: [1] }], links: [] },
    ]
    const gateway: ModelGatewayPort = {
      async executeAttempt(req) {
        for (const item of req.items) capturedPayloads.push(item.content)
        return {
          attemptId: String(callIdx),
          finishReason: "stop",
          content: JSON.stringify(responses[callIdx++]),
          latencyMs: 2,
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, costUsd: 0, pricing: "unpriced" },
        }
      },
    }

    const res = await build(withSecret, { ...defaults, model: "fixture", context: 100000, output: 2048, rounds: 1 }, gateway)
    expect(capturedPayloads.join("\n")).not.toContain(fakeKey)
    expect(JSON.stringify(res)).not.toContain(fakeKey)
    expect(forbiddenKeyPaths(res)).toEqual([])
  })
})

describe("Domain merge, discovery and rendering invariants", () => {
  test("topics enforces SystemArchitecture first, valid ASCII identifiers, unique names and normalized unique focus", () => {
    expect(() => topics([{ name: "OtherFirst", focus: "Valid focus" }], 4)).toThrow("SystemArchitecture")
    expect(() => topics([{ name: "SystemArchitecture", focus: "Focus A" }, { name: "SystemArchitecture", focus: "Focus B" }], 4)).toThrow("Duplicate")
    expect(() => topics([{ name: "SystemArchitecture", focus: "Same  Focus" }, { name: "SecondView", focus: " same focus " }], 4)).toThrow("Duplicate")
    expect(() => topics([{ name: "123Invalid", focus: "Focus" }], 4)).toThrow()
  })

  test("merge enforces valid component IDs, rejects conflicting titles, sorts deterministically and leaves original view untouched", () => {
    const base = {
      name: "SystemArchitecture",
      focus: "Overview",
      components: [{ id: "Zeta", title: "Zeta module", sources: [3, 1] }],
      links: [],
    }
    const baseCopy = structuredClone(base)

    // Invalid component ID
    expect(() =>
      merge(base, { components: [{ id: "bad-id-with-hyphen", title: "Bad", sources: [1] }], links: [] }, 57),
    ).toThrow("Invalid update")

    // Invalid source number (0 or > count)
    expect(() =>
      merge(base, { components: [{ id: "Alpha", title: "Alpha", sources: [0] }], links: [] }, 57),
    ).toThrow("Invalid update")
    expect(() =>
      merge(base, { components: [{ id: "Alpha", title: "Alpha", sources: [58] }], links: [] }, 57),
    ).toThrow("Unknown source")

    // Conflicting title for same component ID
    expect(() =>
      merge(base, { components: [{ id: "Zeta", title: "Different description", sources: [2] }], links: [] }, 57),
    ).toThrow("Conflicting title")

    // Valid merge unions sources, sorts components and links deterministically, and does not mutate base
    const next = merge(
      base,
      {
        components: [
          { id: "Alpha", title: "Alpha module", sources: [5] },
          { id: "Zeta", title: "Zeta module", sources: [2, 1] },
        ],
        links: [
          { from: "Zeta", to: "Alpha", relation: "calls", sources: [3, 2] },
          { from: "Alpha", to: "Zeta", relation: "reads", sources: [5] },
        ],
      },
      57,
    )
    expect(base).toEqual(baseCopy)
    expect(next.components.map((c) => c.id)).toEqual(["Alpha", "Zeta"])
    expect(next.components[1]!.sources).toEqual([1, 2, 3])
    expect(next.links.map((l) => l.from)).toEqual(["Alpha", "Zeta"])
    expect(isolated(next)).toEqual([])
  })

  test("handles incomplete model responses (length / content_filter) with bounded repair then fails cleanly", async () => {
    let calls = 0
    const gateway: ModelGatewayPort = {
      async executeAttempt() {
        calls++
        return {
          attemptId: String(calls),
          finishReason: "length",
          content: '[{"name":"SystemArchitecture"',
          latencyMs: 5,
          usage: { promptTokens: 20, completionTokens: 20, totalTokens: 40, costUsd: 0, pricing: "unpriced" },
        }
      },
    }
    await expect(
      build(cards, { ...defaults, model: "fixture", context: 100000, output: 2048, maxRepairs: 1 }, gateway),
    ).rejects.toThrow("Incomplete response (length)")
    expect(calls).toBe(2) // initial + 1 repair
  })

  test("handles authentication and timeout provider errors immediately without retries", async () => {
    for (const category of ["authentication", "rate_limit", "transport"] as const) {
      let calls = 0
      const gateway: ModelGatewayPort = {
        async executeAttempt() {
          calls++
          return {
            attemptId: "err",
            finishReason: "error",
            latencyMs: 10,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, pricing: "unpriced" },
            error: { category, statusCode: category === "authentication" ? 401 : 429, isTimeout: category === "transport", message: "raw secret", isRetryable: category !== "authentication" },
          }
        },
      }
      await expect(
        build(cards, { ...defaults, model: "fixture", context: 100000, output: 2048, maxRepairs: 2 }, gateway),
      ).rejects.toThrow(`Provider failure at discovery: ${category}`)
      expect(calls).toBe(1)
    }
  })

  test("render generates valid Mermaid diagrams, source table and isolated component count", () => {
    const view = {
      name: "SystemArchitecture",
      focus: "Overview",
      components: [
        { id: "Auction", title: "Handles bids", sources: [1, 3] },
        { id: "Token", title: "ERC20 token", sources: [56] },
      ],
      links: [],
    }
    const md = render([view], cards, extract(cards))
    expect(md).toContain("## EXTRACTED · Dữ liệu từ card Slither")
    expect(md).toContain("## INFERRED · Góc nhìn do model mô tả")
    expect(md).toContain("```mermaid\nflowchart TD")
    expect(md).toContain('nAuction["Auction"]')
    expect(md).toContain("Số thành phần chưa có liên kết trong sơ đồ này là 2.")
    expect(md).toContain("## Danh mục nguồn")
  })
})

describe("Verification V3 engine end-to-end orchestration regression", () => {
  test("executes exact 5-phase + cross-view conflict sequence, preserves original by default, keeps pending in denominator and preserves IDs/endpoints", async () => {
    const views = [
      {
        name: "SystemArchitecture",
        focus: "System overview",
        components: [
          { id: "AuctionFactory", title: "Creates auctions", sources: [9] },
          { id: "FjordAuction", title: "Burns points on end", sources: [3, 5] },
        ],
        links: [{ from: "AuctionFactory", to: "FjordAuction", relation: "deploys auction", sources: [11] }],
      },
      {
        name: "AuctionView",
        focus: "Auction details",
        components: [
          { id: "AuctionFactory", title: "Factory contract", sources: [9] },
          { id: "FjordAuction", title: "Auction contract", sources: [3, 5] },
        ],
        links: [],
      },
    ]

    const rows = inventory(views)
    expect(rows.map((r) => r.id)).toEqual(["1N1", "1N2", "1E1", "2N1", "2N2"])
    const lines = lineIndex(cards)
    const phasesSeen: string[] = []

    // Orchestrate V3 across all 5 rows in one batch:
    // - 1N1: original is fine (defect: none) -> preserved byte-identical
    // - 1N2: condition defect -> edited in view 1
    // - 1E1: original has defect ("other"), candidate chosen as pending -> stays in denominator as pending with original text
    // - 2N1: original fine -> preserved
    // - 2N2: same subject ("FjordAuction") as 1N2! Arbitrate picked edit, preserve said defect: none -> triggers cross-view "conflict" step!
    const checked = await verifyViewsV3(rows, lines, { batchSize: 8, concurrency: 2 }, async (phase, _step, _data, parse) => {
      phasesSeen.push(phase)
      if (phase === "edit") {
        return parse([
          { id: "1N1", issue: "", text: "", lines: [1] },
          { id: "1N2", issue: "Missing totalBids > 0 condition", text: "Burns points on end when totalBids is non-zero", lines: [2] },
          { id: "1E1", issue: "Needs check", text: "deploys auction with salt", lines: [3] },
          { id: "2N1", issue: "", text: "", lines: [1] },
          { id: "2N2", issue: "Missing condition", text: "Auction contract burning points when totalBids is non-zero", lines: [2] },
        ])
      }
      if (phase === "review") {
        return parse([
          { id: "1N1", issue: "", text: "", lines: [1] },
          { id: "1N2", issue: "Missing totalBids > 0 condition", text: "Burns points on end when totalBids is non-zero", lines: [2] },
          { id: "1E1", issue: "Needs check", text: "deploys auction with salt", lines: [3] },
          { id: "2N1", issue: "", text: "", lines: [1] },
          { id: "2N2", issue: "Missing condition", text: "Auction contract burning points when totalBids is non-zero", lines: [2] },
        ])
      }
      if (phase === "choose") {
        return parse([
          { id: "1N1", pick: "original", lines: [1] },
          { id: "1N2", pick: "edit", lines: [2] },
          { id: "1E1", pick: "pending", lines: [] },
          { id: "2N1", pick: "original", lines: [1] },
          { id: "2N2", pick: "edit", lines: [2] },
        ])
      }
      if (phase === "arbitrate") {
        return parse([
          { id: "1N1", pick: "original", lines: [1] },
          { id: "1N2", pick: "second", lines: [2] },
          { id: "1E1", pick: "pending", lines: [] },
          { id: "2N1", pick: "original", lines: [1] },
          { id: "2N2", pick: "second", lines: [2] },
        ])
      }
      if (phase === "original") {
        return parse([
          { id: "1N1", defect: "none" },
          { id: "1N2", defect: "condition" },
          { id: "1E1", defect: "other" },
          { id: "2N1", defect: "none" },
          { id: "2N2", defect: "none" }, // Disagrees with 1N2 which edited FjordAuction -> triggers conflict phase
        ])
      }
      if (phase === "conflict") {
        return parse([{ id: "2N2", pick: "edit", lines: [2] }])
      }
      throw new Error("Unexpected phase " + phase)
    })

    // Exact V3 phase sequence without any extra refinement or certification pass
    expect(phasesSeen).toEqual(["edit", "review", "choose", "arbitrate", "original", "conflict"])

    // All 5 claims remain in output with stable IDs and subjects
    expect(checked.map((r) => [r.id, r.subject])).toEqual(rows.map((r) => [r.id, r.subject]))
    expect(checked[0]!.pick).toBe("original")
    expect(checked[0]!.text).toBe("Creates auctions")
    expect(checked[1]!.pick).toBe("edit")
    expect(checked[1]!.text).toBe("Burns points on end when totalBids is non-zero")
    expect(checked[2]!.pick).toBe("pending")
    expect(checked[2]!.text).toBe("deploys auction") // pending keeps original text and stays in denominator
    expect(checked[4]!.pick).toBe("edit") // resolved via cross-view conflict check

    const { markdown, result } = reportV3(views, cards, extract(cards), checked, [])
    expect(result.decisions).toHaveLength(5)
    expect(result.pending).toEqual(["1E1"])
    expect(markdown).toContain("| 1E1 | AuctionFactory → FjordAuction | deploys auction | pending |")
  })
})

test("cross-check compares nodes with incident edges in the same view and requires approval of the exact edit", async () => {
  const { crossCheckCaptions } = await import("../../src/architecture-docs/verify-v3-engine")
  const rows = [
    { id: "1N1", subject: "Counter", text: "Tăng tổng", pick: "original" as const, defect: "none" as const,
      sources: [1], anchors: [] },
    { id: "1E1", subject: "Client → Counter", text: "Cập nhật số lượng", pick: "original" as const,
      defect: "none" as const, sources: [2], anchors: [] },
  ]
  const lines = [{ card: 2, line: 5, code: "balance += quantity" }]
  const result = await crossCheckCaptions(rows, lines, 1, async (phase, step, data, parse) => {
    if (phase === "captions") {
      const { targets } = data as { targets: { id: string, related: { subject: string }[] }[] }
      expect(targets[0].related.map(t => t.subject)).toEqual([step === 0 ? "Client → Counter" : "Counter"])
      return parse([{ id: targets[0].id, text: "Tăng số dư", issue: "Sai đại lượng", lines: [1] }])
    }
    return parse([{ id: step === 1 ? "1N1" : "1E1", pick: step === 1 ? "edit" : "original", lines: [1] }])
  })
  expect(result.map(r => r.text)).toEqual(["Tăng số dư", "Cập nhật số lượng"])
  expect(result[0].sources).toEqual([1, 2])
  expect(rows[0].text).toBe("Tăng tổng")
})

test("caption review discards wording without a defect and still rejects missing target IDs", async () => {
  const { crossCheckCaptions } = await import("../../src/architecture-docs/verify-v3-engine")
  const rows = [{ id: "1N1", subject: "Asset", text: "Đơn vị", pick: "original" as const,
    defect: "none" as const, sources: [1], anchors: [] }]
  const lines = [{ card: 1, line: 1, code: "contract Asset" }]
  const result = await crossCheckCaptions(rows, lines, 1, async (phase, _step, _data, parse) => {
    expect(phase).toBe("captions")
    return parse([{ id: "1N1", issue: "", text: "Prose without justification", lines: [1] }])
  })
  expect(result).toEqual(rows)
  await expect(crossCheckCaptions(rows, lines, 1, async (_p, _s, _d, parse) => parse([]))).rejects.toThrow("each id")
})
