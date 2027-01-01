import { expect, test } from "bun:test"
import { createCacheHitTelemetry, type AttemptTelemetryRecord } from "../src/architecture/telemetry"
import { graphFailure, graphFailureSchema } from "../src/graph-failure"
import { summarize } from "../src/offline-report/summary"
import { example, withMetrics } from "./fixtures/offline-report"

function sample(count = 1) {
  const base = createCacheHitTelemetry({
    inputDigest: "input", configDigest: "config", model: "PRIVATE_MODEL", provider: "provider",
  })
  const normal: AttemptTelemetryRecord = {
    phase: "discovery", stepIndex: 0, attemptIndex: 0, model: base.model,
    latencyMs: 100, promptTokens: 14, completionTokens: 6, totalTokens: 20, costUsd: null,
    finishReason: "stop", errorCategory: null,
  }
  const last: AttemptTelemetryRecord = {
    ...normal, phase: "PRIVATE_NAME/review", stepIndex: count, finishReason: "error",
    latencyMs: 249_000, errorCategory: "transport", providerError: { isTimeout: true },
    promptTokens: 0, completionTokens: 0, totalTokens: 0,
  }
  return {
    ...base, status: "failed" as const, stopReason: "provider_error" as const,
    wallClockDurationMs: 249_012 + 100 * count, cumulativeModelLatencyMs: 249_000 + 100 * count,
    totalModelCalls: count + 1, checkpointHits: 1,
    currentUsage: { promptTokens: 14 * count, completionTokens: 6 * count, totalTokens: 20 * count, costUsd: null },
    attempts: [{ ...normal, fromCheckpoint: true }, ...Array.from({ length: count }, () => normal), last],
  }
}

test("the final wait is included once, without copying provider or checkpoint data", () => {
  const f = graphFailure(sample())!
  expect(f).toMatchObject({ wallMs: 249112, modelMs: 249100, calls: 2, unknownUsageCalls: 1 })
  expect(f.attempts.at(-1)).toMatchObject({ phase: "review", latencyMs: 249000, isTimeout: true, usage: null })
  expect(f.knownUsage.totalTokens).toBe(20)
  expect(JSON.stringify(f)).not.toContain("PRIVATE")
  expect(graphFailureSchema.safeParse({ ...f, modelMs: 100 }).success).toBe(false)
  expect(graphFailureSchema.safeParse({ ...f, unknownUsageCalls: 0 }).success).toBe(false)
  expect(graphFailureSchema.safeParse({ ...f, knownUsage: { ...f.knownUsage, totalTokens: 40 } }).success).toBe(false)
})

test("latency alone does not imply a timeout, even if the call took 249 seconds", () => {
  const t = sample(0)
  t.attempts.at(-1)!.providerError = { statusCode: 503 }
  const f = graphFailure(t)!
  expect(f.attempts[0].statusCode).toBe(503)
  expect(f.attempts[0].isTimeout).toBeUndefined()
  expect(f.unknownUsageCalls).toBe(1)
})

test("bound the detail without dropping earlier usage or the final failed call", () => {
  const f = graphFailure(sample(100))!
  expect(f.attempts).toHaveLength(64)
  expect(f.calls).toBe(101)
  expect(f.knownUsage.totalTokens).toBe(2000)
  expect(f.attempts.at(-1)?.isTimeout).toBe(true)
  expect(JSON.stringify(f, null, 2).length).toBeLessThan(64 * 1024)
})

test("a verified session total replaces the partial counter once and cannot undercut it", () => {
  const input = withMetrics({ cards: example().cards }, {})
  const metrics = JSON.parse(input["report-metrics"])
  const sessionId = crypto.randomUUID()
  const at = "2026-12-30T00:00:00.000Z"
  const pending = { status: "pending" }
  const failure = graphFailure(sample())!
  const run = {
    sessionId, status: "failed", repo: metrics.repo, runId: metrics.runId, snapshotId: metrics.snapshotId,
    startedAt: at, endedAt: at, updatedAt: at,
    steps: {
      card: { status: "done", tokens: 0 }, graph: { status: "failed", failure, tokens: null as number | null },
      goal: pending, gather: pending, hypo: pending, judge: pending,
    },
  }
  const read = (totalTokens: number) => summarize({
    ...input, run: JSON.stringify(run),
    "report-metrics": JSON.stringify({ ...metrics, sessionId, stages: { graphs: { totalTokens } } }),
  })
  expect(() => read(19)).toThrow("thấp hơn")
  expect(read(29).totals.totalTokens.value).toBe(29)
  expect(read(29).totals.totalTokens.minimumTokens).toBeUndefined()
  run.steps.graph.tokens = 20
  expect(() => read(20)).toThrow("run.json")
})
