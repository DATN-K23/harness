import type { ModelAttemptError, ModelUsage, ProviderErrorCategory } from "@harness/protocol"

export interface TelemetryUsageSummary {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  costUsd: number | null
}

export interface AttemptTelemetryRecord {
  phase: string
  stepIndex: number
  attemptIndex: number
  model: string
  promptTokens: number
  completionTokens: number
  totalTokens: number
  costUsd: number | null
  latencyMs: number
  finishReason: string
  errorCategory: ProviderErrorCategory | "format_error" | null
  /** Structured facts only. Never retain the provider message, headers, or body. */
  providerError?: Pick<ModelAttemptError, "statusCode" | "isTimeout" | "classification">
  fromCheckpoint?: boolean
}

export interface BuilderRoundTelemetry {
  round: number
  nodesBefore: number
  nodesAfter: number
  edgesBefore: number
  edgesAfter: number
  isolatedBefore: number
  isolatedAfter: number
  addedComponents: number
  addedRelationships: number
  duplicateUpdates: number
}

export interface ViewTelemetry {
  name: string
  roundsExecuted: number
  rounds: BuilderRoundTelemetry[]
  addedComponents: number
  addedRelationships: number
  duplicateUpdates: number
  referencedCards: number
  stopReason: "converged" | "max_rounds" | "failed"
}

export type ArchitectureStopReason =
  | "completed"
  | "cache_hit"
  | "context_overflow"
  | "provider_error"
  | "repair_exhausted"
  | "checkpoint_error"
  | "input_invalid"
  | "execution_error"

export interface ArchitectureRunTelemetry {
  runId: string
  inputDigest: string
  configDigest: string
  model: string
  reviewerModel?: string
  provider: string
  startedAt: string
  endedAt: string
  wallClockDurationMs: number
  cumulativeModelLatencyMs: number
  totalModelCalls: number
  successfulCalls: number
  failedCalls: number
  retryCount: number
  cacheHits: number
  checkpointHits: number
  currentUsage: TelemetryUsageSummary
  historicalCheckpointUsage: TelemetryUsageSummary
  totalUsage: TelemetryUsageSummary
  status: "completed" | "failed"
  stopReason: ArchitectureStopReason
  views: ViewTelemetry[]
  attempts: AttemptTelemetryRecord[]
}

export function emptyUsageSummary(): TelemetryUsageSummary {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 }
}

export function addModelUsage(target: TelemetryUsageSummary, usage: ModelUsage): TelemetryUsageSummary {
  const promptTokens = target.promptTokens + usage.promptTokens
  const completionTokens = target.completionTokens + usage.completionTokens
  const totalTokens = target.totalTokens + usage.totalTokens
  const costUsd = usage.pricing === "unpriced" || target.costUsd === null ? null : target.costUsd + usage.costUsd
  return { promptTokens, completionTokens, totalTokens, costUsd }
}

export function combineUsageSummaries(a: TelemetryUsageSummary, b: TelemetryUsageSummary, hasAnyCalls: boolean): TelemetryUsageSummary {
  if (!hasAnyCalls) return { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: null }
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    costUsd: a.costUsd === null || b.costUsd === null ? null : a.costUsd + b.costUsd,
  }
}

export class ArchitectureExecutionError extends Error {
  constructor(
    message: string,
    public readonly telemetry: ArchitectureRunTelemetry,
  ) {
    super(message)
    this.name = "ArchitectureExecutionError"
  }
}

