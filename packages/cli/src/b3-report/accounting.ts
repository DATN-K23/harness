import { z } from "zod"
import { FindingRepairInstruction, parseJsonObject } from "@harness/core"
import { TokenUsageSchema } from "@harness/protocol"
import { sessionSchema } from "../offline-report/session"
import { identifier, ReportError, sha256 } from "../offline-report/summary"

const n = z.number().int().nonnegative()
const identity = { schemaVersion: z.literal(1), runId: identifier, snapshotId: identifier, repo: identifier }
const goalsFile = z.object({
  ...identity, goals: z.array(z.object({ id: z.string().regex(/^G-[0-9]+$/), question: z.string().min(1) })),
})
const findingsFile = z.object({
  ...identity, producer: z.object({ flags: z.object({
    maxRunTokens: n.positive(), maxStageTokens: n.positive(), unansweredGoals: n, truncated: z.boolean(),
  }) }),
})
const decision = z.object({
  estimatedInputTokens: n, estimatedSafetyTokens: n, estimatedOutputTokens: n,
  windowLimitTokens: n.positive(), budgetRemainingTokens: n,
})
const event = z.object({
  type: z.string(), sequence: n, runId: z.string(), occurredAt: z.iso.datetime(),
  payload: z.record(z.string(), z.unknown()),
})
const traceFile = z.array(z.object({
  runId: z.string().min(1), events: z.array(event).min(1),
  output: z.string().nullish(),
}))
type Trace = z.infer<typeof traceFile>[number]
type Limits = z.infer<typeof findingsFile>["producer"]["flags"]
export type Inputs = Record<"run" | "goals" | "findings" | "trace", string>

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new ReportError(reason)
}

export const labels = {
  answered: "Đã trả lời",
  run_budget: "Hết ngân sách lượt xử lý",
  stage_budget: "Hết ngân sách chung B3",
  context_window: "Vượt cửa sổ ngữ cảnh",
  budget_unknown: "Giới hạn chưa phân biệt được",
  provider_error: "Lỗi dịch vụ",
  incomplete: "Phản hồi chưa hoàn chỉnh",
  invalid_reply: "Phản hồi sai định dạng",
  wall_clock: "Hết thời gian",
  cost_budget: "Hết ngân sách chi phí",
  max_steps: "Hết số bước",
  max_tool_calls: "Hết số lượt công cụ",
  no_progress: "Không có tiến triển",
  cancelled: "Đã hủy",
  unknown: "Chưa rõ nguyên nhân",
} as const
type Reason = keyof typeof labels

// Interpret the last recorded decision only. Never use a previous successful allocation
// to explain a later failure. A reduced cap alone does not prove the stage caused it.
// Old traces were produced before the balanced-object parser; run.json counts.ok anchors which interpretation applies.
function legacyJsonObject(text: string): Record<string, unknown> | undefined {
  const trimmed = text.trim()
  const fence = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/i.exec(trimmed)?.[1]
  const tryRecord = (candidate: string): Record<string, unknown> | undefined => {
    try {
      const parsed: unknown = JSON.parse(candidate)
      return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined
    } catch { return undefined }
  }
  const direct = tryRecord((fence === undefined ? trimmed : fence.trim()))
  if (direct !== undefined) return direct
  const first = trimmed.indexOf("{"); const last = trimmed.lastIndexOf("}")
  if (first === -1 || last <= first || trimmed.startsWith("[")) return undefined
  return tryRecord(trimmed.slice(first, last + 1).trim())
}

