import { expect, test } from "bun:test"
import type { ModelGatewayPort } from "@harness/protocol"
import { build, defaults } from "../src/architecture/build"
import { readCards } from "../src/architecture/views"

const cards = readCards(await Bun.file(new URL("../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url)).json())
const view = { name: "SystemArchitecture", focus: "Components" }
const component = { id: "Auction", title: "Auction", sources: [1] }
const first = { components: [component], links: [] }
const next = {
  components: [{ id: "Factory", title: "Factory", sources: [2] }],
  links: [{ from: "Factory", to: "Auction", relation: "creates", sources: [2] }],
}
const config = { ...defaults, model: "fixture", context: 100000, output: 4096 }
function fixture(...responses: unknown[]) {
  let count = 0
  const gateway: ModelGatewayPort = {
    async executeAttempt() {
      return {
        attemptId: String(count), finishReason: "stop", content: JSON.stringify(responses[count++]), latencyMs: 1,
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, pricing: "unpriced", costUsd: 0 },
      }
    },
  }
  return { gateway, calls: () => count }
}

test("reject duplicate cards and missing card references before model calls", async () => {
  const { readCards } = await import("../src/architecture/views")
  const duplicate = structuredClone(cards)
  duplicate.cards[1].id = duplicate.cards[0].id
  expect(() => readCards(duplicate)).toThrow("Invalid cards")
  const missing = structuredClone(cards)
  missing.cards[0].calls.push("missing-card")
  expect(() => readCards(missing)).toThrow("Invalid cards")
})

test("identical responses produce identical ordered views", async () => {
  const a = fixture([view], first, next)
  const b = fixture([view], first, next)
  const left = await build(cards, { ...config, rounds: 2 }, a.gateway)
  const right = await build(cards, { ...config, rounds: 2 }, b.gateway)
  expect(left.views).toEqual(right.views)
  expect(left.coverage).toEqual(right.coverage)
})

test("Fjord, incremental updates, duplicate suppression and early stop", async () => {
  expect(cards.cards).toHaveLength(57)
  const f = fixture([view], first, next, next)
  const result = await build(cards, { ...config, rounds: 4 }, f.gateway)
  expect(f.calls()).toBe(4)
  expect(result.views[0].links).toHaveLength(1)
  expect(result.views[0].components).toHaveLength(2)
  expect(result.usage.costUsd).toBeNull()
  expect(result.usage.totalTokens).toBe(60)
})

test("reject an unknown card and repair without keeping partial changes", async () => {
  const f = fixture([view], { components: [component, { ...component, id: "Bad", sources: [58] }], links: [] }, first)
  const result = await build(cards, { ...config, rounds: 1 }, f.gateway)
  expect(result.views[0].components).toEqual([component])
  expect(f.calls()).toBe(3)
})

test("stop before the first request on context overflow", async () => {
  const f = fixture()
  await expect(build(cards, { ...config, context: 100 }, f.gateway)).rejects.toThrow("context")
  expect(f.calls()).toBe(0)
})

test("reject dangling links after bounded repair", async () => {
  const f = fixture([view], next, next)
  await expect(build(cards, config, f.gateway)).rejects.toThrow("endpoint")
  expect(f.calls()).toBe(3)
})

test("reject duplicate angles after normalization", async () => {
  const duplicate = [view, { name: "Alternative", focus: " COMPONENTS  " }]
  const f = fixture(duplicate, duplicate)
  await expect(build(cards, config, f.gateway)).rejects.toThrow("Duplicate")
})

test("invalid JSON and unknown fields never appear in the failure message", async () => {
  const f = fixture(undefined, [ { ...view, privateNote: "do not echo" } ])
  await expect(build(cards, config, f.gateway)).rejects.toThrow(/Expected array.*unrecognized_keys at 0$/)
})

test("no retry for provider errors and no raw error logging", async () => {
  let calls = 0
  const gateway: ModelGatewayPort = {
    async executeAttempt() {
      calls++
      return {
        attemptId: "error", finishReason: "error", latencyMs: 0,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 },
        error: { category: "transport", statusCode: 503, message: "sensitive", isRetryable: true },
      }
    },
  }
  await expect(build(cards, config, gateway)).rejects.toThrow(/transport 503$/)
  expect(calls).toBe(1)
})

test("Slither facts are supplied before discovery and cannot be assigned by the model", async () => {
  const f = fixture([view], first)
  const requests: string[] = []
  const result = await build(cards, { ...config, slither: true, rounds: 1 }, {
    async executeAttempt(request) {
      requests.push(request.items[1].content)
      return f.gateway.executeAttempt(request)
    },
  })
  expect(requests.every(content => content.includes("EXTRACTED"))).toBe(true)
  expect(result.views[0].provenance).toBe("INFERRED")
  expect(result.extracted?.links.every(l => l.provenance === "EXTRACTED")).toBe(true)
  expect(result.coverage?.inferred).toEqual([1])
  expect(result.coverage?.extracted).not.toContain(55)
  expect(result.coverage?.combined).toHaveLength(56)
  const bad = fixture([view], { ...first, provenance: "EXTRACTED" })
  await expect(build(cards, { ...config, slither: true, maxRepairs: 0 }, bad.gateway)).rejects.toThrow("Invalid update")
})

test("text fallback cannot be labelled as Slither", async () => {
  const f = fixture()
  await expect(build({ ...cards, method: "text" }, { ...config, slither: true }, f.gateway)).rejects.toThrow("Slither")
  expect(f.calls()).toBe(0)
})

test("evidence review must cover each claim and repairs sources without dropping nodes", async () => {
  const fixed = { i: 1, sources: [1, 3], text: "Auction accepts bids", issue: "missing" }
  const f = fixture([view], first, [], [fixed])
  const result = await build(cards, { ...config, verifyEvidence: true, rounds: 1 }, f.gateway)
  expect(f.calls()).toBe(4)
  expect(result.views[0].components).toEqual([{ ...component, title: fixed.text, sources: fixed.sources }])
  expect(result.reviews?.[0].changes).toHaveLength(1)
  expect(result.attempts.at(-1)?.phase).toBe("SystemArchitecture/review")
})

test("no approval for unsupported evidence, duplicate review IDs or out-of-range cards", async () => {
  const ok = { i: 1, issue: "ok" }
  for (const verdict of [[{ i: 1, issue: "unsupported" }], [ok, ok], [{ i: 1, issue: "missing", sources: [58] }]]) {
    const f = fixture([view], first, verdict, verdict)
    await expect(build(cards, { ...config, verifyEvidence: true, rounds: 1 }, f.gateway)).rejects.toThrow("/review")
  }
})

test("review replaces stale link citations and reports the original assertion", async () => {
  const draft = { components: [...first.components, ...next.components], links: next.links }
  const f = fixture([view], draft, [
    { i: 3, issue: "wording", text: "creates auction", sources: [11] },
    { i: 2, issue: "ok" },
    { i: 1, issue: "ok" },
  ])
  const result = await build(cards, { ...config, slither: true, verifyEvidence: true, rounds: 1 }, f.gateway)
  expect(result.views[0].links[0]).toEqual({ from: "Factory", to: "Auction", relation: "creates auction", sources: [11] })
  expect(result.reviews?.[0].changes[0].before.sources).toEqual([2])
  expect(result.coverage?.inferred).toEqual([1, 2, 11])
})

test("review cannot merge parallel relations into one", async () => {
  const draft = {
    components: [...first.components, ...next.components],
    links: [...next.links, { ...next.links[0], relation: "funds" }],
  }
  const f = fixture([view], draft, [
    { i: 1, issue: "ok" }, { i: 2, issue: "ok" }, { i: 3, issue: "ok" },
    { i: 4, issue: "wording", text: "creates", sources: [11] },
  ])
  await expect(build(cards, { ...config, verifyEvidence: true, maxRepairs: 0, rounds: 1 }, f.gateway))
    .rejects.toThrow("collapse")
})
