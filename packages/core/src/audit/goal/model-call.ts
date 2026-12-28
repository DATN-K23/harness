import type { ContextItem, ModelGatewayPort, ModelUsage } from "@harness/protocol"
import { redactSecrets } from "../../util/secrets"
import { parseJsonObject } from "../../util/json-object"

/** Trần token cả khâu B1, dùng chung giữa các lượt gọi (plan mục 3, `maxStageTokens`). */
export class TokenBudget {
  used = 0
  constructor(readonly cap: number) {}
  get exhausted() {
    return this.used >= this.cap
  }
  add(usage: ModelUsage) {
    this.used += usage.totalTokens
  }
}

/** Vết 1 lượt gọi model: request đúng như model thấy (đã che bí mật) và reply thô. Ghi ra trace/goal/ cho R1. */
export interface ModelCallTrace {
  callId: string
  purpose: "steps" | "synthesis"
  targetId: string
  attempt: number
  items: Array<{ type: ContextItem["type"]; content: string }>
  reply?: string
  finishReason: string
  error?: string
  usage: { promptTokens: number; completionTokens: number; totalTokens: number; costUsd: number }
  problems: string[]
}

export interface JsonCallContext {
  gateway: ModelGatewayPort
  runId: string
  /** Số cố định theo mục tiêu + khâu, để thứ tự lượt gọi không phụ thuộc `concurrency`. */
  stepIndex: number
  profileId: string
  maxOutputTokens: number
  temperature: number
  maxRepairAttempts: number
  budget: TokenBudget
  secrets: readonly string[]
  signal?: AbortSignal
  record: (trace: ModelCallTrace) => void
}

export type JsonCallOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "budget" | "provider_error" | "invalid_reply" | "aborted"; detail: string }

/**
 * Một lượt hỏi model trả 1 object JSON, rồi `validate`. Sai thì hỏi lại tối đa `maxRepairAttempts` lần, kèm danh sách
 * lỗi. Không bao giờ ném lỗi vì provider: gateway trả `error` thì coi là 1 lần thử hỏng.
 */
export const callJson = async <T>(
  ctx: JsonCallContext,
  purpose: ModelCallTrace["purpose"],
  targetId: string,
  baseItems: ContextItem[],
  validate: (reply: Record<string, unknown>) => { value?: T; problems: string[] },
): Promise<JsonCallOutcome<T>> => {
  let items = baseItems
  let last = ""
  for (let attempt = 0; attempt <= ctx.maxRepairAttempts; attempt++) {
    if (ctx.signal?.aborted) return { ok: false, reason: "aborted", detail: "huỷ giữa chừng" }
    if (ctx.budget.exhausted) return { ok: false, reason: "budget", detail: `đã dùng ${ctx.budget.used}/${ctx.budget.cap} token` }
    const response = await ctx.gateway.executeAttempt(
      {
        runId: ctx.runId,
        stepIndex: ctx.stepIndex,
        attemptIndex: attempt,
        profileId: ctx.profileId,
        items,
        toolsDisabled: true,
        maxOutputTokens: ctx.maxOutputTokens,
        temperature: ctx.temperature,
      },
      ctx.signal,
    )
    ctx.budget.add(response.usage)
    const trace: ModelCallTrace = {
      callId: `${purpose}:${targetId}:${attempt}`,
      purpose,
      targetId,
      attempt,
      items: items.map((item) => ({ type: item.type, content: redactSecrets(item.content, ctx.secrets) })),
      ...(response.content !== undefined ? { reply: redactSecrets(response.content, ctx.secrets) } : {}),
      finishReason: response.finishReason,
      ...(response.error !== undefined ? { error: redactSecrets(response.error.message, ctx.secrets) } : {}),
      usage: {
        promptTokens: response.usage.promptTokens,
        completionTokens: response.usage.completionTokens,
        totalTokens: response.usage.totalTokens,
        costUsd: response.usage.costUsd,
      },
      problems: [],
    }
    let problems: string[]
    if (response.error !== undefined || response.finishReason === "error") {
      problems = [`provider: ${trace.error ?? "lỗi không rõ"}`]
      ctx.record({ ...trace, problems })
      last = problems[0]!
      if (ctx.signal?.aborted) return { ok: false, reason: "aborted", detail: last }
      continue
    }
    const text = response.content ?? ""
    const reply = parseJsonObject(text)
    if (reply === undefined) {
      problems = [
        response.finishReason === "length"
          ? "the reply was cut off before the JSON object ended; answer more briefly"
          : "the reply was not one JSON object",
      ]
    } else {
      const checked = validate(reply)
      problems = checked.problems
      if (checked.value !== undefined && problems.length === 0) {
        ctx.record(trace)
        return { ok: true, value: checked.value }
      }
    }
    ctx.record({ ...trace, problems })
    last = problems.join("; ")
    items = [
      ...baseItems,
      { id: `${trace.callId}:reply`, turn: attempt + 1, type: "assistant_reasoning", isPinned: true, content: text },
      {
        id: `${trace.callId}:repair`,
        turn: attempt + 1,
        type: "harness_instruction",
        isPinned: true,
        content: ["Your previous reply was rejected:", ...problems.map((p) => `- ${p}`), "Reply again with one corrected JSON object only."].join(
          "\n",
        ),
      },
    ]
  }
  const reason = last.startsWith("provider:") ? "provider_error" : "invalid_reply"
  return { ok: false, reason, detail: last }
}
