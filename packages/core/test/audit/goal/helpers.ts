import type { ModelAttemptRequest, ModelAttemptResponse, ModelGatewayPort } from "@harness/protocol"

const Questions = [
  "can the amount computed in step one diverge from what is later transferred out",
  "does every caller path update the stored totals before external tokens leave",
  "which ordering of two users interacting here changes who receives rewards",
]

const usage = (p: number, c: number) => ({ promptTokens: p, completionTokens: c, totalTokens: p + c, costUsd: 0, pricing: "priced" as const })

/**
 * Gateway giả trả lời theo nội dung request (không theo thứ tự), để test được cả khi chạy song song:
 * - lượt tách bước: 2 bước trong khoảng dòng của hàm đầu.
 * - lượt sinh goal: 1–2 goal lấy 2 mã card đầu của danh sách được phép.
 * `override` cho phép một test thay reply của 1 lượt cụ thể.
 */
export class FakeGoalGateway implements ModelGatewayPort {
  readonly requests: ModelAttemptRequest[] = []
  constructor(
    private readonly options: {
      goalsPerTarget?: number
      tokensPerCall?: number
      override?: (request: ModelAttemptRequest, kind: "steps" | "synthesis") => Partial<ModelAttemptResponse> | undefined
    } = {},
  ) {}

  async executeAttempt(request: ModelAttemptRequest): Promise<ModelAttemptResponse> {
    this.requests.push(structuredClone(request))
    const system = request.items[0]!.content
    const input = request.items[1]!.content
    const kind = system.includes("break one execution path") ? "steps" : "synthesis"
    const tokens = this.options.tokensPerCall ?? 100
    const base: ModelAttemptResponse = {
      attemptId: `${request.runId}:${request.stepIndex}:${request.attemptIndex}`,
      finishReason: "stop",
      usage: usage(tokens - 20, 20),
      latencyMs: 0,
      content: kind === "steps" ? this.steps(input) : this.goals(input),
    }
    const patch = this.options.override?.(request, kind)
    return { ...base, ...patch }
  }

  private steps(input: string) {
    const m = /lines (\d+)-(\d+)/.exec(input)!
    const start = Number(m[1])
    const end = Number(m[2])
    const mid = Math.max(start, Math.floor((start + end) / 2))
    return JSON.stringify({
      steps: [
        { n: 1, startLine: start, endLine: mid, action: "Reads stored balances and computes an amount", kind: "Arithmetic" },
        { n: 2, startLine: Math.min(mid + 1, end), endLine: end, action: "Updates stored balances and transfers tokens", kind: "StateWrite" },
      ],
    })
  }

  private goals(input: string) {
    const allowed = input
      .split("4. ALLOWED FOCUS CARDS\n")[1]!
      .split("\n\n")[0]!
      .split("\n")
      .map((l) => l.split(" | ")[0]!)
    const target = allowed[0]!
    const n = this.options.goalsPerTarget ?? 1
    const goals = Array.from({ length: n }, (_, i) => ({
      question: `${target}: ${Questions[i % Questions.length]}`,
      targetSteps: [i % 2 === 0 ? 1 : 2],
      focusCardIds: allowed.slice(0, 2),
      graphNames: input.includes("AssetFlow:") ? ["AssetFlow"] : [],
      scope: "cross_step",
      priority: 9 - i,
      rationale: "Value moves here.",
    }))
    return JSON.stringify({ goals })
  }
}
