import type { RunState, TrajectoryEvent } from "./events"
import type { TerminalReason } from "./stop-conditions"
import { z } from "zod"
import { Sha256DigestSchema } from "./run-config"

// Every type in this file that the agent can see (findings, tool results, stage results, snapshot reads)
// is free of labels, ground truth, adjudication reports and scores; scorer data never crosses these ports.

export interface CandidateFinding {
  findingId: string
  reportMarkdown: string
}

export interface ToolDefinition {
  name: string
  description: string
  /** JSON Schema of the tool arguments. */
  parameters: Record<string, unknown>
}

export interface ToolCall {
  runId: string
  callId: string
  toolName: string
  arguments: Record<string, unknown>
}

export interface ToolExecutionResult {
  content: string
  isError: boolean
  filePath?: string
  lineRange?: [number, number]
  isTruncated?: boolean
}

export interface ToolRegistryPort {
  definitions(): readonly ToolDefinition[]
  /** Tool failures resolve as `isError: true` results; the registry does not throw for them. */
  execute(call: ToolCall, signal?: AbortSignal): Promise<ToolExecutionResult>
}

export interface SecurityFilterResult {
  content: string
  redactionCount: number
}

export interface SecurityFilterPort {
  filterSecrets(content: string, signal?: AbortSignal): Promise<SecurityFilterResult>
}

export interface StageInput {
  runId: string
  snapshotId: string
}

export interface DeconstructedClaim {
  targetContracts: string[]
  targetFunctions: string[]
  rootCause: string
  attackScenario: string
  callerAssumptions: string[]
  claimedImpact: string
  claimedState: string
}

/**
 * A claim can be judged once it names a target, a root cause, and how the attack works or what it causes. The claimed
 * state is optional: no report platform states it, and only the state probe reads it.
 */
export const isValidDeconstructedClaim = (claim: DeconstructedClaim): boolean =>
  (claim.targetContracts.length > 0 || claim.targetFunctions.length > 0) &&
  claim.rootCause.trim() !== "" &&
  (claim.attackScenario.trim() !== "" || claim.claimedImpact.trim() !== "")

/** The claim fields a report must yield; `attackOrImpact` is satisfied by either an attack scenario or an impact. */
export const ClaimFields = ["target", "rootCause", "attackOrImpact"] as const
export type ClaimField = (typeof ClaimFields)[number]

/**
 * Claim fields a model located in the report. Every text field must be a verbatim excerpt of the report and the target
 * must exist in the snapshot; the ingestion port checks both and drops what fails, so the report is never rewritten.
 */
export interface ExtractedClaimFields {
  /** `Contract.function` or `path/File.sol:function`. */
  target?: string
  rootCause?: string
  attackScenario?: string
  impact?: string
  state?: string
}

export const ReportPocArtifactSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("absent") }),
  z.strictObject({ kind: z.literal("ambiguous") }),
  z.strictObject({
    kind: z.literal("selected"),
    findingId: z.string().min(1),
    snapshotId: z.string().min(1),
    targetContract: z.string().min(1),
    targetFunction: z.string().min(1),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    digest: Sha256DigestSchema,
  }),
])
export type ReportPocArtifact = z.infer<typeof ReportPocArtifactSchema>

export type IngestionResult =
  | { kind: "missing_poc" }
  | { kind: "narrative_only"; pocCode?: string; pocArtifact?: ReportPocArtifact; claim: DeconstructedClaim; targetSource?: TargetSource }
  | {
      kind: "incomplete"
      reason: "unsupported_report" | "target_not_found"
      claim?: DeconstructedClaim
      pocCode?: string
      /** Present when the report did not yield a judgeable claim: the fields still missing. */
      missingFields?: ClaimField[]
    }
  | { kind: "invalid_report" }
  | { kind: "ok"; pocCode: string; claim?: DeconstructedClaim }

/** Where a claim's target came from: a `Target:` field, a code reference, a bare function name, or the model. */
export type TargetSource = "explicit" | "reference" | "bare_name" | "model" | "missing_function"

export interface IngestionPort {
  ingest(
    /** `bareNames` lets a function named only by its bare name become the target when nothing else resolves. */
    input: StageInput & { finding: CandidateFinding; extracted?: ExtractedClaimFields; bareNames?: boolean; missingFunctions?: boolean },
    signal?: AbortSignal,
  ): Promise<IngestionResult>
}

export interface AntiCheatFinding {
  ruleId: string
  message: string
  line?: number
}

export interface AntiCheatReport {
  rulesChecked: string[]
  findings: AntiCheatFinding[]
}

export type SanitizerResult =
  | { kind: "cheat_detected"; findings: AntiCheatFinding[] }
  | { kind: "unavailable" | "unsupported"; findings: AntiCheatFinding[] }
  | { kind: "ok"; stitchedTestFile: string; hasSubmitterAssertions: boolean; antiCheatReport: AntiCheatReport }

