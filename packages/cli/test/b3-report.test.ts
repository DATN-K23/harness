import { expect, test } from "bun:test"
import { FindingRepairInstruction } from "@harness/core"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { account } from "../src/b3-report/accounting"
import { exportB3 } from "../src/b3-report/cli"
import { csv, markdown } from "../src/b3-report/render"

const time = "2026-12-01T01:00:00.000Z"
const identity = { schemaVersion: 1, runId: "demo", repo: "demo", snapshotId: "snap" }
const event = (type: string, payload: object) => ({ type, payload })
const attempt = (tokens: number) => event("provider.attempted", {
  costUsd: 0, usage: { totalTokens: tokens, promptTokens: tokens - 1, completionTokens: 1 },
})
const ok = event("model.responded", { finishReason: "stop" })
const stop = event("run.budget_exhausted", { reason: "context_budget" })
const allocation = (remaining: number, window = 100) => event("context.allocated", { telemetry: {
  estimatedInputTokens: 12, estimatedOutputTokens: 4, estimatedSafetyTokens: 2,
  budgetRemainingTokens: remaining, windowLimitTokens: window,
} })
function trace(runId: string, content: string, cap: number, tail: ReturnType<typeof event>[],
  output = content.startsWith("Try to prove") ? '{"result":"holds","reason":"ok"}' : '{"findings":[]}') {
  return { runId, output, events: [
    event("run.started", { snapshot: { budget: { totalTokenBudget: cap } } }),
    event("context.item_added", { item: { type: "candidate_finding", content } }), ...tail,
  ].map((e, i) => ({ ...e, runId, occurredAt: time, sequence: i + 1 })) }
}
function fixture(tail = [allocation(10), stop], cap = 10) {
  const pending = { status: "pending" }
  const run = { ...identity, sessionId: crypto.randomUUID(), status: "partial",
    startedAt: time, endedAt: time, updatedAt: time,
    steps: { card: pending, graph: pending, goal: pending, gather: pending, judge: pending,
      hypo: { status: "partial", startedAt: time, endedAt: time, tokens: 90, counts: { total: 2, ok: 1, failed: 1 } } },
  }
  const goals = { ...identity, goals: [{ id: "G-01", question: "PRIVATE question 1?" }, { id: "G-02", question: "PRIVATE question 2?" }] }
  const findings = { ...identity, producer: { flags: {
    maxStageTokens: 100, maxRunTokens: 100, truncated: true, unansweredGoals: 1,
  } } }
  const rows = [trace("a", goals.goals[0].question, 100, [attempt(70), ok]),
    trace("b", "Try to prove the report WRONG", 30, [attempt(20), ok]),
    trace("c", goals.goals[1].question, cap, tail)]
  const input = () => ({ run: JSON.stringify(run), goals: JSON.stringify(goals),
    findings: JSON.stringify(findings), trace: JSON.stringify(rows) })
  return { run, rows, input, findings }
}

test("stage budget includes separate review usage and leaves the last goal with zero calls", () => {
  const r = account(fixture().input())
  expect(r.total).toMatchObject({ calls: 2, input: 88, output: 2, knownTokens: 90 })
  expect(r.searches.knownTokens).toBe(70)
  expect(r.reviews.knownTokens).toBe(20)
  expect(r.goals[0].combined.knownTokens).toBe(90)
  expect(r.goals[1].search).toMatchObject({ reason: "stage_budget", noProviderCall: true })
  expect(JSON.stringify(r) + markdown(r) + csv(r)).not.toContain("PRIVATE")
})

test("distinguishes run, context, overlapping and missing evidence", () => {
  const classify = (remaining: number, window: number) => {
    const f = fixture([allocation(remaining, window), stop], 100)
    f.findings.producer.flags.maxStageTokens = 300
    return account(f.input()).goals[1].search.reason
  }
  expect(classify(10, 100)).toBe("run_budget")
  expect(classify(80, 10)).toBe("context_window")
  expect(classify(10, 10)).toBe("budget_unknown")
  expect(account(fixture([stop]).input()).goals[1].search.reason).toBe("budget_unknown")
})

