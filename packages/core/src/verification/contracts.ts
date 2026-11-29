import type { LocalExecutionProfile, RuntimeEvidence, StageInput, VerificationTelemetry } from "@harness/protocol"

export interface VerificationResult {
  outcome: VerificationTelemetry["outcome"]
  exitCode: number
  trace: string
  durationMs: number
  telemetry?: VerificationTelemetry
  evidence?: RuntimeEvidence
}

export interface StateDelta {
  variable: string
  before: string
  after: string
}

export interface StateProbeResult {
  outcome: VerificationResult["outcome"]
  exitCode: number
  trace: string
  stateDeltas: StateDelta[]
}

export interface ReviewedProbeDefinition {
  readonly id: string
  readonly beforeLog: string
  readonly afterLog: string
}

export interface VerificationPort {
  readonly supportsStateProbe?: boolean
  readonly executionProfile?: Extract<LocalExecutionProfile, { backend: "host" | "scripted" }>
  runSingleShot(input: StageInput & { testFile: string; claimId?: string }, signal?: AbortSignal): Promise<VerificationResult>
  runStateProbe(input: StageInput & { probedTestFile: string }, signal?: AbortSignal): Promise<StateProbeResult>
  /** Fixed test bytes are owned by the reviewed adapter. The caller selects only a manifest ID. */
  runReviewedStateProbe?(input: StageInput & { claimId: string; probeId: string }, signal?: AbortSignal): Promise<VerificationResult>
}