export interface SanitizerPort {
  sanitize(input: StageInput & { pocCode: string }, signal?: AbortSignal): Promise<SanitizerResult>
  injectStateProbes(
    stitchedTestFile: string,
    stateVariables: string[],
    signal?: AbortSignal,
  ): Promise<{ probedTestFile: string }>
}

export type SnapshotReadResult =
  | { kind: "ok"; lines: string[] }
  | { kind: "not_found" }
  | { kind: "out_of_range"; lineCount: number }

/** Read-only by construction: no member writes, deletes, renames or executes. */
export interface SourceSnapshotPort {
  readLines(
    input: { snapshotId: string; path: string; startLine: number; endLine: number },
    signal?: AbortSignal,
  ): Promise<SnapshotReadResult>
  listFiles(input: { snapshotId: string; directory?: string }, signal?: AbortSignal): Promise<string[]>
}

export interface RunClaim {
  runId: string
  claimToken: string
  claimVersion: number
}

export interface RunAdmission {
  runId: string
  findingId: string
  reportMarkdown: string
  snapshotId: string
  config: Record<string, unknown>
  idempotencyKey: string
  requestDigest: string
}

export interface TerminalCommitInput {
  claim: RunClaim
  expectedState: RunState
  expectedStateVersion: number
  event: NewTrajectoryEvent
  nextState: RunState
  terminalReason?: TerminalReason
  resultContent?: string
  errorMessage?: string
  errorCategory?: string
  promptTokens?: number
  completionTokens?: number
  costUsd?: string | number | null
  latencyMs?: number
}

export type AdmissionResult =
  | { kind: "accepted" | "replayed"; runId: string }
  | { kind: "conflict" }

// Adapted from OpenCode packages/core/src/session/runner/llm.ts @ 3f393d78bf (MIT License). See NOTICE.
export interface RunRecord {
  runId: string
  state: RunState
  stateVersion: number
  terminalReason?: TerminalReason
  prompt?: string
  snapshotId?: string
  findingId?: string
  configSnapshot?: Record<string, unknown>
  modelProfile?: string
  resultContent?: string
  errorMessage?: string
  errorCategory?: string
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
  costUsd?: string | number | null
  latencyMs?: number
}

export type ClaimResult =
  | { kind: "claimed"; claim: RunClaim; state: RunState; stateVersion: number }
  | { kind: "unavailable"; reason: "already_claimed" | "terminal" | "not_found" }

/** The store assigns `runId` (from the claim) and `sequence`. */
export type NewTrajectoryEvent = Omit<TrajectoryEvent, "runId" | "sequence">

export type StaleReason = "claim_lost" | "state_changed"

export type AppendResult = { kind: "appended"; event: TrajectoryEvent } | { kind: "stale"; reason: StaleReason }

export type TransitionResult = { kind: "transitioned"; stateVersion: number } | { kind: "stale"; reason: StaleReason }

/** Every mutation carries the claim and expected state version; a stale write returns `stale` and changes nothing. */
export interface RunStorePort {
  admit(input: RunAdmission, signal?: AbortSignal): Promise<AdmissionResult>
  commitTerminal?(input: TerminalCommitInput, signal?: AbortSignal): Promise<TransitionResult>
  findActiveRunsBySnapshot?(snapshotId: string): Promise<string[]>
  claim(input: { runId: string; workerId: string }, signal?: AbortSignal): Promise<ClaimResult>
  appendEvent(
    input: { claim: RunClaim; expectedStateVersion: number; event: NewTrajectoryEvent },
    signal?: AbortSignal,
  ): Promise<AppendResult>
  transition(
    input: {
      claim: RunClaim
      expectedState: RunState
      expectedStateVersion: number
      nextState: RunState
      terminalReason?: TerminalReason
      prompt?: string
      modelProfile?: string
      resultContent?: string
      errorMessage?: string
      errorCategory?: string
      promptTokens?: number
      completionTokens?: number
      totalTokens?: number
      costUsd?: string | number | null
      pricing?: "priced" | "unpriced"
      latencyMs?: number
    },
    signal?: AbortSignal,
  ): Promise<TransitionResult>
  loadRun(runId: string, signal?: AbortSignal): Promise<RunRecord | undefined>
  loadEvents(input: { runId: string; afterSequence?: number }, signal?: AbortSignal): Promise<TrajectoryEvent[]>
}

export interface ClockPort {
  /** Milliseconds since the Unix epoch. */
  nowMs(): number
}

export interface RandomPort {
  /** A value in [0, 1). */
  next(): number
}

export interface SleepPort {
  sleep(ms: number, signal?: AbortSignal): Promise<void>
}

export interface CancellationPort {
  request(runId: string, signal?: AbortSignal): Promise<{ kind: "requested" | "already_requested" | "terminal" | "not_found" }>
  isRequested(runId: string, signal?: AbortSignal): Promise<boolean>
}