test("missing provider usage remains unknown and a provider failure is identified", () => {
  const f = fixture([event("provider.attempted", { usage: null }), event("run.failed", { reason: "provider_permanent" })])
  const r = account(f.input())
  expect(r.goals[1].search.reason).toBe("provider_error")
  expect(r.total.missingUsage).toBe(1)
  expect(markdown(r)).toContain("≥ 90")
})

test("rejects inconsistent accounting, duplicated traces and ambiguous goal links", () => {
  const f = fixture()
  f.run.steps.hypo.tokens++
  expect(() => account(f.input())).toThrow("Tổng token")
  f.run.steps.hypo.tokens--
  f.rows.push(f.rows[2])
  expect(() => account(f.input())).toThrow("Trace trùng")
  f.rows.pop()
  f.rows[2] = trace("d", "PRIVATE question 1? PRIVATE question 2?", 10, [stop])
  expect(() => account(f.input())).toThrow("Không ghép")
})

test("reports reasoning and cached tokens with confirmed USD cost only when every call is priced", () => {
  const f = fixture()
  const priced = (e: any, usage: object, costUsd: number) => {
    e.payload.usage = usage
    e.payload.costUsd = costUsd
  }
  priced(f.rows[0].events[2], { promptTokens: 60, completionTokens: 10, totalTokens: 70, reasoningTokens: 4, cachedTokens: 20 }, 0.12)
  priced(f.rows[1].events[2], { promptTokens: 18, completionTokens: 2, totalTokens: 20, cachedTokens: 5 }, 0.03)
  const r = account(f.input())
  expect(r.total).toMatchObject({ reasoningTokens: 4, reasoningCalls: 1, cachedTokens: 25, cachedCalls: 2, costUsd: 0.15, priced: true })
  expect(markdown(r)).toContain("0.1500")
  expect(csv(r)).toContain(",0.15,1,")

  ;(f.rows[1].events[2] as any).payload.usage.pricing = "unpriced"
  const unpriced = account(f.input())
  expect(unpriced.total).toMatchObject({ costUsd: 0, priced: false })
  expect(markdown(unpriced)).not.toContain("0.1500")
  expect(csv(unpriced)).toContain(",,0,")
})

test("keeps cost of cancelled and failed attempts when usage was billed", () => {
  for (const [tail, reason] of [
    [[attempt(15), event("run.cancelled", { reason: "cancelled_by_user", boundary: "before_provider_call" })], "cancelled"],
    [[attempt(15), event("run.failed", { reason: "provider_permanent" })], "provider_error"],
  ] as const) {
    const f = fixture([...tail] as any, 10)
    f.run.steps.hypo.tokens = 105
    const used = f.rows[2].events[2] as any
    used.payload.usage = { promptTokens: 13, completionTokens: 2, totalTokens: 15, reasoningTokens: 1 }
    used.payload.costUsd = 0.05
    // Whether the provider billed before the cancellation/failure or not, the report keeps the recorded cost.
    const r = account(f.input())
    expect(r.goals[1].search.reason).toBe(reason)
    expect(r.total).toMatchObject({ costUsd: 0.05, priced: true, knownTokens: 105 })
  }
})

test("still counts a zero-token priced failure as known zero instead of missing usage", () => {
  const f = fixture([event("provider.attempted", { costUsd: 0, pricing: "priced",
    usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, pricing: "priced" } }), event("run.failed", { reason: "provider_permanent" })])
  const r = account(f.input())
  expect(r.total).toMatchObject({ calls: 3, missingUsage: 0, knownTokens: 90, costUsd: 0, priced: true })
  expect(r.goals[1].search.reason).toBe("provider_error")
})