export function createCacheHitTelemetry(params: {
  runId?: string
  inputDigest: string
  configDigest: string
  model: string
  reviewerModel?: string
  provider: string
}): ArchitectureRunTelemetry {
  const now = new Date().toISOString()
  return {
    runId: params.runId ?? crypto.randomUUID(),
    inputDigest: params.inputDigest,
    configDigest: params.configDigest,
    model: params.model,
    ...(params.reviewerModel ? { reviewerModel: params.reviewerModel } : {}),
    provider: params.provider,
    startedAt: now,
    endedAt: now,
    wallClockDurationMs: 0,
    cumulativeModelLatencyMs: 0,
    totalModelCalls: 0,
    successfulCalls: 0,
    failedCalls: 0,
    retryCount: 0,
    cacheHits: 1,
    checkpointHits: 0,
    currentUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: null },
    historicalCheckpointUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 },
    totalUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: null },
    status: "completed",
    stopReason: "cache_hit",
    views: [],
    attempts: [],
  }
}

export function createTelemetryTracker(params: {
  runId: string
  inputDigest: string
  configDigest: string
  model: string
  reviewerModel?: string
  provider: string
}) {
  const startWall = performance.now()
  const startedAt = new Date().toISOString()
  const attempts: AttemptTelemetryRecord[] = []
  let currentUsage = emptyUsageSummary()
  let historicalUsage = emptyUsageSummary()
  let totalModelCalls = 0
  let successfulCalls = 0
  let failedCalls = 0
  let retryCount = 0
  let checkpointHits = 0
  let cumulativeModelLatencyMs = 0

  return {
    recordLiveAttempt(attempt: { retry: number, latencyMs: number, finish: string, usage: ModelUsage }) {
      totalModelCalls++
      cumulativeModelLatencyMs += attempt.latencyMs
      if (attempt.retry > 0) retryCount++
      if (attempt.finish === "error") failedCalls++
      else successfulCalls++
      currentUsage = addModelUsage(currentUsage, attempt.usage)
    },
    recordCheckpointHit(records: Array<{ usage: ModelUsage }>) {
      checkpointHits++
      for (const r of records) {
        historicalUsage = addModelUsage(historicalUsage, r.usage)
      }
    },
    pushAttempt(record: {
      phase: string
      step: number
      retry: number
      model: string
      usage: ModelUsage
      latencyMs: number
      finish: string
      errorCategory?: ProviderErrorCategory | "format_error" | null
    }, fromCheckpoint = false) {
      attempts.push({
        phase: record.phase,
        stepIndex: record.step,
        attemptIndex: record.retry,
        model: record.model,
        promptTokens: record.usage.promptTokens,
        completionTokens: record.usage.completionTokens,
        totalTokens: record.usage.totalTokens,
        costUsd: record.usage.pricing === "unpriced" ? null : record.usage.costUsd,
        latencyMs: record.latencyMs,
        finishReason: record.finish,
        errorCategory: record.errorCategory ?? null,
        ...(fromCheckpoint ? { fromCheckpoint: true } : {}),
      })
    },
    snapshot(status: "completed" | "failed", stopReason: ArchitectureStopReason): ArchitectureRunTelemetry {
      const endedAt = new Date().toISOString()
      const wallClockDurationMs = Math.max(0, Math.round(performance.now() - startWall))
      const hasCurrent = totalModelCalls > 0
      const hasHistorical = checkpointHits > 0
      return {
        runId: params.runId,
        inputDigest: params.inputDigest,
        configDigest: params.configDigest,
        model: params.model,
        ...(params.reviewerModel ? { reviewerModel: params.reviewerModel } : {}),
        provider: params.provider,
        startedAt,
        endedAt,
        wallClockDurationMs,
        cumulativeModelLatencyMs,
        totalModelCalls,
        successfulCalls,
        failedCalls,
        retryCount,
        cacheHits: 0,
        checkpointHits,
        currentUsage: hasCurrent ? currentUsage : { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: null },
        historicalCheckpointUsage: hasHistorical ? historicalUsage : { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 },
        totalUsage: combineUsageSummaries(
          hasCurrent ? currentUsage : emptyUsageSummary(),
          hasHistorical ? historicalUsage : emptyUsageSummary(),
          hasCurrent || hasHistorical,
        ),
        status,
        stopReason,
        views: [],
        attempts,
      }
    },
  }
}