function reasonOf(t: Trace, limits: Limits, cap: number, spentBefore: number | null, kind: "search" | "review", legacy = false): Reason {
  const end = t.events.at(-1)!
  const lastAttempt = t.events.findLast(e => e.type === "provider.attempted")
  if (end.type === "run.cancelled") return "cancelled"
  if (end.type === "run.budget_exhausted") {
    const reason = end.payload.reason
    const observed = Array.isArray(end.payload.observedLimits) ? [...new Set(end.payload.observedLimits)] : []
    if (observed.length > 1) return "budget_unknown"
    if (observed.some(limit => limit !== "context_budget" && limit !== "total_tokens")) {
      return reason === observed[0] ? reason as Reason : "budget_unknown"
    }
    if (reason === "wall_clock" || reason === "cost_budget" || reason === "max_steps" ||
      reason === "max_tool_calls" || reason === "no_progress") return reason
    if (reason !== "context_budget" && reason !== "total_tokens") return "budget_unknown"
    if (observed.length === 1 && observed[0] !== reason) return "budget_unknown"
    const last = t.events.findLast(e => e.type === "context.allocated")
    if (!last || (lastAttempt && last.sequence < lastAttempt.sequence)) return "budget_unknown"
    const parsed = decision.safeParse(last.payload.telemetry)
    if (!parsed.success) return "budget_unknown"
    const a = parsed.data
    const required = a.estimatedInputTokens + a.estimatedSafetyTokens + a.estimatedOutputTokens
    const overWindow = required > a.windowLimitTokens
    const overBudget = required > a.budgetRemainingTokens
    if (overWindow && !overBudget) return "context_window"
    if (overWindow || !overBudget || a.budgetRemainingTokens > cap) return "budget_unknown"
    if (cap === limits.maxRunTokens) return "run_budget"
    const used = cap - a.budgetRemainingTokens
    if (spentBefore !== null && cap === Math.max(1, limits.maxStageTokens - spentBefore)
      && cap < limits.maxRunTokens && used + required <= limits.maxRunTokens) return "stage_budget"
    return "budget_unknown"
  }
  if (end.type === "run.completed") {
    if (end.payload.outputTruncated === true) return "incomplete"
    return replyReason(t, kind, legacy)
  }
  if (end.type === "model.responded") {
    if (end.payload.finishReason === "length") return "incomplete"
    if (end.payload.finishReason === "stop" && typeof t.output === "string" && t.output.trim() !== "")
      return replyReason(t, kind, legacy)
  }
  if (end.payload.reason === "schema_repair_exhausted") return "invalid_reply"
  if (end.type === "provider.failed" || String(end.payload.reason).startsWith("provider_") ||
    (lastAttempt?.payload.errorCategory && !t.output)) return "provider_error"
  return "unknown"
}

function replyReason(t: Trace, kind: "search" | "review", legacy: boolean): Reason {
  if (typeof t.output !== "string" || t.output.trim() === "") return "incomplete"
  const parsed = legacy ? legacyJsonObject(t.output) : parseJsonObject(t.output)
  if (parsed === undefined) return "invalid_reply"
  if (kind === "search") return Array.isArray(parsed.findings) ? "answered" : "invalid_reply"
  return typeof parsed.result === "string" ? "answered" : "invalid_reply"
}

function zero() {
  return {
    calls: 0, missingUsage: 0, input: 0, output: 0, knownTokens: 0, elapsedMs: 0,
    reasoningTokens: 0, reasoningCalls: 0, cachedTokens: 0, cachedCalls: 0, costUsd: 0, priced: false,
  }
}
type Usage = ReturnType<typeof zero>
export function sumUsages(items: readonly Usage[]): Usage {
  const total = zero()
  for (const x of items) {
    for (const k of ["calls", "missingUsage", "input", "output", "knownTokens", "elapsedMs",
      "reasoningTokens", "reasoningCalls", "cachedTokens", "cachedCalls"] as const) {
      total[k] += x[k]
      check(Number.isSafeInteger(total[k]), "Số đo vượt giới hạn.")
    }
    total.costUsd += x.costUsd
    check(Number.isFinite(total.costUsd), "Số đo vượt giới hạn.")
  }
  total.priced = total.calls > 0 && total.missingUsage === 0 && items.every(x => x.calls === 0 || x.priced)
  if (!total.priced) total.costUsd = 0
  return total
}
function measure(t: Trace, elapsedMs: number): Usage {
  const rows = t.events.filter(e => e.type === "provider.attempted").map(e => {
    const raw = (e.payload.usage ?? null) as Record<string, unknown> | null
    const u = TokenUsageSchema.nullish().parse(e.payload.usage)
    if (!u) return { ...zero(), calls: 1, missingUsage: 1 }
    const rawCost = typeof e.payload.costUsd === "number" && Number.isFinite(e.payload.costUsd) && e.payload.costUsd >= 0
      ? e.payload.costUsd : null
    const priced = rawCost !== null && raw?.pricing !== "unpriced"
    return {
      calls: 1, missingUsage: 0, input: u.promptTokens, output: u.completionTokens, knownTokens: u.totalTokens,
      elapsedMs: 0,
      reasoningTokens: typeof u.reasoningTokens === "number" ? u.reasoningTokens : 0,
      reasoningCalls: typeof u.reasoningTokens === "number" ? 1 : 0,
      cachedTokens: typeof u.cachedTokens === "number" ? u.cachedTokens : 0,
      cachedCalls: typeof u.cachedTokens === "number" ? 1 : 0,
      // The provider's own unpriced marker wins over a numeric placeholder cost.
      costUsd: priced ? rawCost : 0,
      priced,
    }
  })
  return { ...sumUsages(rows), elapsedMs }
}

type Entry = { reason: Reason, noProviderCall: boolean, usage: Usage }
type Goal = { goalId: string, search: Entry, retries: Entry[], reviews: Entry[] }

