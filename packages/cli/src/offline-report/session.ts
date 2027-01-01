import { z } from "zod"
import { graphFailureSchema } from "../graph-failure"

// Only keep public counters. In particular, discard settings, raw errors and paths.
const n = z.number().int().nonnegative()
const timestamp = z.iso.datetime()
const counts = z.object({
  total: n, ok: n, failed: n,
  goals: n.optional(), rankingFailures: n.optional(), findings: n.optional(),
  valid: n.optional(), invalid: n.optional(), unverified: n.optional(),
}).refine(c => c.total === c.ok + c.failed)

const step = z.object({
  status: z.enum(["pending", "running", "done", "partial", "failed", "cancelled", "not_applicable"]),
  reused: z.boolean().default(false),
  tokens: n.nullish(),
  startedAt: timestamp.optional(),
  endedAt: timestamp.optional(),
  counts: counts.optional(),
}).refine(s => !s.endedAt || (s.startedAt && Date.parse(s.endedAt) >= Date.parse(s.startedAt)))
  .refine(s => !s.reused || !s.tokens)

const graph = z.intersection(step, z.object({ failure: graphFailureSchema.optional() })).refine(s => {
  if (!s.failure) return true
  return (s.status === "failed" || s.status === "cancelled") && !s.reused
    && s.tokens === (s.failure.unknownUsageCalls ? null : s.failure.knownUsage.totalTokens)
})

export const sessionSchema = z.object({
  sessionId: z.uuid(),
  status: z.enum(["running", "completed", "partial", "failed", "cancelled"]),
  runId: z.string(), repo: z.string(), snapshotId: z.string(),
  startedAt: timestamp, updatedAt: timestamp, endedAt: timestamp.optional(),
  steps: z.object({ card: step, graph, goal: step, gather: step, hypo: step, judge: step }).strict(),
}).refine(s => {
  const start = Date.parse(s.startedAt)
  const update = Date.parse(s.updatedAt)
  if (update < start) return false
  if (s.status === "running") return !s.endedAt
  if (!s.endedAt || Date.parse(s.endedAt) < start || Date.parse(s.endedAt) > update) return false
  return s.status !== "completed" || Object.values(s.steps).every(v =>
    v.status === "done" || v.status === "not_applicable")
})

export const sessionSteps = {
  cards: "card", graphs: "graph", goals: "goal", bundles: "gather", findings: "hypo", judge: "judge",
} as const

export function duration(s?: { startedAt?: string, endedAt?: string }) {
  return s?.startedAt && s.endedAt ? (Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 1000 : null
}

export function sessionSummary(s: z.infer<typeof sessionSchema>) {
  return {
    sessionId: s.sessionId, status: s.status, startedAt: s.startedAt, updatedAt: s.updatedAt,
    endedAt: s.endedAt ?? null, wallSeconds: duration(s),
    ...(s.steps.graph.failure ? { graphFailure: s.steps.graph.failure } : {}),
  }
}
