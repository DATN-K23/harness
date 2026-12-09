import { z } from "zod"
import { ContextItemSchema, PrepareTelemetrySchema, TransformationSchema } from "./context"
import { ModelAttemptErrorClassifications, ModelPricingStatuses, ModelUsageSchema, ProviderErrorCategorySchema, ReasoningEfforts, TokenUsageSchema, FinishReasons } from "./model-gateway"
import { RunConfigSnapshotSchema, RuntimeEvidenceSchema, Sha256DigestSchema, VerificationTelemetrySchema } from "./run-config"
import { BudgetTerminalReasonSchema, TerminalReasonSchema } from "./stop-conditions"
import { VerdictReasonCodes, JudgeVerdictSchema } from "./verdict"
import { ReportPocArtifactSchema } from "./ports"

export const RunStates = [
  "accepted",
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
  "budget_exhausted",
] as const

export type RunState = (typeof RunStates)[number]

export const TerminalRunStates = ["completed", "failed", "cancelled", "budget_exhausted"] as const

export type TerminalRunState = (typeof TerminalRunStates)[number]

export const BlueprintEventTypes = [
  "run.accepted",
  "run.queued",
  "run.started",
  "context.allocated",
  "context.transformed",
  "provider.attempted",
  "provider.failed",
  "model.responded",
  "tool.requested",
  "tool.completed",
  "tool.failed",
  "security.blocked",
  "finding.discovered",
  "finding.validated",
  "verdict.validation_failed",
  "run.cancel_requested",
  "run.completed",
  "run.failed",
  "run.cancelled",
  "run.budget_exhausted",
] as const

/** Names the TV1 documents already use that `blueprint/vocabulary.md` does not list yet (gate G6). */
export const Tv1EventTypes = [
  "context.item_added",
  "context.compacted",
  "stage.started",
  "stage.finished",
  "step.started",
] as const

export const EventTypes = [...BlueprintEventTypes, ...Tv1EventTypes] as const

export type EventType = (typeof EventTypes)[number]

export const EventTypeSchema = z.enum(EventTypes)

export const EventSchemaVersion = 1

/** Longest provider error message a `provider.attempted` event keeps. */
export const AttemptErrorMessageMaxChars = 500

export const StageNames = ["ingestion", "claim_extraction", "sanitizer", "verification", "sandbox", "agent_loop", "verdict_synthesis"] as const

export const CancellationBoundaries = [
  "before_ingestion",
  "before_verification",
  "before_sandbox",
  "before_provider_call",
  "before_tool_dispatch",
  "before_claim",
] as const

export const RetryDecisions = ["none", "retry", "permanent", "exhausted", "context_overflow", "disabled"] as const

/**
 * Why a provider attempt was made. A step's reasoning attempts and the compaction attempts made before it share the
 * step index and each count from 1, so an attempt is identified by `(stepIndex, purpose, attemptIndex)`.
 */
export const AttemptPurposes = ["reasoning", "compaction", "claim_extraction"] as const

export type AttemptPurpose = (typeof AttemptPurposes)[number]

export const ToolFailureKinds = [
  "missing_file",
  "unknown_tool",
  "invalid_arguments",
  "denied",
  "thrown",
  "tool_error",
  "malformed",
  "tools_disabled",
] as const

export type ToolFailureKind = (typeof ToolFailureKinds)[number]

export const ToolFailureKindSchema = z.enum(ToolFailureKinds)

/**
 * A denied input as the model supplied it, relative to the snapshot. `..` segments are allowed because the
 * attempted traversal is exactly what gets recorded. Absolute host paths are rejected: `@harness/core` must replace
 * an absolute-looking denied input with the literal string `<absolute path redacted>` before appending the event.
 */
export const AbsolutePathRedactedPlaceholder = "<absolute path redacted>"

const absoluteHostPath = /^(?:[\\/]|[A-Za-z]:|file:\/\/)/i

const NormalizedRelativeInputSchema = z
  .string()
  .refine((input) => !absoluteHostPath.test(input), { message: "input must be relative, not an absolute host path" })

const OpenPayloadSchema = z.record(z.string(), z.unknown())

const ToolIdentitySchema = z.object({
  callIndex: z.number().int().nonnegative(),
  callId: z.string(),
  toolName: z.string(),
})

