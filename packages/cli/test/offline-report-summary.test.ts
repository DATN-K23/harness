import { expect, test } from "bun:test"
import { summarize } from "../src/offline-report/summary"
import { example, labeled, withMetrics } from "./fixtures/offline-report"

test("empty is distinct from missing, unanswered and failed", () => {
  const input = example()
  const full = summarize(input)
  expect(full.status).toBe("complete")
  expect(full.stages[5].state).toBe("not_applicable")
  expect(full.stages[4].count).toBe(0)
  const partial = summarize(example(1))
  expect(partial.status).toBe("partial")
  expect(partial.diagnostics.unansweredGoals).toBe(1)
  expect(summarize(example(2)).status).toBe("failed")
  expect(() => summarize(example(3))).toThrow()
  const missing = summarize({ cards: input.cards })
  expect(missing.status).toBe("partial")
  expect(missing.stages[4].count).toBeNull()
  expect(missing.labels).toBeNull()
  expect(missing.totals.totalTokens.value).toBeNull()
  input.findings = input.findings.replace('"unansweredGoals":0', "")
  expect(summarize(input).stages[4].state).toBe("unknown")
})

test("unverified and pending are distinct, no raw text in output", () => {
  const report = summarize(labeled())
  expect(report.labels).toEqual({ valid: 1, invalid: 1, unverified: 1, pending: 1 })
  expect(report.stages[5]).toMatchObject({ state: "partial", count: 3 })
  expect(JSON.stringify(report)).not.toContain("PRIVATE")
})

test("known omissions, truncation and missing bundles affect completeness", () => {
  const input = example()
  const b = JSON.parse(input.bundles)
  b.bundles.pop()
  input.bundles = JSON.stringify(b)
  input.goals = input.goals.replace('"targetsSkipped":0', '"targetsSkipped":2')
  const report = summarize(input)
  expect(report.diagnostics).toMatchObject({ targetsSkipped: 2, missingBundles: 1 })
  expect(report.stages.slice(2, 4).map(x => x.state)).toEqual(["partial", "partial"])
  expect(summarize({ ...example(), goals: example().goals.replace("false", "true") }).status).toBe("partial")
})

test("counts measured stages once and distinguishes unpriced from a known zero", () => {
  const input = example()
  const measured = summarize(withMetrics(input, {
    goals: { totalTokens: 42, wallSeconds: 3, costUsd: 0 },
    bundles: { totalTokens: 8, wallSeconds: 1, costUsd: 0, priced: true },
    findings: { wallSeconds: 2, costUsd: 0.01, priced: true },
  }))
  expect(measured.totals).toEqual({
    totalTokens: { value: 50, measuredStages: 2 }, stageSeconds: { value: 6, measuredStages: 3 },
    costUsd: { value: 0.01, measuredStages: 2 },
  })
  expect(measured.stages[2].costUsd).toBeNull()
  expect(measured.stages[3].costUsd).toBe(0)
  expect(summarize(input).totals.costUsd.value).toBeNull()
  expect(() => summarize(withMetrics(input, { goals: { totalTokens: 99 } }))).toThrow()
  expect(summarize(withMetrics(input, { graphs: { outcome: "skipped" } })).status).toBe("partial")
})

test("no mixed identities, invalid links, duplicate bundles or forbidden inputs", () => {
  const input = example()
  for (const key of ["runId", "snapshotId", "repo"]) {
    const goals = JSON.stringify({ ...JSON.parse(input.goals), [key]: "other" })
    expect(() => summarize({ ...input, goals })).toThrow("Không khớp")
  }
  expect(() => summarize({ ...input, bundles: input.bundles.replace("G-02", "G-01") })).toThrow("Trùng")
  expect(() => summarize({ ...input, bundles: input.bundles.replace("G-02", "G-03") })).toThrow("Liên kết")
  expect(() => summarize({ ...input, cards: input.cards.replace("demo-01", "../bad") })).toThrow()
  expect(() => summarize({ ...input, cards: input.cards.replace('"flags":{}', '"flags":{"apiKey":"PRIVATE"}') })).toThrow()
  expect(() => summarize({})).toThrow("cards.json")
})

test("binds statistics to exact inputs and fails closed on unknown labels", () => {
  const input = example()
  const copy = withMetrics(input, {})
  expect(() => summarize({ ...copy, cards: input.cards + " " })).toThrow("phiên bản")
  expect(() => summarize(withMetrics(input, { goals: { groundTruthLabel: "PRIVATE" } }))).toThrow()
  expect(() => summarize(withMetrics(input, { judge: { totalTokens: -1 } }))).toThrow()
  expect(summarize(copy).artifactsDigest).toBe(summarize(input).artifactsDigest)
  expect(summarize(copy).reportId).not.toBe(summarize(input).reportId)
})

test("optional progress must account for the same number of goals and labels", () => {
  const progress = { completed: 2, failed: 0, skipped: 0 }
  expect(() => summarize(withMetrics(example(1), { findings: { progress } }))).toThrow("B3")
  expect(() => summarize(withMetrics(labeled(), { judge: { progress } }))).toThrow("Judge")
  const stats = { progress: { completed: 3, failed: 0, skipped: 1 } }
  expect(summarize(withMetrics(labeled(), { judge: stats })).stages[5].state).toBe("partial")
})

test("decimal totals have no floating point tails, large integer totals stay exact", () => {
  const report = summarize(withMetrics(example(), {
    bundles: { wallSeconds: 45.999, costUsd: 0.1, priced: true, totalTokens: 1_000_000_000_000_001 },
    findings: { wallSeconds: 341.16, costUsd: 0.2, priced: true },
  }))
  expect(report.totals.stageSeconds.value).toBe(387.159)
  expect(report.totals.costUsd.value).toBe(0.3)
  expect(report.totals.totalTokens.value).toBe(1_000_000_000_000_043)
})