function compute(input: Inputs) {
  const session = sessionSchema.parse(JSON.parse(input.run))
  const goals = goalsFile.parse(JSON.parse(input.goals))
  const findings = findingsFile.parse(JSON.parse(input.findings))
  const traces = traceFile.parse(JSON.parse(input.trace))
  const step = session.steps.hypo
  const limits = findings.producer.flags
  check([goals, findings].every(f => f.repo === session.repo && f.runId === session.runId &&
    f.snapshotId === session.snapshotId), "Các tệp không cùng định danh.")
  check(!step.reused && step.startedAt && step.endedAt && step.counts, "Thiếu phiên B3 độc lập có số đếm.")
  check(new Set(goals.goals.map(g => g.id)).size === goals.goals.length, "Trùng mã goal.")
  const startedAt = step.startedAt
  const endedAt = step.endedAt
  const counts = step.counts
  const buildRows = (legacy: boolean) => {
  const rows: Goal[] = []
  const ids = new Set<string>()
  let previous = Date.parse(startedAt)
  let spent: number | null = 0
  for (const t of traces) {
    const first = t.events[0]
    check(!ids.has(t.runId) && first.type === "run.started" &&
      t.events.every((e, i) => e.runId === t.runId && e.sequence === i + 1),
      "Trace trùng, lẫn phiên hoặc thiếu sự kiện.")
    ids.add(t.runId)
    const start = Date.parse(first.occurredAt)
    const end = Date.parse(t.events.at(-1)!.occurredAt)
    check(start >= previous && start <= end && end <= Date.parse(endedAt),
      "Mốc thời gian trace không thuộc phiên B3 hoặc sai thứ tự.")
    previous = end
    const { budget } = z.object({ budget: z.object({ totalTokenBudget: n.positive() }) }).parse(first.payload.snapshot)
    const usage = measure(t, end - start)
    // Legacy trace has no goalId. Match the initial item, never a tool result or model answer.
    const item = t.events.find(e => e.type === "context.item_added" &&
      (e.payload.item as { type?: string } | undefined)?.type === "candidate_finding")
    const { content } = z.object({ content: z.string() }).parse(item?.payload.item)
    const matches = goals.goals.filter(g => content.includes(g.question))
    const review = content.slice(0, 512).includes("Try to prove the report WRONG")
    const entry = { usage, noProviderCall: usage.calls === 0,
      reason: reasonOf(t, limits, budget.totalTokenBudget, spent, review ? "review" : "search", legacy) }
    spent = spent === null || usage.missingUsage ? null : spent + usage.knownTokens
    byState: {
      if (review) {
        const parent = rows.at(-1)
        check(parent?.search.reason === "answered" && matches.length === 0, "Không xác định được goal của lượt phản biện.")
        parent.reviews.push(entry)
        break byState
      }
      if (content.includes(FindingRepairInstruction)) {
        const parent = rows.at(-1)
        check(parent && matches.length === 1 && matches[0].id === parent.goalId,
          "Không ghép được trace với goal của lượt sửa.")
        parent.retries.push(parent.search)
        parent.search = entry
        break byState
      }
      check(matches.length === 1 && matches[0].id === goals.goals[rows.length]?.id,
        "Không ghép được trace với đúng một goal theo thứ tự gốc.")
      rows.push({ goalId: matches[0].id, search: entry, retries: [], reviews: [] })
    }
  }
  check(rows.length === goals.goals.length && rows.length === counts.total, "Số goal không khớp.")
  const answered = rows.filter(r => r.search.reason === "answered").length
  check(answered === counts.ok && rows.length - answered === limits.unansweredGoals,
    "Trạng thái trả lời trong trace không khớp tổng kết B3. Không suy đoán goal bị lỗi.")
  return { rows, answered }
  }
  let built: { rows: Goal[]; answered: number }
  try { built = buildRows(false) } catch (current) {
    try { built = buildRows(true) } catch { throw current }
  }
  const { rows, answered } = built
  const searches = sumUsages(rows.flatMap(r => [...r.retries.map(x => x.usage), r.search.usage]))
  const reviews = sumUsages(rows.flatMap(r => r.reviews.map(a => a.usage)))
  const total = sumUsages([searches, reviews])
  check(step.tokens == null || (total.missingUsage ? total.knownTokens <= step.tokens : total.knownTokens === step.tokens),
    "Tổng token không khớp với run.json.")
  return {
    schemaVersion: 1, runId: goals.runId, sessionId: session.sessionId,
    traceDigest: sha256(input.trace), wallMs: Date.parse(step.endedAt) - Date.parse(step.startedAt),
    answered, unanswered: rows.length - answered, truncated: limits.truncated, recordedTokens: step.tokens ?? null,
    searches, reviews, total, goals: rows.map(r => ({
      ...r, combined: sumUsages([...r.retries.map(x => x.usage), r.search.usage, ...r.reviews.map(x => x.usage)]),
    })),
  }
}

export function account(input: Inputs) {
  try { return compute(input) } catch (e) {
    if (e instanceof ReportError) throw e
    throw new ReportError("Tệp B3 không hợp lệ hoặc thiếu dữ liệu kế toán.")
  }
}
export type Report = ReturnType<typeof account>