/** Payload contract per event type. Adding an event type without an entry here is a compile error. */
export const EventPayloadSchemas = {
  "run.accepted": OpenPayloadSchema,
  "run.queued": OpenPayloadSchema,
  "run.started": z.object({
    snapshot: RunConfigSnapshotSchema,
    snapshotDigest: Sha256DigestSchema,
    profileId: z.string().optional(),
    requestOptions: z.object({ maxOutputTokens: z.number().int().positive().optional(), temperature: z.number().finite().optional(), seed: z.number().int().optional() }).optional(),
    providerProfile: z
      .object({
        outputTokensField: z.enum(["max_tokens", "max_completion_tokens"]),
        reasoningEffort: z.enum(ReasoningEfforts).optional(),
        maxContextTokens: z.number().int().positive().optional(),
        maxOutputTokens: z.number().int().positive().optional(),
        inputCostPerMTok: z.number().nonnegative().optional(),
        outputCostPerMTok: z.number().nonnegative().optional(),
      })
      .optional(),
  }),
  "context.allocated": z.object({ stepIndex: z.number().int().positive(), telemetry: PrepareTelemetrySchema }),
  "context.transformed": TransformationSchema,
  "provider.attempted": z.object({
    stepIndex: z.number().int().positive(),
    /** Events written before the field existed were all reasoning attempts. */
    purpose: z.enum(AttemptPurposes).default("reasoning"),
    attemptIndex: z.number().int().nonnegative(),
    profileId: z.string(),
    usage: TokenUsageSchema.extend({ pricing: z.enum(ModelPricingStatuses).optional() }).nullable(),
    costUsd: z.number().nonnegative().nullable(),
    latencyMs: z.number().int().nonnegative(),
    errorCategory: ProviderErrorCategorySchema.optional(),
    /** Why the provider refused, when the gateway could tell (a safety filter, a garbled tool call, ...). */
    errorClassification: z.enum(ModelAttemptErrorClassifications).optional(),
    /** The gateway's normalized error message, secrets already scrubbed; bounded. */
    errorMessage: z.string().max(AttemptErrorMessageMaxChars).optional(),
    retryDecision: z.enum(RetryDecisions),
    backoffMs: z.number().int().nonnegative(),
  }),
  "provider.failed": OpenPayloadSchema,
  "model.responded": z.object({
    stepIndex: z.number().int().positive(),
    attemptIndex: z.number().int().nonnegative(),
    finishReason: z.enum(FinishReasons),
    toolCallCount: z.number().int().nonnegative(),
  }),
  "tool.requested": ToolIdentitySchema.extend({
    arguments: z.record(z.string(), z.unknown()),
    rawArguments: z.string().optional(),
    argumentsError: z.string().optional(),
  }),
  "tool.completed": ToolIdentitySchema.extend({
    durationMs: z.number().int().nonnegative(),
    isTruncated: z.boolean(),
    itemId: z.string(),
  }),
  "tool.failed": ToolIdentitySchema.extend({
    durationMs: z.number().int().nonnegative(),
    message: z.string(),
    itemId: z.string().optional(),
    failureKind: ToolFailureKindSchema.optional(),
  }),
  "security.blocked": z.object({
    ruleId: z.string(),
    input: NormalizedRelativeInputSchema,
    toolName: z.string().optional(),
    callId: z.string().optional(),
  }),
  "finding.discovered": OpenPayloadSchema,
  "finding.validated": OpenPayloadSchema,
  "verdict.validation_failed": z.object({
    attempt: z.number().int().positive(),
    issues: z.array(
      z.strictObject({
        reason: z.enum(VerdictReasonCodes),
        path: z.array(z.union([z.string(), z.number()])),
      }),
    ),
  }),
  "run.cancel_requested": OpenPayloadSchema,
  "run.completed": z
    .object({
      verdict: JudgeVerdictSchema.optional(),
      verdictBasis: z.literal("static").optional(),
      output: z.string().optional(),
      outputTruncated: z.boolean().optional(),
      observedLimits: z.array(BudgetTerminalReasonSchema).optional(),
    })
    .superRefine((payload, ctx) => {
      if (payload.verdict === undefined && payload.outputTruncated !== true) {
        ctx.addIssue({ code: "custom", path: ["verdict"], message: "run.completed requires a verdict or a truncated output" })
      }
    }),
  "run.failed": z.object({
    reason: TerminalReasonSchema,
    message: z.string(),
    outputTruncated: z.boolean().optional(),
    observedLimits: z.array(BudgetTerminalReasonSchema).optional(),
  }),
  "run.cancelled": z.object({ reason: TerminalReasonSchema, boundary: z.enum(CancellationBoundaries) }),
  "run.budget_exhausted": z.object({
    reason: BudgetTerminalReasonSchema,
    observedLimits: z.array(BudgetTerminalReasonSchema),
  }),
  "context.item_added": z.object({ item: ContextItemSchema }),
  "context.compacted": z.object({
    replacedItemIds: z.array(z.string()),
    summaryItem: ContextItemSchema,
    usage: ModelUsageSchema,
  }),
  "stage.started": z.object({ stage: z.enum(StageNames) }),
  "stage.finished": z.object({
    stage: z.enum(StageNames),
    outcome: z.enum(["ok", "rejected", "failed"]),
    reasonCode: z.string().optional(),
    durationMs: z.number().int().nonnegative(),
    verification: VerificationTelemetrySchema.optional(),
    pocArtifact: ReportPocArtifactSchema.optional(),
    runtimeEvidence: RuntimeEvidenceSchema.optional(),
    targetSource: z.enum(["explicit", "reference", "bare_name", "model", "missing_function"]).optional(),
    /** The model's claim-extraction replies, secret-filtered and cut short, so a failed extraction can be read later. */
    extractionReplies: z.array(z.strictObject({
      attempt: z.number().int().positive(), finishReason: z.string().max(32), text: z.string().max(4_000),
    })).max(8).optional(),
  }).superRefine((payload, ctx) => {
    if (payload.runtimeEvidence && (payload.stage !== "verification" ||
        payload.verification?.outcome !== payload.runtimeEvidence.outcome ||
        payload.verification?.permissionDecision !== "allowed" || !payload.verification.processMs ||
        payload.outcome !== (payload.runtimeEvidence.outcome === "passed" ? "ok" : "rejected"))) {
      ctx.addIssue({ code: "custom", path: ["runtimeEvidence"], message: "Runtime evidence must match the verification stage result" })
    }
  }),
  "step.started": z.object({ stepIndex: z.number().int().positive(), toolsDisabled: z.boolean() }),
} satisfies Record<EventType, z.ZodType>

