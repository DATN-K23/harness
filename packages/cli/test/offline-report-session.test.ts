import { expect, test } from "bun:test"
import { markdown } from "../src/offline-report/markdown"
import { summarize } from "../src/offline-report/summary"
import { example, withMetrics } from "./fixtures/offline-report"

const start = "2026-12-29T11:00:00.000Z"
const end = "2026-12-29T11:00:03.500Z"
const counts = { total: 2, ok: 2, failed: 0 }
const data = example()
function record() {
  return {
    sessionId: crypto.randomUUID(), runId: "demo-01", snapshotId: "snaps_01", repo: "demo",
    startedAt: start, updatedAt: end, endedAt: end, status: "completed",
    settings: { endpointHost: "PRIVATE" },
    steps: {
      card: { status: "done", reused: true },
      graph: { status: "done", tokens: 17, startedAt: start, endedAt: end },
      goal: { status: "done", reused: true, counts: { ...counts, goals: 2 } },
      gather: { status: "done", counts },
      hypo: { status: "done", counts: { ...counts, findings: 0 }, error: "/PRIVATE" },
      judge: { status: "not_applicable" },
    },
  }
}
const report = (session: unknown) => summarize({ ...data, run: JSON.stringify(session) })

test("session strips private fields and accounts only for usage in this session", () => {
  const r = record()
  const result = report(r)
  expect(result.session).toMatchObject({ status: "completed", wallSeconds: 3.5, sessionId: r.sessionId })
  expect(result.stages[2]).toMatchObject({ reused: true, totalTokens: 0 })
  expect(result.stages[3].totalTokens).toBeNull()
  expect(result.totals.totalTokens.value).toBe(17)
  expect(markdown(result)).toContain(r.sessionId)
  expect(JSON.stringify(result) + markdown(result)).not.toContain("PRIVATE")
  expect(result.reportId).not.toBe(report(record()).reportId)
})

test("a session still running, cancelled or failed is never a completed report", () => {
  const r = record()
  const interrupted = report({ ...r, endedAt: undefined, status: "running" })
  expect(interrupted.session?.wallSeconds).toBeNull()
  expect(interrupted.status).toBe("partial")
  expect(report({ ...r, status: "cancelled" }).status).toBe("partial")
  expect(report({ ...r, status: "failed" }).status).toBe("failed")
  expect(() => report({ ...r, endedAt: "2025-01-01T00:00:00Z" })).toThrow("run.json")
})

test("rejects a session with inconsistent identity, counts or step status", () => {
  const r = record()
  expect(() => report({ ...r, repo: "other" })).toThrow("run.json")
  expect(() => report({ ...r, runId: "other" })).toThrow("run.json")
  expect(() => report({ ...r, snapshotId: "other" })).toThrow("run.json")
  r.steps.goal.counts.goals = 9
  expect(() => report(r)).toThrow("run.json")
  r.steps.goal.counts.goals = 2
  r.steps.goal.status = "pending"
  expect(() => report(r)).toThrow("run.json")
})

test("sidecar from another session with the same artifacts is refused", () => {
  const session = record()
  const input = { ...data, run: JSON.stringify(session) }
  const measured = withMetrics(input, { graphs: { totalTokens: 17 } })
  expect(() => summarize(measured)).toThrow("phiên bản")
  const meta = { ...JSON.parse(measured["report-metrics"]), sessionId: session.sessionId }
  const evaluate = () => summarize({ ...input, "report-metrics": JSON.stringify(meta) })
  expect(evaluate().totals.totalTokens.value).toBe(17)
  meta.stages.graphs.totalTokens = 18
  expect(evaluate).toThrow("token")
  meta.stages = { goals: { totalTokens: 42 } }
  expect(evaluate).toThrow("dùng lại")
})

test("old artifacts retain their report format and a truncated file never looks complete", () => {
  const r = summarize(data)
  expect(r.session).toBeUndefined()
  expect(summarize(withMetrics(data, { judge: { outcome: "failed" } })).status).toBe("failed")
  expect(r.totals.totalTokens.value).toBe(42)
  expect(markdown(r)).not.toContain("Phiên thực thi")
  const findings = JSON.parse(data.findings)
  findings.producer.flags.truncated = true
  expect(summarize({ ...data, findings: JSON.stringify(findings) }).status).toBe("partial")
})