test("reports simultaneous limits and incomplete replies without calling them answered", () => {
  for (const tail of [
    [allocation(10, 100), event("run.budget_exhausted", { reason: "context_budget", observedLimits: ["context_budget", "total_tokens"] })],
    [allocation(10, 100), event("run.budget_exhausted", { reason: "max_steps", observedLimits: ["max_steps", "wall_clock"] })],
  ]) {
    const f = fixture(tail)
    expect(account(f.input()).goals[1].search.reason).toBe("budget_unknown")
  }
  const f = fixture([attempt(10), event("model.responded", { finishReason: "length" })])
  f.run.steps.hypo.tokens = 100
  const r = account(f.input())
  expect(r.goals[1].search.reason).toBe("incomplete")
  expect(markdown(r)).toContain("Phản hồi chưa hoàn chỉnh")
  const invalid = fixture([attempt(10), event("model.responded", { finishReason: "stop" })])
  invalid.run.steps.hypo.tokens = 100
  invalid.rows[2].output = "prose instead of JSON"
  expect(account(invalid.input()).goals[1].search.reason).toBe("invalid_reply")
})

test("reads old traces with the previous JSON parser when run.json anchors its answer count", () => {
  const f = fixture([stop])
  const question1 = JSON.parse(f.input().goals).goals[0].question
  const question2 = JSON.parse(f.input().goals).goals[1].question
  f.rows[0].output = '{"findings":[]}\n\nNote: this function touches {owner} only.'
  f.rows.splice(1, 1)
  f.rows[1] = trace("c", question2, 10, [allocation(10), stop])
  f.run.steps.hypo.tokens = 70
  f.run.steps.hypo.counts = { total: 2, ok: 0, failed: 2 }
  f.findings.producer.flags.maxStageTokens = 80
  f.findings.producer.flags.unansweredGoals = 2
  const r = account(f.input())
  expect(r.answered).toBe(0)
  expect(r.goals[0].search.reason).toBe("invalid_reply")
  expect(r.goals[1].search.reason).toBe("stage_budget")
})

test("counts retry tokens and repairs separately from the final search", () => {
  const f = fixture()
  const question = JSON.parse(f.input().goals).goals[0].question
  const question2 = JSON.parse(f.input().goals).goals[1].question
  const first = trace("r1", question, 100, [attempt(30), event("model.responded", { finishReason: "stop" })], "I will describe it in prose.")
  const repair = trace("r2", `${question}\n\n${FindingRepairInstruction}`, 70, [attempt(40), ok])
  const review = trace("r3", "Try to prove the report WRONG", 30, [attempt(20), ok])
  f.rows.splice(0, f.rows.length, first, repair, review, trace("r4", question2, 10, [stop]))
  const r = account(f.input())
  expect(r.goals[0].retries).toHaveLength(1)
  expect(r.goals[0].retries[0]!.reason).toBe("invalid_reply")
  expect(r.goals[0].search.reason).toBe("answered")
  expect(r.goals[0].combined.knownTokens).toBe(90)
  expect(csv(r).split("\r\n")[1]).toMatch(/,1,1$/)
})

test("offline export is idempotent, source-safe and detects tampering", async () => {
  const root = await mkdtemp(join(tmpdir(), "test-b3-"))
  try {
    const dir = join(root, "input"), out = join(root, "out")
    await mkdir(dir)
    for (const [k, data] of Object.entries(fixture().input())) {
      await writeFile(join(dir, k === "trace" ? "findings.trace.json" : k + ".json"), data)
    }
    await expect(exportB3(dir, join(dir, "inside"))).rejects.toThrow("nằm ngoài")
    const r = await exportB3(dir, out)
    expect(await exportB3(dir, out)).toEqual(r)
    const file = join(r.target, "goals.csv")
    expect((await readFile(file, "utf8")).trim().split("\n")).toHaveLength(3)
    await writeFile(file, "changed")
    await expect(exportB3(dir, out)).rejects.toThrow("không còn khớp")
  } finally { await rm(root, { recursive: true, force: true }) }
})
