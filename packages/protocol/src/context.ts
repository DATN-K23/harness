import { z } from "zod"
import type { ModelAttemptRequest, TokenUsage } from "./model-gateway"

export const ContextItemTypes = [
  "system_prompt",
  "tool_description",
  "candidate_finding",
  "submitter_poc",
  "assistant_reasoning",
  "tool_request",
  "tool_result",
  "execution_trace",
  "compaction_summary",
  "session_note",
  /** An instruction the harness adds mid-run; sent with the user role, since Gemini filters mid-run system messages. */
  "harness_instruction",
] as const

export type ContextItemType = (typeof ContextItemTypes)[number]

export const ContextItemSchema = z.object({
  id: z.string(),
  turn: z.number().int().nonnegative(),
  type: z.enum(ContextItemTypes),
  isPinned: z.boolean(),
  content: z.string(),
  toolMeta: z
    .object({
      callId: z.string(),
      toolName: z.string(),
      filePath: z.string().optional(),
      lineRange: z.tuple([z.number().int(), z.number().int()]).optional(),
      isError: z.boolean().optional(),
    })
    .optional(),
})

export type ContextItem = z.infer<typeof ContextItemSchema>

export const selectPinnedItems = (items: readonly ContextItem[]) => items.filter((item) => item.isPinned)

export interface ContextPolicy {
  policyVersion: string
  windowLimitTokens: number
  outputReserveTokens: number
  compactionThreshold: number
  safetyMarginFactor: number
  recentWindowTokens: number
  toolOutputMaxTokens: number
  toolOutputMaxLines: number
  maxCompactions: number
  /**
   * How the context engine estimates a request before it is sent: `characters` divides characters by four;
   * `calibrated` starts from the provider's real prompt count of the previous request and estimates only what was
   * added since. Absent means `characters` (snapshots that predate the field).
   */
  tokenEstimate?: "characters" | "calibrated"
  /**
   * Overflow-only reduction: the request goes unchanged while its estimate stays within `compactionThreshold` of the
   * room left after the output; past it, superseded, empty and failed tool results and then the oldest tool results are
   * hidden, in one batch, until the estimate is within this fraction of that room. Absent means the earlier behaviour
   * (snapshots that predate the field): old tool results are masked on every step.
   */
  reductionTarget?: number
  flags: {
    enableToolTruncation: boolean
    enableObsMasking: boolean
    enableSupersedeReads: boolean
    enableDropEmpty: boolean
    enableLlmCompaction: boolean
    enableSessionNote: boolean
  }
}

export interface ModelLimits {
  maxContextTokens: number
  maxOutputTokens: number
  safetyMarginFactor: number
}

export interface RunBudget {
  totalTokensUsed: number
  totalTokenLimit: number
  compactionsCount: number
  costUsd: number
}

export const TransformationSchema = z.object({
  action: z.enum(["masked", "dropped_empty", "superseded", "truncated", "tool_output_truncated"]),
  targetItemId: z.string(),
  tokensBefore: z.number().int().nonnegative(),
  tokensAfter: z.number().int().nonnegative(),
  replacementNote: z.string(),
})

export const PrepareTelemetrySchema = z.object({
  tokenizer: z.literal("o200k_base"),
  policyVersion: z.string(),
  estimatedInputTokens: z.number().int().nonnegative(),
  estimatedSafetyTokens: z.number().int().nonnegative(),
  windowLimitTokens: z.number().int().positive(),
  outputReserveTokens: z.number().int().nonnegative(),
  tokensSaved: z.number().int().nonnegative(),
  budgetRemainingTokens: z.number().int().nonnegative(),
  contentDigest: z.string(),
  /** Optional on persisted legacy events; binds the exact sanitized, provider-ready request. */
  requestDigest: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional(),
  estimatedOutputTokens: z.number().int().nonnegative().optional(),
    actualUsage: z.object({
    promptTokens: z.number().int().nonnegative(),
    completionTokens: z.number().int().nonnegative(),
    totalTokens: z.number().int().nonnegative(),
  }).nullable().optional(),
  usageDelta: z.number().int().nullable().optional(),
}).strict()

const prepareBase = {
  transformations: z.array(TransformationSchema).optional(),
  telemetry: PrepareTelemetrySchema,
}

export const PrepareResultSchema = z.discriminatedUnion("status", [
  z.object({
    ...prepareBase,
    status: z.literal("ready"),
    preparedItems: z.array(ContextItemSchema),
    preparedRequest: z.custom<ModelAttemptRequest>().optional(),
  }),
  z.object({
    ...prepareBase,
    status: z.literal("needs_compaction"),
    summaryPrompt: z.string(),
    itemsToSummarize: z.array(ContextItemSchema),
  }),
  z.object({
    ...prepareBase,
    status: z.literal("stop"),
    stopReason: z.enum(["context_budget", "total_tokens"]),
    preparedItems: z.array(ContextItemSchema).optional(),
  }),
])

export type PrepareResult = z.infer<typeof PrepareResultSchema>

export interface RecordResult {
  totalTokensUsed: number
  tokenDelta: number
  suggestedSafetyMargin: number
}

export interface ShapeToolResultOutcome {
  content: string
  isTruncated: boolean
  tokensBefore: number
  tokensAfter: number
  continuationNote?: string
  /** When truncated: how many leading lines of the input content the shaped content keeps. */
  shownLines?: number
}

/**
 * The lines of a read the model really sees: a truncated result keeps only `shownLines` lines from the start of the
 * range the tool returned, so the range recorded with it must shrink to them, or the lines cut off count as read.
 */
export const shownLineRange = (
  lineRange: [number, number] | undefined,
  outcome: Pick<ShapeToolResultOutcome, "isTruncated" | "shownLines">,
): [number, number] | undefined => {
  if (lineRange === undefined || !outcome.isTruncated || outcome.shownLines === undefined) return lineRange
  if (outcome.shownLines <= 0) return undefined
  return [lineRange[0], Math.min(lineRange[1], lineRange[0] + outcome.shownLines - 1)]
}

/** The provider's real prompt count for one step's request, as its `provider.attempted` event recorded it. */
export interface ObservedPrompt {
  stepIndex: number
  promptTokens: number
}

export interface ContextEnginePort {
  prepare(input: {
    items: ContextItem[]
    request?: ModelAttemptRequest
    policy: ContextPolicy
    modelLimits: ModelLimits
    budget: RunBudget
    /**
     * Real prompt counts of the run's earlier steps. With `tokenEstimate: calibrated`, overflow-only reduction anchors
     * its decisions on them; they come from persisted events, so a takeover passes the same ones.
     */
    observedPrompts?: readonly ObservedPrompt[]
  }): Promise<PrepareResult>

  record(input: {
    actualUsage: TokenUsage | null
    modelLimits: ModelLimits
    budget: RunBudget
    /** The request the usage was reported for, as sent: it may hold more than `prepare` returned (a forced step's instruction, a changed tool list). */
    request?: ModelAttemptRequest
  }): Promise<RecordResult>

  shapeToolResult(input: { content: string; toolName: string; policy: ContextPolicy; path?: string; lineRange?: [number, number] }): Promise<ShapeToolResultOutcome>
}