export type EventPayload<Type extends EventType> = z.infer<(typeof EventPayloadSchemas)[Type]>

const payloadSchemas: Record<EventType, z.ZodType> = EventPayloadSchemas

/** Keys compared after lower-casing and dropping everything that is not a letter (`API-KEY` -> `apikey`). */
const forbiddenPayloadKeys: ReadonlySet<string> = new Set([
  "label",
  "labels",
  "groundtruth",
  "groundtruthlabel",
  "adjudication",
  "adjudicationreport",
  "score",
  "scoringmetadata",
  "scorermetadata",
  "hostpath",
  "apikey",
  "password",
  "secret",
  "credentials",
  "token",
  "accesstoken",
  "refreshtoken",
  "authorization",
  "bearer",
  "privatekey",
])

const isForbiddenKey = (key: string) => forbiddenPayloadKeys.has(key.toLowerCase().replaceAll(/[^a-z]/g, ""))

export const forbiddenKeyPaths = (value: unknown, path: Array<string | number> = []): Array<Array<string | number>> => {
  if (Array.isArray(value)) return value.flatMap((item, index) => forbiddenKeyPaths(item, [...path, index]))
  if (value === null || typeof value !== "object") return []
  return Object.entries(value).flatMap(([key, inner]) =>
    isForbiddenKey(key)
      ? [[...path, key]]
      : forbiddenKeyPaths(inner, [...path, key]),
  )
}

export const forbiddenToolRequestPaths = (
  payload: { arguments?: unknown; rawArguments?: unknown; argumentsError?: unknown },
  path: Array<string | number> = [],
) => {
  const paths = forbiddenKeyPaths(payload, path)
  for (const field of ["rawArguments", "argumentsError"] as const) {
    const text = payload[field]
    if (typeof text !== "string") continue
    // The gateway can retain truncated JSON. Match whole string tokens so quoted values stay data.
    for (const [, quoted, colon] of text.matchAll(/("(?:[^"\\]|\\[\s\S])*")\s*(:)?/g)) {
      if (!colon) continue
      try {
        if (!isForbiddenKey(JSON.parse(quoted!))) continue
      } catch {
        // An undecodable key cannot be checked.
      }
      paths.push([...path, field])
      break
    }
  }
  return paths
}

/** Store adapters also accept events directly, without an EventSink. */
export const assertToolRequestIsolation = (event: { type: EventType; payload: Record<string, unknown> }) => {
  if (event.type === "tool.requested" && forbiddenToolRequestPaths(event.payload).length > 0)
    throw new Error("tool.requested contains prohibited metadata")
}

export const TrajectoryEventSchema = z
  .object({
    eventId: z.string().min(1),
    runId: z.string().min(1),
    sequence: z.number().int().min(1),
    type: EventTypeSchema,
    schemaVersion: z.number().int().min(1),
    payload: OpenPayloadSchema,
    payloadDigest: Sha256DigestSchema,
    occurredAt: z.iso.datetime(),
  })
  .superRefine((event, ctx) => {
    const parsed = payloadSchemas[event.type].safeParse(event.payload)
    if (!parsed.success)
      parsed.error.issues.forEach((issue) =>
        ctx.addIssue({
          code: "custom",
          path: ["payload", ...issue.path.map((segment) => (typeof segment === "symbol" ? String(segment) : segment))],
          message: issue.message,
        }),
      )
    const scan = event.type === "tool.requested" ? forbiddenToolRequestPaths : forbiddenKeyPaths
    scan(event.payload, ["payload"]).forEach((path) =>
      ctx.addIssue({
        code: "custom",
        path,
        message: "payload must not contain credentials, labels, ground truth or scorer metadata",
      }),
    )
  })

export type TrajectoryEvent = z.infer<typeof TrajectoryEventSchema>
