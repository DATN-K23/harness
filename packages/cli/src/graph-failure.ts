import { z } from "zod"
import { FinishReasons, ModelAttemptErrorClassifications, ProviderErrorCategories } from "@harness/protocol"
import type { ArchitectureRunTelemetry } from "./architecture/telemetry"

// Bound the diagnostic detail in run.json. Totals always cover all current attempts.
const limit = 64
const n = z.number().int().nonnegative()
const usage = z.object({ promptTokens: n, completionTokens: n, totalTokens: n })
const attempt = z.object({
  phase: z.enum(["discovery", "draw", "review", "other"]),
  stepIndex: n, attemptIndex: n, latencyMs: n,
  finishReason: z.enum(FinishReasons),
  errorCategory: z.enum([...ProviderErrorCategories, "format_error"]).nullable(),
  statusCode: n.min(100).max(599).optional(),
  isTimeout: z.boolean().optional(),
  classification: z.enum(ModelAttemptErrorClassifications).optional(),
  usage: usage.nullable(),
})

export const graphFailureSchema = z.object({
  stopReason: z.enum(["provider_error", "repair_exhausted", "context_overflow", "input_invalid",
    "checkpoint_error", "execution_error"]),
  wallMs: n, modelMs: n, calls: n, checkpointHits: n,
  knownUsage: usage, unknownUsageCalls: n,
  attempts: z.array(attempt).max(limit),
}).refine(f => {
  if (f.attempts.length !== Math.min(f.calls, limit) || f.unknownUsageCalls > f.calls) return false
  const matches = (reported: number, retained: number) => f.calls > limit ? reported >= retained : reported === retained
  return matches(f.modelMs, f.attempts.reduce((v, a) => v + a.latencyMs, 0))
    && matches(f.unknownUsageCalls, f.attempts.filter(a => !a.usage).length)
    && (["promptTokens", "completionTokens", "totalTokens"] as const).every(key =>
      matches(f.knownUsage[key], f.attempts.reduce((v, a) => v + (a.usage?.[key] ?? 0), 0)))
})

export type GraphFailure = z.infer<typeof graphFailureSchema>

export function graphFailure(t: ArchitectureRunTelemetry): GraphFailure | undefined {
  const current = t.attempts.filter(a => !a.fromCheckpoint)
  // The gateway substitutes all-zero counters when it receives no usage information.
  // A request with a nonempty prompt and zero total is not evidence of zero billing.
  const result = graphFailureSchema.safeParse({
    stopReason: t.stopReason, wallMs: t.wallClockDurationMs,
    modelMs: t.cumulativeModelLatencyMs, calls: t.totalModelCalls, checkpointHits: t.checkpointHits,
    knownUsage: t.currentUsage, unknownUsageCalls: current.filter(a => a.totalTokens === 0).length,
    attempts: current.slice(-limit).map(a => ({
      phase: a.phase === "discovery" ? "discovery" : a.phase.endsWith("/review") ? "review"
        : /\/\d+$/.test(a.phase) ? "draw" : "other",
      stepIndex: a.stepIndex, attemptIndex: a.attemptIndex, latencyMs: a.latencyMs,
      finishReason: a.finishReason, errorCategory: a.errorCategory,
      statusCode: a.providerError?.statusCode, isTimeout: a.providerError?.isTimeout,
      classification: a.providerError?.classification,
      usage: a.totalTokens === 0 ? null : {
        promptTokens: a.promptTokens, completionTokens: a.completionTokens, totalTokens: a.totalTokens,
      },
    })),
  })
  // An invalid diagnostic must never mask the original failure or prevent saving the run.
  return result.success ? result.data : undefined
}
