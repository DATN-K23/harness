import {
  DefaultMaxProbeRuns,
  RunConfigSnapshotSchema,
  type BudgetLimits,
  type ContextPolicy,
  type ResolvedFlags,
  type RetryConfig,
  type ToolLimits,
  type RunConfigSnapshot,
} from "@harness/protocol"
import { digestOf } from "../util/digest"

/** Claim-extraction calls per run when a reply is unusable: one retry. */
export const DefaultClaimExtractionAttempts = 2

export interface RunConfigInput {
  flags: ResolvedFlags
  policy: ContextPolicy
  retry: RetryConfig
  limits: BudgetLimits
  maxProbeRuns?: number
  enablePocExecution?: boolean
  localExecution?: RunConfigSnapshot["localExecution"]
  reviewedFixture?: RunConfigSnapshot["reviewedFixture"]
  enableBidirectionalVerification?: boolean
  enableStructuredOutput?: boolean
  enableClaimExtraction?: boolean
  continueAfterPocFailure?: boolean
  claimExtractionAttempts?: number
  bareNameTargets?: "off" | "fallback" | "first"
  trustCheck?: "off" | "on"
  impactCheck?: "off" | "on"
  trustUnclearBlocksValid?: "off" | "on"
  intentCheck?: "off" | "on"
  missingFunctionClaims?: "off" | "on"
  noProgressForcesAnswer?: "off" | "on"
  intentSourceNamesTarget?: "off" | "on"
  directionRepairHint?: "off" | "on"
  intentDocsOnly?: "off" | "on"
  verificationStepBudget?: number
  evidenceSaturationReads?: number
  reasoningEffort?: import("@harness/protocol").ReasoningEffort
  toolLimits?: ToolLimits
  systemPromptDigest: string
  verdictSchemaDigest: string
  verificationPromptDigest?: string
  structuredOutputPromptDigest?: string
  claimExtractionPromptDigest?: string
  runtime?: import("@harness/protocol").RunConfigSnapshot["runtime"]
}

export interface BuiltRunConfig {
  snapshot: RunConfigSnapshot
  /** SHA-256 over the canonical JSON of `snapshot`; the value `run.started` records as `snapshotDigest`. */
  digest: string
}

/**
 * Resolves the configuration a run starts with into the protocol snapshot and its digest. The snapshot is parsed, so a
 * malformed digest, a missing field or context flags that disagree with `policy.flags` throw before a run starts.
 */
export const buildRunConfigSnapshot = (input: RunConfigInput): BuiltRunConfig => {
  const { sandboxMode: _legacyMode, foundryImage: _legacyImage, ...runtime } = input.runtime ?? {}
  const snapshot = RunConfigSnapshotSchema.parse({
    flags: input.flags,
    contextPolicy: input.policy,
    retry: input.retry,
    budget: input.limits,
    ...(input.toolLimits !== undefined ? { toolLimits: input.toolLimits } : {}),
    maxProbeRuns: input.maxProbeRuns ?? DefaultMaxProbeRuns,
    enablePocExecution: input.enablePocExecution ?? false,
    localExecution: input.localExecution ?? { version: 1, backend: input.enablePocExecution ? "scripted" : "disabled" },
    ...(input.reviewedFixture ? { reviewedFixture: input.reviewedFixture } : {}),
    enableBidirectionalVerification: input.enableBidirectionalVerification ?? true,
    enableStructuredOutput: input.enableStructuredOutput ?? false,
    enableClaimExtraction: input.enableClaimExtraction ?? false,
    continueAfterPocFailure: input.continueAfterPocFailure ?? false,
    claimExtractionAttempts: input.claimExtractionAttempts ?? DefaultClaimExtractionAttempts,
    bareNameTargets: input.bareNameTargets ?? "off",
    trustCheck: input.trustCheck ?? "off",
    impactCheck: input.impactCheck ?? "off",
    trustUnclearBlocksValid: input.trustUnclearBlocksValid ?? "off",
    intentCheck: input.intentCheck ?? "off",
    missingFunctionClaims: input.missingFunctionClaims ?? "off",
    noProgressForcesAnswer: input.noProgressForcesAnswer ?? "off",
    intentSourceNamesTarget: input.intentSourceNamesTarget ?? "off",
    directionRepairHint: input.directionRepairHint ?? "off",
    intentDocsOnly: input.intentDocsOnly ?? "off",
    // The TV4 conclusion rules decide every verdict; the field tells these runs from legacy ones (Rule R1).
    enableStaticVerdicts: true,
    ...(input.verificationStepBudget !== undefined ? { verificationStepBudget: input.verificationStepBudget } : {}),
    ...(input.evidenceSaturationReads !== undefined ? { evidenceSaturationReads: input.evidenceSaturationReads } : {}),
    ...(input.reasoningEffort !== undefined ? { reasoningEffort: input.reasoningEffort } : {}),
    ...(input.runtime !== undefined ? { runtime } : {}),
    systemPromptDigest: input.systemPromptDigest,
    verdictSchemaDigest: input.verdictSchemaDigest,
    ...(input.verificationPromptDigest !== undefined ? { verificationPromptDigest: input.verificationPromptDigest } : {}),
    ...(input.structuredOutputPromptDigest !== undefined
      ? { structuredOutputPromptDigest: input.structuredOutputPromptDigest }
      : {}),
    ...(input.claimExtractionPromptDigest !== undefined
      ? { claimExtractionPromptDigest: input.claimExtractionPromptDigest }
      : {}),
  })
  return { snapshot, digest: digestOf(snapshot) }
}
