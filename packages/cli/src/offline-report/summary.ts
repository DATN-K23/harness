import { createHash } from "node:crypto"
import { z } from "zod"
import {
  BundlesFileSchema, CardsFileSchema, FindingsFileSchema, GoalsFileSchema, GraphsFileSchema,
  checkAuditArtifactLinks,
} from "@harness/protocol"
import { duration, sessionSchema, sessionSteps, sessionSummary } from "./session"

export const files = ["cards", "graphs", "goals", "bundles", "findings"] as const
export const stages = [...files, "judge"] as const
export type Stage = typeof stages[number]
export type Inputs = Partial<Record<typeof files[number] | "run" | "report-metrics", string>>
type State = "recorded" | "missing" | "partial" | "failed" | "skipped" | "not_applicable" | "unknown"
export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")
export const identifier = z.string().max(160).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
  .refine(s => !/^(sk-|gh[pousr]_|github_pat_|AKIA|oc_sk_)/i.test(s))
const count = z.number().int().nonnegative()
const amount = z.number().finite().nonnegative()
const measurement = z.object({
  totalTokens: count.optional(),
  wallSeconds: amount.optional(),
  costUsd: amount.optional(),
  priced: z.boolean().optional(),
  progress: z.object({ completed: count, failed: count, skipped: count }).strict().optional(),
  outcome: z.enum(["failed", "skipped", "partial"]).optional(),
}).strict()
const metricsSchema = z.object({
  schemaVersion: z.literal(1),
  repo: identifier, runId: identifier, snapshotId: identifier,
  sessionId: z.uuid().optional(),
  artifactsDigest: z.string().regex(/^[a-f0-9]{64}$/),
  stages: z.partialRecord(z.enum(stages), measurement),
}).strict()

// Never include parser messages, paths from the input, prompts or free text in diagnostics.
export class ReportError extends Error {}
function decode<T>(key: string, text: string, schema: z.ZodType<T>): T {
  try {
    return schema.parse(JSON.parse(text))
  } catch {
    throw new ReportError(`Dữ liệu không hợp lệ trong ${key}.json`)
  }
}

function counter(value: unknown): number | null {
  if (value === undefined) return null
  const parsed = count.safeParse(value)
  if (!parsed.success) throw new ReportError("Bộ đếm không hợp lệ")
  return parsed.data
}

function total(values: (number | null)[]) {
  const measured = values.filter(value => value !== null)
  const sum = measured.reduce((acc, value) => acc + value, 0)
  if (!Number.isFinite(sum)) throw new ReportError("Số đo vượt giới hạn")
  // Avoid binary rounding tails in decimal totals without rounding large integer token counts.
  const value = Number.isInteger(sum) ? sum : Number(sum.toPrecision(15))
  return { value: measured.length ? value : null, measuredStages: measured.length }
}

