import { z } from "zod"
import type { ContextPolicy } from "./context"
import { ReasoningEfforts } from "./model-gateway"
import { BudgetLimitsSchema } from "./stop-conditions"

export const Sha256DigestSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/)

/**
 * Sorted-key JSON used as the byte string behind every digest. Hashing happens in `@harness/core`,
 * so this module stays free of crypto. Values without a stable JSON form throw instead of being coerced.
 */
export const canonicalize = (value: unknown): string => {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value)
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(`cannot canonicalize non-finite number ${value}`)
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalize(item === undefined ? null : item)).join(",")}]`
  if (typeof value === "object") {
    return `{${Object.entries(value)
      .filter(([, inner]) => inner !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, inner]) => `${JSON.stringify(key)}:${canonicalize(inner)}`)
      .join(",")}}`
  }
  throw new TypeError(`cannot canonicalize value of type ${typeof value}`)
}

export const ContextFlagNames = [
  "enableToolTruncation",
  "enableObsMasking",
  "enableSupersedeReads",
  "enableDropEmpty",
  "enableLlmCompaction",
  "enableSessionNote",
] as const

export const LoopFlagNames = [
  "enableSchemaRepair",
  "enableMaxStepsForcing",
  "enableNoProgressDetection",
  "enableInfraRetry",
  "enableParallelToolDispatch",
] as const

export const ResolvedFlagNames = [...ContextFlagNames, ...LoopFlagNames] as const

export type ResolvedFlagName = (typeof ResolvedFlagNames)[number]

export const ResolvedFlagsSchema = z.object(
  Object.fromEntries(ResolvedFlagNames.map((name) => [name, z.boolean()])) as Record<ResolvedFlagName, z.ZodBoolean>,
)

export type ResolvedFlags = z.infer<typeof ResolvedFlagsSchema>

export const RetryConfigSchema = z.object({
  maxRetries: z.number().int().nonnegative(),
  maxTimeoutRetries: z.number().int().nonnegative(),
  baseDelayMs: z.number().int().nonnegative(),
  maxDelayMs: z.number().int().nonnegative(),
  jitterMs: z.number().int().nonnegative(),
  retryableStatuses: z.array(z.number().int()),
})

export type RetryConfig = z.infer<typeof RetryConfigSchema>

export const DefaultRetryConfig: RetryConfig = {
  maxRetries: 5,
  maxTimeoutRetries: 3,
  baseDelayMs: 2000,
  maxDelayMs: 10000,
  jitterMs: 1000,
  retryableStatuses: [429, 500, 503],
}

export const DefaultMaxProbeRuns = 2

export const ContextPolicySchema = z.object({
  policyVersion: z.string(),
  windowLimitTokens: z.number().int().positive(),
  outputReserveTokens: z.number().int().nonnegative(),
  compactionThreshold: z.number(),
  /** Defaults only when reading legacy snapshots; current run inputs still supply the selected value explicitly. */
  safetyMarginFactor: z.number().gt(0).default(1.2),
  recentWindowTokens: z.number().int().nonnegative(),
  toolOutputMaxTokens: z.number().int().nonnegative(),
  toolOutputMaxLines: z.number().int().nonnegative(),
  maxCompactions: z.number().int().nonnegative(),
  tokenEstimate: z.enum(["characters", "calibrated"]).optional(),
  reductionTarget: z.number().gt(0).lte(1).optional(),
  flags: z.object({
    enableToolTruncation: z.boolean(),
    enableObsMasking: z.boolean(),
    enableSupersedeReads: z.boolean(),
    enableDropEmpty: z.boolean(),
    enableLlmCompaction: z.boolean(),
    enableSessionNote: z.boolean(),
  }),
}) satisfies z.ZodType<ContextPolicy>

export const ToolLimitsSchema = z.object({
  readFile: z.object({ maxLines: z.number().int().positive(), maxBytes: z.number().int().positive() }),
  grep: z.object({
    timeoutMs: z.number().int().positive(),
    maxScanBytes: z.number().int().positive(),
    maxLineChars: z.number().int().positive(),
    maxMatches: z.number().int().positive(),
  }),
  glob: z.object({ maxMatches: z.number().int().positive() }),
  listDir: z.object({ maxEntries: z.number().int().positive() }),
})

export type ToolLimits = z.infer<typeof ToolLimitsSchema>
export const LocalExecutionProfileSchema = z.discriminatedUnion("backend", [
  z.object({ version: z.literal(1), backend: z.literal("disabled") }),
  z.object({ version: z.literal(1), backend: z.literal("scripted") }),
  z.object({
    version: z.literal(1), backend: z.literal("host"),
    platform: z.string().regex(/^[a-z0-9_]+$/), architecture: z.string().regex(/^[a-z0-9_]+$/),
    policyDigest: Sha256DigestSchema, toolchainDigest: Sha256DigestSchema,
    snapshotDigest: Sha256DigestSchema, testDigest: Sha256DigestSchema,
    timeoutMs: z.number().int().positive(), maxOutputBytes: z.number().int().positive(),
    /** Where a report PoC is placed and built: a reviewed config line or the versioned detector (R1). */
    harness: z.strictObject({
      source: z.enum(["config", "detected"]), detectorVersion: z.number().int().positive().optional(),
      foundryRoot: z.string(), solc: z.string().regex(/^\d+\.\d+\.\d+$/), file: z.string(), contract: z.string(),
    }).optional(),
  }),
])
export type LocalExecutionProfile = z.infer<typeof LocalExecutionProfileSchema>

const RuntimeIdentitySchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const Uint256StringSchema = z.string().refine(
  (value) => /^(?:0|[1-9][0-9]{0,77})$/.test(value) && BigInt(value) < 2n ** 256n,
  "expected a canonical uint256 decimal string",
)
export const StateMeasurementSchema = z.strictObject({
  probeId: RuntimeIdentitySchema,
  valueType: z.literal("uint256"),
  before: Uint256StringSchema,
  after: Uint256StringSchema,
})
export type StateMeasurement = z.infer<typeof StateMeasurementSchema>

export const RuntimeEvidenceSchema = z.strictObject({
  version: z.literal(1),
  /** `contest_foundry`: a report PoC run against a contest snapshot under the contest harness. */
  source: z.enum(["reviewed_foundry", "contest_foundry"]),
  fixtureId: RuntimeIdentitySchema,
  claimId: RuntimeIdentitySchema,
  snapshotId: RuntimeIdentitySchema,
  profileDigest: Sha256DigestSchema,
  suite: RuntimeIdentitySchema,
  test: RuntimeIdentitySchema,
  outcome: z.enum(["passed", "assertion_failed"]),
  stateMeasurement: StateMeasurementSchema.optional(),
}).refine((evidence) => !evidence.stateMeasurement || evidence.outcome === "passed", {
  path: ["stateMeasurement"], message: "a measurement requires a passing reviewed test",
})
export type RuntimeEvidence = z.infer<typeof RuntimeEvidenceSchema>

export const VerificationTelemetrySchema = z.object({
  outcome: z.enum(["unavailable", "denied", "cancelled", "output_limit", "passed", "assertion_failed", "infrastructure_failed", "setup_failed", "timed_out"]),
  permissionDecision: z.enum(["allowed", "denied", "unavailable", "not_evaluated"]),
  outputBytes: z.number().int().nonnegative(),
  preparationMs: z.number().nonnegative(), processMs: z.number().nonnegative(),
  cleanupMs: z.number().nonnegative(), totalMs: z.number().nonnegative(),
  maxRssBytes: z.number().int().nonnegative().optional(),
  policyRuleId: z.string().regex(/^[a-z_]+$/).optional(),
  policyLine: z.number().int().positive().optional(),
  evidenceReason: z.enum([
    "malformed_output", "wrong_suite", "missing_test", "status_mismatch", "failure_reason_mismatch", "binding_mismatch",
    "invalid_state_measurement",
  ]).optional(),
})
export type VerificationTelemetry = z.infer<typeof VerificationTelemetrySchema>

export const RunConfigSnapshotSchema = z
  .object({
    flags: ResolvedFlagsSchema,
    contextPolicy: ContextPolicySchema,
    retry: RetryConfigSchema,
    budget: BudgetLimitsSchema,
    toolLimits: ToolLimitsSchema.optional(),
    maxProbeRuns: z.number().int().nonnegative(),
    enablePocExecution: z.boolean().default(false),
    localExecution: LocalExecutionProfileSchema.optional(),
    reviewedFixture: z.strictObject({
      fixtureId: RuntimeIdentitySchema, claimId: RuntimeIdentitySchema, snapshotId: RuntimeIdentitySchema,
      inputDigest: Sha256DigestSchema,
      probeId: RuntimeIdentitySchema.optional(),
    }).optional(),
    /** Forward/backward verification of a deconstructed claim; legacy snapshots predate the flag and ran it always. */
    enableBidirectionalVerification: z.boolean().default(true),
    /** Verdicts and direction results submitted through schema-typed tools instead of JSON text. */
    enableStructuredOutput: z.boolean().default(false),
    /** One provider call that locates claim fields a report's format did not yield, before the run is unresolved. */
    enableClaimExtraction: z.boolean().default(false),
    /** A PoC that ran and did not pass becomes evidence for the model instead of ending the run; legacy runs stopped. */
    continueAfterPocFailure: z.boolean().default(false),
    /** Claim-extraction calls a run may make when a reply is unusable; legacy runs made one. */
    claimExtractionAttempts: z.number().int().positive().max(5).default(1),
    /** When a function named only by its bare name may become the claim target; legacy runs never did this. */
    bareNameTargets: z.enum(["off", "fallback", "first"]).default("off"),
    /** A valid verdict whose both directions need a trusted role misused becomes invalid; legacy runs had no such rule. */
    trustCheck: z.enum(["off", "on"]).default("off"),
    /** A valid verdict whose backward direction finds the impact Low or none becomes invalid; legacy runs had no such rule. */
    impactCheck: z.enum(["off", "on"]).default("off"),
    /** Under trustCheck, a direction that cannot settle trusted misuse (`unclear`) keeps the verdict from being valid. */
    trustUnclearBlocksValid: z.enum(["off", "on"]).default("off"),
    /** Both directions find the described behavior intended, citing documentation in the snapshot: invalid. */
    intentCheck: z.enum(["off", "on"]).default("off"),
    /** A claim about a function the target contract lacks (inherited, not overridden) may target that contract. */
    missingFunctionClaims: z.enum(["off", "on"]).default("off"),
    noProgressForcesAnswer: z.enum(["off", "on"]).default("off"),
    /** A direction's intended-behavior answer counts only when its cited lines name a claim target. */
    intentSourceNamesTarget: z.enum(["off", "on"]).default("off"),
    /** A direction reply that fails to parse gets a repair message naming the JSON shape instead of the plain one. */
    directionRepairHint: z.enum(["off", "on"]).default("off"),
    /** A direction's intended-behavior answer counts only when every cited span is a documentation file. */
    intentDocsOnly: z.enum(["off", "on"]).default("off"),
    /**
     * valid/invalid concluded under the TV4 conclusion rules. Every run records `true` since the BCE stage was removed;
     * `false` appears only on legacy snapshots, whose runs withheld every conclusion while BCE was incomplete.
     */
    enableStaticVerdicts: z.boolean().default(false),
    /** Steps one verification direction may take, its answer included; present when bidirectional verification is on. */
    verificationStepBudget: z.number().int().positive().optional(),
    /** Tool results without new evidence after which a direction answers; present when bidirectional verification is on. */
    evidenceSaturationReads: z.number().int().positive().optional(),
    /** The `reasoning_effort` sent on every provider attempt; absent when none is configured (the provider default). */
    reasoningEffort: z.enum(ReasoningEfforts).optional(),
    runtime: z.object({
      providerName: z.string().min(1), modelName: z.string().min(1), baseURL: z.string().optional(),
      timeoutMs: z.number().int().positive(), inputCostPerMTok: z.number().nonnegative().optional(),
      outputCostPerMTok: z.number().nonnegative().optional(), profileVersion: z.string().min(1),
      ingestionVersion: z.string().min(1), sandboxMode: z.enum(["disabled", "enabled"]).optional(),
      maxContextTokens: z.number().int().positive(), maxOutputTokens: z.number().int().positive(),
      /** The compiler the removed BCE stage used; legacy snapshots only. */
      solidityCompilerVersion: z.string().min(1).optional(), foundryImage: z.string().min(1).optional(),
    }).optional(),
    systemPromptDigest: Sha256DigestSchema,
    verdictSchemaDigest: Sha256DigestSchema,
    /** Digest of the forward and backward verification prompts; present when bidirectional verification is on. */
    verificationPromptDigest: Sha256DigestSchema.optional(),
    /** Digest of the structured-output instruction; present when structured output is on. */
    structuredOutputPromptDigest: Sha256DigestSchema.optional(),
    /** Digest of the claim-extraction prompt; present when claim extraction is on. */
    claimExtractionPromptDigest: Sha256DigestSchema.optional(),
  })
  .superRefine((snapshot, ctx) => {
    if (snapshot.localExecution !== undefined &&
        (snapshot.enablePocExecution !== (snapshot.localExecution.backend !== "disabled") ||
          snapshot.runtime?.sandboxMode !== undefined || snapshot.runtime?.foundryImage !== undefined))
      ctx.addIssue({ code: "custom", path: ["localExecution"], message: "execution profile disagrees with run configuration" })
    if (snapshot.reviewedFixture && snapshot.enablePocExecution &&
        (snapshot.localExecution?.backend !== "host" || snapshot.localExecution.testDigest !== snapshot.reviewedFixture.inputDigest))
      ctx.addIssue({ code: "custom", path: ["reviewedFixture"], message: "reviewed fixture input must match its host execution profile" })
    ContextFlagNames.filter((name) => snapshot.flags[name] !== snapshot.contextPolicy.flags[name]).forEach((name) =>
      ctx.addIssue({
        code: "custom",
        path: ["flags", name],
        message: `${name} disagrees with contextPolicy.flags.${name}`,
      }),
    )
  })

/** The resolved configuration recorded in `run.started`; its digest is SHA-256 over `canonicalize(snapshot)`. */
export type RunConfigSnapshot = z.infer<typeof RunConfigSnapshotSchema>