export function summarize(input: Inputs) {
  if (input.cards === undefined) throw new ReportError("Thiếu cards.json")
  const cards = decode("cards", input.cards, CardsFileSchema)
  const graphs = input.graphs === undefined ? undefined : decode("graphs", input.graphs, GraphsFileSchema)
  const goals = input.goals === undefined ? undefined : decode("goals", input.goals, GoalsFileSchema)
  const bundles = input.bundles === undefined ? undefined : decode("bundles", input.bundles, BundlesFileSchema)
  const findings = input.findings === undefined ? undefined : decode("findings", input.findings, FindingsFileSchema)
  const artifacts = { cards, graphs, goals, bundles, findings }
  const { repo, runId, snapshotId } = cards
  const identity = { repo, runId, snapshotId }
  const sameIdentity = (v: typeof identity) =>
    v.repo === repo && v.runId === runId && v.snapshotId === snapshotId
  if (![repo, runId, snapshotId].every(id => identifier.safeParse(id).success)) {
    throw new ReportError("Định danh không an toàn để xuất báo cáo")
  }
  if (files.some(key => artifacts[key] && !sameIdentity(artifacts[key]))) {
    throw new ReportError("Không khớp repo, runId hoặc snapshotId")
  }
  if (checkAuditArtifactLinks(artifacts).length) throw new ReportError("Liên kết giữa các artifact không hợp lệ")
  const bundleIds = new Set(bundles?.bundles.map(b => b.goalId))
  if (bundles && bundleIds.size !== bundles.bundles.length) throw new ReportError("Trùng goalId trong bundles.json")

  const digests = files.map(file => ({ file, sha256: input[file] === undefined ? null : sha256(input[file]) }))
  const artifactsDigest = sha256(JSON.stringify(digests))
  const session = input.run === undefined ? undefined : decode("run", input.run, sessionSchema)
  if (session && !sameIdentity(session)) throw new ReportError("run.json không khớp định danh hồ sơ")
  const raw = input["report-metrics"]
  const metrics = raw === undefined ? undefined : decode("report-metrics", raw, metricsSchema)
  if (metrics && (!sameIdentity(metrics) || metrics.artifactsDigest !== artifactsDigest ||
    metrics.sessionId !== session?.sessionId)) {
    throw new ReportError("Thống kê thuộc phiên bản khác")
  }

  const labels = { valid: 0, invalid: 0, unverified: 0, pending: 0 }
  for (const f of findings?.findings ?? []) labels[f.judge?.verdict ?? "pending"]++
  const unanswered = counter(findings?.producer.flags.unansweredGoals)
  const targetsSkipped = counter(goals?.producer.flags.targetsSkipped)
  const graphRankFailures = counter(bundles?.producer.flags.graphRankFailureCount)
  const truncated = goals?.producer.flags.truncated
  if (truncated !== undefined && typeof truncated !== "boolean") throw new ReportError("Cờ truncated không hợp lệ")
  if (goals && unanswered !== null && unanswered > goals.goals.length) {
    throw new ReportError("Số goal chưa trả lời lớn hơn số goal trong hồ sơ")
  }
  const missingBundles = goals && bundles ? goals.goals.length - bundleIds.size : null
  const counts = {
    cards: cards.cards.length, graphs: graphs?.graphs.length ?? null, goals: goals?.goals.length ?? null,
    bundles: bundles?.bundles.length ?? null, findings: findings?.findings.length ?? null,
    judge: findings ? findings.findings.length - labels.pending : null,
  }

  if (session) {
    const { card, graph, goal, gather, hypo, judge } = session.steps
    const check = (reported: number | undefined, actual: number | null) => {
      if (reported !== undefined && actual !== null && reported !== actual) {
        throw new ReportError("Số liệu của run.json không khớp với hồ sơ")
      }
    }
    check(card.counts?.total, counts.cards)
    check(graph.counts?.total, counts.graphs)
    check(goal.counts?.goals, counts.goals)
    check(goal.counts?.failed, targetsSkipped)
    check(gather.counts?.total, counts.bundles)
    check(gather.counts?.rankingFailures, graphRankFailures)
    check(hypo.counts?.total, counts.goals)
    check(hypo.counts?.failed, unanswered)
    check(hypo.counts?.findings, counts.findings)
    check(judge.counts?.total, counts.findings)
    check(judge.counts?.ok, counts.judge)
    if (findings) {
      check(judge.counts?.valid, labels.valid)
      check(judge.counts?.invalid, labels.invalid)
      check(judge.counts?.unverified, labels.unverified)
      if (judge.status === "not_applicable") check(0, counts.findings)
    }
  }

  function state(key: Stage): State {
    const step = session?.steps[sessionSteps[key]]
    if (step?.status === "failed") return "failed"
    if (step?.status === "not_applicable") return "not_applicable"
    if (step && step.status !== "done") return "partial"
    const { outcome, progress } = metrics?.stages[key] ?? {}
    if (outcome === "failed") return "failed"
    if (key === "findings" && unanswered && unanswered === goals?.goals.length) return "failed"
    if (progress?.failed && !progress.completed && !progress.skipped) return "failed"
    if (outcome === "skipped" && progress && (progress.completed || progress.failed)) {
      throw new ReportError("Trạng thái bỏ qua không khớp với số liệu")
    }
    if (outcome) return outcome
    if (progress && (progress.failed || progress.skipped)) return "partial"
    if (counts[key] === null) return "missing"
    if (key === "judge") {
      if (!counts.findings) return "not_applicable"
      return labels.pending ? "partial" : "recorded"
    }
    if (key === "goals" && (targetsSkipped || truncated || counts.goals === 0)) return "partial"
    if (key === "bundles" && (missingBundles || graphRankFailures)) return "partial"
    if (key === "findings") {
      if (findings?.producer.flags.truncated === true) return "partial"
      if (unanswered === null && !step?.counts) return "unknown"
      if (unanswered && unanswered > 0) return "partial"
    }
    return "recorded"
  }

  const failure = session?.steps.graph.failure
  const extraGraphTokens = metrics?.stages.graphs?.totalTokens
  if (failure && extraGraphTokens !== undefined && extraGraphTokens < failure.knownUsage.totalTokens) {
    throw new ReportError("Số token bổ sung thấp hơn số đã đo của Graph")
  }
  const rows = stages.map(stage => {
    const extra = metrics?.stages[stage]
    const flags = stage === "judge" ? undefined : artifacts[stage]?.producer.flags
    const progress = extra?.progress
    if (progress) {
      const unfinished = progress.failed + progress.skipped
      const attempts = unfinished + progress.completed
      if (!Number.isSafeInteger(attempts)) throw new ReportError("Tổng số mục vượt giới hạn")
      if (stage === "findings" && ((goals && attempts !== counts.goals) ||
        (unanswered !== null && unanswered !== unfinished))) {
        throw new ReportError("Tiến độ B3 không khớp hồ sơ")
      }
      if (stage === "judge" && findings && (attempts !== counts.findings || counts.judge !== progress.completed)) {
        throw new ReportError("Tiến độ Judge không khớp nhãn đã lưu")
      }
    }
    const step = session?.steps[sessionSteps[stage]]
    // A reused artifact can carry usage from a different session.
    const tokens = step ? step.tokens ?? null : counter(flags?.totalTokens)
    const seconds = duration(step)
    if (seconds !== null && extra?.wallSeconds !== undefined && seconds !== extra.wallSeconds) {
      throw new ReportError("Hai nguồn không khớp thời lượng")
    }
    if (step?.reused && (extra?.totalTokens || extra?.wallSeconds || extra?.costUsd)) {
      throw new ReportError("Không thể tính lại chi phí của bước đã dùng lại")
    }
    if (tokens !== null && extra?.totalTokens !== undefined && extra.totalTokens !== tokens) {
      throw new ReportError("Hai nguồn không khớp số token")
    }
    return {
      stage, state: state(stage), count: counts[stage], ...(progress ? { progress } : {}),
      ...(step ? { sessionState: step.status, reused: step.reused, counts: step.counts } : {}),
      totalTokens: step?.reused ? 0 : tokens ?? extra?.totalTokens ?? null,
      wallSeconds: seconds ?? extra?.wallSeconds ?? null,
      costUsd: extra?.priced === true ? extra.costUsd ?? null : null,
    }
  })
  const issues = rows.filter(r => r.state !== "recorded" && r.state !== "not_applicable")
  const failed = session?.status === "failed" || issues.some(r =>
    r.state === "failed" && !(r.stage === "judge" && session?.status === "partial"))
  const partial = issues.length > 0 || (session && session.status !== "completed")
  const status = failed ? "failed" : partial ? "partial" : "complete"
  const tokens = total(rows.map(r => r.totalTokens))
  const partialGraph = failure && failure.unknownUsageCalls > 0 && extraGraphTokens === undefined
  const totals = {
    totalTokens: {
      ...tokens,
      ...(partialGraph ? { value: null, minimumTokens: (tokens.value ?? 0) + failure.knownUsage.totalTokens } : {}),
    },
    stageSeconds: total(rows.map(r => r.wallSeconds)),
    costUsd: total(rows.map(r => r.costUsd)),
  }
  if (!Number.isSafeInteger(totals.totalTokens.minimumTokens ?? totals.totalTokens.value ?? 0)) {
    throw new ReportError("Tổng token vượt giới hạn")
  }
  const body = {
    schemaVersion: 1, ...identity, status, artifactsDigest, digests,
    ...(session ? { session: sessionSummary(session) } : {}),
    metricsDigest: raw === undefined ? null : sha256(raw), stages: rows, totals,
    labels: findings ? labels : null,
    diagnostics: { targetsSkipped, truncated: truncated ?? null, graphRankFailures, missingBundles, unansweredGoals: unanswered },
  } as const
  return { reportId: sha256(JSON.stringify(body)), ...body }
}

export type OfflineReport = ReturnType<typeof summarize>
