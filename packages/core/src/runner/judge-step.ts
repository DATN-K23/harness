import {
  JudgeVerdictSchema,
  PrepareResultSchema,
  StopPrecedence,
  type BudgetLimits,
  type CancellationPort,
  type ClockPort,
  type ContextEnginePort,
  type ContextItem,
  type ContextPolicy,
  type ModelLimits,
  type ModelUsage,
  type ResolvedFlags,
  type RunBudget,
  type SecurityFilterPort,
  type SourceSnapshotPort,
  type StaleReason,
  type StepOutcome,
  type StopReason,
  type ToolRegistryPort,
} from "@harness/protocol"
import { RunStateProbeToolName, claimFromItems } from "../judge/adjudication-step"
import {
  ConsensusVerdictInstruction,
  consensusNote,
  decideConsensus,
  directionLimitPrompt,
  directionPrompt,
  verdictLimitPrompt,
  parseBackwardResult,
  parseForwardResult,
  readVerificationState,
  resultNote,
  type BackwardResult,
  type ForwardResult,
  type VerificationChecks,
  type VerificationDirection,
  type VerificationState,
} from "../judge/bidirectional-verifier"
import {
  DefaultEvidenceSaturationReads,
  DefaultVerificationStepBudget,
  isEvidenceSaturated,
  mustAnswerNow,
  stepsStillNeeded,
} from "../judge/step-budget"
import {
  offersSubmission,
  SubmitVerdictToolName,
  SubmitVerificationToolName,
  submitVerdictTool,
  submitVerificationTool,
  submittedText,
} from "../judge/structured-output"
import { unverifiedVerdict, withheldVerdict } from "../judge/unverified-verdict"
import { readCitedSpans, spansAreDocs, spansNameTarget, withReferencedEvidence } from "../judge/evidence-references"
import { checkedVerdictDecision, composeConsensusVerdict, composeIntentVerdict, reportSeverity } from "../judge/verdict-policy"
import { MaxSchemaRepairs, synthesizeVerdict } from "../judge/verdict-synthesizer"
import { loadPrompt } from "../prompts/index"
import { digestOf } from "../util/digest"
import { parseJsonObject } from "../util/json-object"
import type { IdGenerator } from "../util/id"
import { checkBoundary, type CancellationBoundary } from "./cancellation"
import type { EventSink } from "./event-sink"
import {
  StaleWrite,
  StepFault,
  asFault,
  attemptPayload,
  bounded,
  describeError,
  persistTo,
  sumUsage,
} from "./judge-step-support"
import { runToolBranch, type ToolBranchContext } from "./judge-step-tools"
import type { AttemptRecord, RetryOutcome, RetryPolicy } from "./retry-policy"
import { evaluateStop, isForcedStep, type StopState } from "./stop-conditions"

/** Ports of one run. The sink carries the run's claim; the retry policy wraps the model gateway. */
export interface JudgeStepDeps {
  contextEngine: ContextEnginePort
  retryPolicy: RetryPolicy
  security: SecurityFilterPort
  snapshot: SourceSnapshotPort
  cancellation: CancellationPort
  sink: EventSink
  clock: ClockPort
  /** Ids of the context items the step creates. */
  ids: IdGenerator
  /** The step-limit instruction; defaults to the versioned `max-steps.v1` prompt. */
  maxStepsPrompt?: string
}

/** The run state the step reads. The step never changes it; the runner applies the returned result. */
export interface JudgeStepInput {
  findingId: string
  snapshotId: string
  profileId: string
  /** 1-based. */
  stepIndex: number
  items: ContextItem[]
  tools: ToolRegistryPort
  probeEvidence?: Map<string, { before: string; after: string }>
  flags: ResolvedFlags
  policy: ContextPolicy
  modelLimits: ModelLimits
  budget: RunBudget
  /** Real prompt counts of the run's earlier steps, which the context engine may anchor its estimates on. */
  observedPrompts?: readonly import("@harness/protocol").ObservedPrompt[]
  limits: BudgetLimits
  /** The runner's stop state when the step starts; the step adds the spend of its own attempts before each retry. */
  stopState: StopState
  repairsUsed: number
  traceDigest?: string
  signal?: AbortSignal
  /** Steps one verification direction may take, its answer included; defaults to `DefaultVerificationStepBudget`. */
  verificationStepBudget?: number
  /** Tool results without new evidence after which a direction must answer; defaults to `DefaultEvidenceSaturationReads`. */
  evidenceSaturationReads?: number
  /** The trust and impact checks of the run configuration; absent means both off. */
  verificationChecks?: VerificationChecks
  /** `noProgressForcesAnswer`: the runner stopped a no-progress streak; this step answers without tools. */
  forceAnswer?: boolean
}

export interface JudgeStepResult {
  outcome: StepOutcome
  /** Items the runner appends to the context (and persists) before the next step, in order. */
  newItems: ContextItem[]
  /** Sum over every provider attempt of the step, failed ones included. */
  usage: ModelUsage
  attempts: AttemptRecord[]
  repairsUsed: number
  toolsDisabled: boolean
  /** Every exhausted limit observed when a stop condition ended the step, in precedence order. */
  observedLimits: StopReason[]
  /** Set when the step stopped at a cancellation boundary; the outcome is then `failed` with `cancelled_by_user`. */
  cancelledAt?: CancellationBoundary
  /** Set when the store refused a write; the runner must stop without writing anything else. */
  stale?: StaleReason
}

interface Progress {
  attempts: AttemptRecord[]
  toolsDisabled: boolean
  observedLimits: StopReason[]
}

const engineStopReasons = {
  context_budget: "context_budget_exhausted",
  total_tokens: "total_tokens_exhausted",
} as const satisfies Record<string, StopReason>

const withObserved = (reason: StopReason, observed: readonly StopReason[]) =>
  StopPrecedence.filter((candidate) => candidate === reason || observed.includes(candidate))

const ProbeDeltaMarker = "State delta, post minus pre:"

const NoDirectionAnswer = "No result was given within this direction's step budget; the evidence read so far is recorded."

const BlockedDirectionAnswer = "The provider's content filter refused this direction's answer; no result was given."

const unanswered = (
  direction: VerificationDirection,
  explanation = NoDirectionAnswer,
): (ForwardResult | BackwardResult) & { explanation: string } =>
  direction === "forward" ? { reachability: "incomplete", explanation } : { reconstruction: "incomplete", explanation }

const WitnessInstruction =
  `For disputed consensus, call ${RunStateProbeToolName} at most once for exactly one state variable explicitly named in the claim. In your final JSON verdict include targetedCondition equal to the requested expression, observedBefore and observedAfter exactly as reported by that probe, and deltaExplanation (at least 20 characters) explaining why that measured change does or does not establish the claimed condition. Snapshot citations support source behavior, not the dynamic delta; process exit alone is not proof. Do not create or modify tests.`

/** The bounded witness of a disputed or inconclusive consensus, as far as the context shows it. */
const witnessOf = (input: JudgeStepInput) => ({
  offered: input.tools.definitions().some((tool) => tool.name === RunStateProbeToolName),
  request: input.items.findLast((item) => item.type === "tool_request" && item.toolMeta?.toolName === RunStateProbeToolName),
  result: input.items.findLast((item) => item.type === "tool_result" && item.toolMeta?.toolName === RunStateProbeToolName),
})

/** The single state expression the witness was asked to measure, or `undefined` when the request is unusable. */
const probedTarget = (request: ContextItem | undefined) => {
  const requested = request === undefined ? undefined : parseJsonObject(request.content)
  const targets = (requested?.arguments as { stateVariables?: unknown } | undefined)?.stateVariables
  return Array.isArray(targets) && targets.length === 1 ? String(targets[0]) : undefined
}

/**
 * One atomic reasoning step through the seven gates of design 5.6: context preflight, step-limit forcing, one model
 * call through the retry policy, `record` with the real usage, the verdict branch, the tool branch, and security
 * filtering before context shaping. It appends events through the sink only and never throws: an unexpected fault
 * becomes a `failed` outcome tagged `persistence_failure` (store) or `worker_interrupted` (anything else).
 */
/**
 * directionRepairHint: glm answers a direction step with a whole verdict (validity, verificationStatus …) and the
 * plain repair message does not stop it. This one names the mistake and shows the shape the direction must return.
 */
export const directionRepairHint = (direction: VerificationDirection, reply: string, attempt: number) => {
  const shape = direction === "forward"
    ? `{"reachability": "reachable" | "blocked" | "incomplete", "explanation": "..."}`
    : `{"reconstruction": "reconstructed" | "blocked" | "incomplete", "explanation": "..."}`
  const verdictLike = /"(?:validity|verificationStatus|reasonCode)"\s*:/.test(reply)
  return `${verdictLike ? "Your reply was a verdict. " : ""}This step records only the ${direction} direction result, not the verdict: do not include validity, verificationStatus, reasonCode or citesEvidence. Reply with one JSON object of this shape, plus the other fields the ${direction} direction instructions ask for: ${shape}. Validation attempt ${attempt}.`
}

export class JudgeStep {
  private readonly maxStepsPrompt: string

  constructor(private readonly deps: JudgeStepDeps) {
    this.maxStepsPrompt = deps.maxStepsPrompt ?? loadPrompt("max-steps.v1").text
  }

  async execute(input: JudgeStepInput): Promise<JudgeStepResult> {
    const progress: Progress = { attempts: [], toolsDisabled: false, observedLimits: [] }
    try {
      return await this.run(input, progress)
    } catch (error) {
      const finish = this.finisher(input, progress)
      if (error instanceof StaleWrite) return finish({ type: "failed", error: error.message }, { stale: error.reason })
      if (error instanceof StepFault)
        return finish({ type: "failed", error: describeError(error.fault), reason: error.reason })
      return finish({ type: "failed", error: describeError(error), reason: "worker_interrupted" })
    }
  }

  private finisher(input: JudgeStepInput, progress: Progress) {
    return (outcome: StepOutcome, extra: Partial<JudgeStepResult> = {}): JudgeStepResult => ({
      outcome,
      newItems: [],
      usage: sumUsage(progress.attempts),
      attempts: progress.attempts,
      repairsUsed: input.repairsUsed,
      toolsDisabled: progress.toolsDisabled,
      observedLimits: progress.observedLimits,
      ...extra,
    })
  }

  /**
   * Outcomes the context already settles, decided before any provider attempt so no tokens are spent on them: a
   * disputed consensus whose bounded witness failed or cannot run. A blocking consensus goes on to the verdict step,
   * where the model cites the guard and the TV4 rules check it.
   */
  private decideWithoutModel(
    verification: VerificationState,
    witness: ReturnType<typeof witnessOf>,
  ): { summary: string; reasoning: string } | undefined {
    const { consensus } = verification
    if (consensus !== "disputed" && consensus !== "inconclusive") return undefined
    const failed = witness.result !== undefined && (witness.result.toolMeta?.isError === true || !witness.result.content.includes(ProbeDeltaMarker))
    if (failed || (witness.result === undefined && !witness.offered))
      return {
        summary: "The disputed claim remains unresolved by bounded evidence.",
        reasoning: failed
          ? "The targeted witness did not measure a state delta; execution status alone is not proof."
          : "No bounded witness is available for this run, and the two verification directions do not agree.",
      }
    return undefined
  }

  private async run(input: JudgeStepInput, progress: Progress): Promise<JudgeStepResult> {
    const { deps } = this
    const runId = deps.sink.runId
    const finish = this.finisher(input, progress)
    const persist = persistTo(deps.sink)
    const newItem: ToolBranchContext["newItem"] = (type, content, toolMeta) => ({
      id: deps.ids.next("itm_"), turn: input.stepIndex, type, isPinned: false, content,
      ...(toolMeta === undefined ? {} : { toolMeta }),
    })
    // Verification state is harness-authored and pinned, so neither the model nor compaction can change it.
    const marker = (content: string): ContextItem => ({ ...newItem("system_prompt", content), isPinned: true })
    const identity = { runId, findingId: input.findingId, ...(input.traceDigest === undefined ? {} : { traceDigest: input.traceDigest }) }
    const unresolved = (summary: string, reasoning: string) =>
      finish({ type: "completed", verdict: unverifiedVerdict(identity, "UNRESOLVED", { summary, reasoning }) })
    const verification = readVerificationState(input.items)
    const witness = witnessOf(input)
    // intentCheck: both directions say documentation in the snapshot states the behavior is intended. The harness reads
    // both citations; only when each resolves is the claim concluded invalid, otherwise the run goes on unchanged. It
    // applies to an agreed-invalid consensus too (since 2026-12-09): intended behavior needs no guard in the code.
    const { forward: intentForward, backward: intentBackward } = verification
    if (
      input.verificationChecks?.intentCheck === "on" && verification.consensus !== undefined &&
      intentForward?.intendedBehavior === "yes" && intentBackward?.intendedBehavior === "yes"
    ) {
      const spansOf = (text: string | undefined) =>
        text === undefined
          ? Promise.resolve([])
          : readCitedSpans({ snapshot: deps.snapshot, security: deps.security }, { text, snapshotId: input.snapshotId, signal: input.signal })
      const [forwardSpans, backwardSpans] = await Promise.all([
        spansOf(intentForward.intendedBehaviorSource),
        spansOf(intentBackward.intendedBehaviorSource),
      ]).catch(asFault("worker_interrupted"))
      if (forwardSpans.length > 0 && backwardSpans.length > 0)
        return finish({
          type: "completed",
          verdict: JudgeVerdictSchema.parse(composeIntentVerdict({
            identity, forwardExplanation: intentForward.explanation, backwardExplanation: intentBackward.explanation,
            evidence: [...forwardSpans, ...backwardSpans],
          })),
        })
    }
    const decided = this.decideWithoutModel(verification, witness)
    if (decided !== undefined) return unresolved(decided.summary, decided.reasoning)

    // Gate 1: context preflight. The engine signals; the step decides and never calls the gateway on stop/compaction.
    const request: import("@harness/protocol").ModelAttemptRequest = {
      attemptIndex: 1,
      runId,
      stepIndex: input.stepIndex,
      profileId: input.profileId,
      items: input.items,
      tools: input.tools.definitions(),
      maxOutputTokens: input.modelLimits.maxOutputTokens,
    }
    const preparation = await deps.contextEngine
      .prepare({
        items: input.items, request, policy: input.policy, modelLimits: input.modelLimits, budget: input.budget,
        ...(input.observedPrompts === undefined ? {} : { observedPrompts: input.observedPrompts }),
      })
      .catch(asFault("worker_interrupted"))
    const checked = PrepareResultSchema.safeParse(preparation)
    if (!checked.success) {
      const paths = checked.error.issues.map((issue) => issue.path.join(".") || "(root)").join(", ")
      return finish({ type: "failed", error: `context engine result violates the protocol contract at ${paths}` })
    }
    if (preparation.status === "stop") {
      const reason = engineStopReasons[preparation.stopReason]
      progress.observedLimits = [reason]
      return finish({ type: "budget_exhausted", reason })
    }
    if (preparation.status === "needs_compaction")
      return finish({
        type: "needs_compaction",
        summaryPrompt: preparation.summaryPrompt,
        itemsToSummarize: preparation.itemsToSummarize,
      })
    // A cancel requested while the engine was preparing must not pay for this step's provider attempt.
    const afterPrepare = await checkBoundary(deps.cancellation, runId, "before_model", { signal: input.signal })
    if (afterPrepare.kind === "cancel")
      return finish(
        { type: "failed", error: "cancelled while the context was being prepared", reason: "cancelled_by_user" },
        { cancelledAt: afterPrepare.boundary },
      )
    const clean = checked.data
    if (clean.status === "ready" && clean.preparedRequest !== undefined) {
      request.items = clean.preparedRequest.items
      request.tools = clean.preparedRequest.tools ?? request.tools
    }
    for (const transformation of clean.transformations ?? []) await persist("context.transformed", transformation)
    await persist("context.allocated", {
      stepIndex: input.stepIndex,
      telemetry: { ...clean.telemetry, contentDigest: digestOf(preparation.preparedItems) },
    })
    // Tool results this request hides: re-reading them is new evidence for the saturation rule.
    const shownContent = new Map(preparation.preparedItems.map((item) => [item.id, item.content]))
    const hidden = new Set(
      input.items
        .filter((item) => item.type === "tool_result" && shownContent.has(item.id) && shownContent.get(item.id) !== item.content)
        .map((item) => item.id),
    )

    // Gate 2: step-limit forcing works on a derived list; the engine's preparedItems are never modified. A pending
    // verification direction is forced to answer when its reading stops turning up new evidence, when its own step
    // budget ends (if one is set), or when the steps or tokens left only cover finishing the run; it is then asked for
    // its own result, never for a verdict.
    const pending = verification.direction !== undefined && verification[verification.direction] === undefined
      ? verification.direction
      : undefined
    const directionForced =
      pending !== undefined &&
      // This step is step `stepIndex - directionSince` of the direction.
      (input.forceAnswer === true || input.stepIndex - (verification.directionSince ?? 0) >= (input.verificationStepBudget ?? DefaultVerificationStepBudget) ||
        input.limits.maxSteps - input.stepIndex < stepsStillNeeded(pending) ||
        isEvidenceSaturated(input.items, verification.directionSince ?? 0, input.evidenceSaturationReads ?? DefaultEvidenceSaturationReads, hidden) ||
        mustAnswerNow({
          pending,
          estimatedInputTokens: clean.telemetry.estimatedInputTokens,
          maxOutputTokens: input.modelLimits.maxOutputTokens,
          safetyMarginFactor: input.policy.safetyMarginFactor,
          totalTokensUsed: input.budget.totalTokensUsed,
          totalTokenBudget: input.limits.totalTokenBudget,
        }))
    // The verdict phase after an agreed consensus is forced the same way once its reading stops finding new evidence
    // (or the tokens left only cover the verdict): left alone, the model keeps searching the same code (2026-10-23).
    const verdictPhase =
      pending === undefined && (verification.consensus === "agreed-valid" || verification.consensus === "agreed-invalid")
    const verdictForced =
      verdictPhase &&
      (input.forceAnswer === true || isEvidenceSaturated(input.items, verification.consensusSince ?? 0, input.evidenceSaturationReads ?? DefaultEvidenceSaturationReads, hidden) ||
        mustAnswerNow({
          pending: "verdict",
          estimatedInputTokens: clean.telemetry.estimatedInputTokens,
          maxOutputTokens: input.modelLimits.maxOutputTokens,
          safetyMarginFactor: input.policy.safetyMarginFactor,
          totalTokensUsed: input.budget.totalTokensUsed,
          totalTokenBudget: input.limits.totalTokenBudget,
        }))
    // An agreed consensus whose verdict step gives no verdict is concluded by the harness: the direction results become
    // the verdict, the source they referred to is read from the snapshot, and the TV4 rules decide as for a model
    // verdict. Undefined when that does not apply.
    const composeFromConsensus = async (): Promise<JudgeStepResult | undefined> => {
      const { consensus, forward, backward } = verification
      if (forward === undefined || backward === undefined) return undefined
      if (consensus !== "agreed-valid" && consensus !== "agreed-invalid") return undefined
      const report = input.items.find((item) => item.type === "candidate_finding" && !item.content.startsWith("Claim decomposition\n"))
      const composed = composeConsensusVerdict({
        identity,
        consensus,
        forwardExplanation: forward.explanation,
        backwardExplanation: backward.explanation,
        ...(report === undefined ? {} : { severity: reportSeverity(report.content) }),
      })
      if (composed === undefined)
        return unresolved(
          "No verdict could be composed without a claimed severity.",
          "Both verification directions support the claim, but the model gave no verdict and the report claims no critical, high or medium severity, so the harness cannot state a valid verdict and the result remains unresolved.",
        )
      const verdict = await withReferencedEvidence(
        { snapshot: deps.snapshot, security: deps.security },
        { verdict: composed, texts: [forward.explanation, backward.explanation], snapshotId: input.snapshotId, signal: input.signal },
      ).catch(asFault("worker_interrupted"))
      const checked = checkedVerdictDecision(verdict, consensus, { checks: input.verificationChecks, forward, backward })
      const decision = checked.decision
      return finish({
        type: "completed",
        verdict: decision.kind === "accept" ? JudgeVerdictSchema.parse(checked.verdict) : withheldVerdict(checked.verdict, decision.wording),
      })
    }
    // Records a direction's result, then asks for the other direction or records the consensus.
    const concludeDirection = (direction: VerificationDirection, parsed: (ForwardResult | BackwardResult) & { explanation: string }) => {
      const resultItem = marker(resultNote(direction, parsed))
      const forwardResult = direction === "forward" ? (parsed as ForwardResult) : verification.forward
      const backwardResult = direction === "backward" ? (parsed as BackwardResult) : verification.backward
      if (forwardResult === undefined)
        return finish({ type: "continue_turn", toolOutcomes: [] }, { newItems: [resultItem, marker(directionPrompt("forward", input.verificationChecks))] })
      if (backwardResult === undefined)
        return finish({ type: "continue_turn", toolOutcomes: [] }, { newItems: [resultItem, marker(directionPrompt("backward", input.verificationChecks))] })
      const decision = decideConsensus(forwardResult, backwardResult, input.verificationChecks)
      const agreed = decision === "agreed-valid" || decision === "agreed-invalid"
      return finish({ type: "continue_turn", toolOutcomes: [] }, {
        newItems: [resultItem, marker(consensusNote(decision)), ...(agreed ? [newItem("system_prompt", ConsensusVerdictInstruction)] : [])],
      })
    }
    const submissionForced = directionForced || verdictForced
    const forced = submissionForced || input.forceAnswer === true || isForcedStep(input.stepIndex, input.limits.maxSteps, input.flags.enableMaxStepsForcing)
    progress.toolsDisabled = forced
    const limitPrompt = pending !== undefined ? directionLimitPrompt(pending) : verdictForced ? verdictLimitPrompt() : this.maxStepsPrompt
    const sentItems = forced ? [...preparation.preparedItems, newItem("harness_instruction", limitPrompt)] : preparation.preparedItems

    // Gate 3: stop conditions before every provider attempt (retries included), then one model call with retry.
    const stopBefore = (attempts: readonly AttemptRecord[]) => {
      const spent = sumUsage(attempts)
      const evaluation = evaluateStop(
        {
          ...input.stopState,
          totalTokens: input.stopState.totalTokens + spent.totalTokens,
        },
        input.limits,
        deps.clock.nowMs(),
      )
      progress.observedLimits = evaluation.observed
      return evaluation.selected
    }
    const stopNow = stopBefore([])
    if (stopNow !== undefined) return finish({ type: "budget_exhausted", reason: stopNow })
    await persist("step.started", { stepIndex: input.stepIndex, toolsDisabled: forced })

    const sent: import("@harness/protocol").ModelAttemptRequest = {
      ...request,
      items: sentItems,
      // A structured-output run answers through a submission tool, as OpenCode's json_schema format requires.
      // A forced direction keeps one tool, the result submission, and must call it or answer in text: models that
      // keep calling tools after they were removed (Gemini, measured 2026-10-23) then still give their answer.
      ...(submissionForced
        ? { tools: [pending !== undefined ? submitVerificationTool(pending, input.verificationChecks) : submitVerdictTool()], toolChoice: "required" as const }
        : forced
          ? { toolsDisabled: true }
          : offersSubmission(request.tools ?? [])
            // A pending direction may submit only its own result: offered submit_verdict, Claude Sonnet submitted
            // a verdict during the backward direction until its repairs ran out (2026-10-29).
            ? pending !== undefined
              ? {
                  tools: [
                    ...(request.tools ?? []).filter((tool) => tool.name !== SubmitVerdictToolName && tool.name !== SubmitVerificationToolName),
                    submitVerificationTool(pending, input.verificationChecks),
                  ],
                  toolChoice: "required" as const,
                }
              : { toolChoice: "required" as const }
            : {}),
    }
    const retried: RetryOutcome = await deps.retryPolicy
      .run({
        request: sent,
        deadlineMs: input.stopState.startedAtMs + input.limits.wallClockTimeoutMs,
        signal: input.signal,
        beforeRetry: stopBefore,
        // Each attempt is charged and persisted as it happens, so a later rejection cannot lose its spend.
        onAttempt: async (attempt) => {
          progress.attempts = [...progress.attempts, attempt]
          await persist("provider.attempted", attemptPayload(input.stepIndex, "reasoning", input.profileId, attempt))
        },
      })
      .catch(asFault("worker_interrupted"))
    progress.attempts = retried.attempts

    const repairsLeft = (input.flags.enableSchemaRepair ? MaxSchemaRepairs : 0) - input.repairsUsed
    if (retried.kind === "failed" && retried.error.classification === "malformed_tool_call" && repairsLeft > 0)
      return finish({ type: "continue_turn", toolOutcomes: [] }, {
        newItems: [
          newItem(
            "system_prompt",
            `Your previous reply was a malformed tool call and was discarded. Call exactly one declared tool (${input.tools.definitions().map((tool) => tool.name).join(", ")}) with JSON arguments that match its parameters, or reply with text only.`,
          ),
        ],
        repairsUsed: input.repairsUsed + 1,
      })
    // The provider's content filter refusing the verdict step is not an infrastructure failure: with static verdicts
    // the harness composes the verdict from the agreed consensus instead (Gemini blocked it 6/6 times, 2026-10-24).
    if (retried.kind === "failed" && retried.error.classification === "content_filter") {
      // A forced direction's answer refused by the filter is a missing answer: incomplete, never a negative, and the
      // run goes on (Gemini refused 5 of 6 attempts at a backward answer, 2026-10-24).
      if (directionForced && pending !== undefined) return concludeDirection(pending, unanswered(pending, BlockedDirectionAnswer))
      const composed = await composeFromConsensus()
      if (composed !== undefined) return composed
    }
    if (retried.kind === "failed")
      return finish({
        type: "failed",
        error: `provider attempt failed: ${bounded(retried.error.message, 500)}`,
        reason: retried.reason,
      })
    if (retried.kind === "context_overflow") {
      progress.observedLimits = withObserved("context_budget_exhausted", progress.observedLimits)
      return finish({ type: "budget_exhausted", reason: "context_budget_exhausted" })
    }
    if (retried.kind === "stopped") {
      progress.observedLimits = withObserved(retried.reason, progress.observedLimits)
      return finish({ type: "budget_exhausted", reason: retried.reason })
    }
    if (retried.kind === "cancelled")
      return finish(
        { type: "failed", error: "cancelled while waiting to retry the provider", reason: "cancelled_by_user" },
        { cancelledAt: "before_provider_call" },
      )
    const { response } = retried
    const responded = retried.attempts[retried.attempts.length - 1]
    await persist("model.responded", {
      stepIndex: input.stepIndex,
      attemptIndex: responded.attemptIndex,
      finishReason: response.finishReason,
      toolCallCount: response.toolCalls?.length ?? 0,
    })

    // Gate 4: the engine learns the real usage of the successful attempt; the budget it sees includes failed ones.
    const failedSpend = sumUsage(retried.attempts.slice(0, -1))
    await deps.contextEngine
      .record({
        actualUsage: {
          promptTokens: response.usage.promptTokens,
          completionTokens: response.usage.completionTokens,
          totalTokens: response.usage.totalTokens,
        },
        modelLimits: input.modelLimits,
        budget: {
          ...input.budget,
          totalTokensUsed: input.budget.totalTokensUsed + failedSpend.totalTokens,
          costUsd: input.budget.costUsd + failedSpend.costUsd,
        },
        request: sent,
      })
      .catch(asFault("worker_interrupted"))

    // A submission stands for the JSON reply and ends the turn: it is validated like text and never dispatched.
    const submitted = submittedText(response.toolCalls ?? [])
    const text = submitted ?? response.content ?? ""
    const reasoning = text.trim() === "" ? [] : [newItem("assistant_reasoning", text)]
    // Tool calls in a step whose tools were disabled are not dispatched: a forced direction must answer from its evidence.
    const calls = submitted === undefined && !submissionForced ? (response.toolCalls ?? []) : []
    const consensus = verification.consensus

    if (consensus === "disputed" || consensus === "inconclusive") {
      const noWitness = () =>
        unresolved(
          "The disputed claim remains unresolved by bounded evidence.",
          "No semantic resolution was established by the targeted witness; execution status alone is not proof.",
        )
      if (witness.result !== undefined) {
        // A measured witness: the verdict must name the probed expression and repeat the measured values exactly.
        const target = probedTarget(witness.request)
        const claim = claimFromItems(input.items)
        if (target === undefined || (!claim?.claimedState.includes(target) && !claim?.claimedImpact.includes(target)))
          return noWitness()
        const verdictInput = parseJsonObject(text)
        const measured = input.probeEvidence?.get(target)
        if (
          measured === undefined ||
          verdictInput?.targetedCondition !== target ||
          verdictInput.observedBefore !== measured.before ||
          verdictInput.observedAfter !== measured.after ||
          typeof verdictInput.deltaExplanation !== "string" ||
          verdictInput.deltaExplanation.trim().length < 20
        )
          return noWitness()
        const witnessed = await synthesizeVerdict(
          { snapshot: deps.snapshot, security: deps.security },
          { text, runId, findingId: input.findingId, snapshotId: input.snapshotId, traceDigest: input.traceDigest,
            enableSchemaRepair: input.flags.enableSchemaRepair, repairsUsed: input.repairsUsed, signal: input.signal },
        ).catch(asFault("worker_interrupted"))
        if (witnessed.kind === "accepted") return finish({ type: "completed", verdict: witnessed.verdict })
        if (witnessed.kind === "repair")
          return finish({ type: "continue_turn", toolOutcomes: [] }, {
            newItems: [...reasoning, newItem("system_prompt", witnessed.feedback)], repairsUsed: input.repairsUsed + 1,
          })
        return noWitness()
      }
      const probeCall = calls.find((call) => call.name === RunStateProbeToolName)
      if (witness.request === undefined && probeCall !== undefined && !forced) {
        const branch = await runToolBranch({ deps, input, persist, newItem, toolsDisabled: false }, [probeCall])
        if (branch.kind === "cancelled")
          return finish({ type: "failed", error: "cancelled before witness dispatch", reason: "cancelled_by_user" }, { cancelledAt: branch.boundary })
        return finish({ type: "continue_turn", toolOutcomes: branch.outcomes }, { newItems: [...reasoning, ...branch.items] })
      }
      if (witness.request === undefined && !forced)
        return finish({ type: "continue_turn", toolOutcomes: [] }, { newItems: [newItem("system_prompt", WitnessInstruction)] })
      return noWitness()
    }

    // Gemini keeps calling reading tools when only the submission is offered: refuse those calls and ask again, bounded
    // by the repair budget, before the direction is recorded as incomplete (or the verdict as unresolved).
    const undeclaredCalls = submissionForced && submitted === undefined ? (response.toolCalls ?? []) : []
    if (undeclaredCalls.length > 0 && repairsLeft > 0) {
      const branch = await runToolBranch({ deps, input, persist, newItem, toolsDisabled: true }, undeclaredCalls)
      if (branch.kind === "cancelled")
        return finish({ type: "failed", error: "cancelled while refusing tool calls", reason: "cancelled_by_user" }, { cancelledAt: branch.boundary })
      return finish({ type: "continue_turn", toolOutcomes: branch.outcomes }, {
        newItems: [...reasoning, ...branch.items],
        repairsUsed: input.repairsUsed + 1,
      })
    }

    // Bidirectional verification: the pending direction's reply must be its JSON result, never a verdict yet.
    const direction = verification.direction
    if (calls.length === 0 && direction !== undefined && verification[direction] === undefined) {
      const forward = direction === "forward" ? parseForwardResult(text, input.verificationChecks) : undefined
      const backward = direction === "backward" ? parseBackwardResult(text, input.verificationChecks) : undefined
      let answered = forward?.kind === "ok" ? forward.result : backward?.kind === "ok" ? backward.result : undefined
      // intentSourceNamesTarget: "intended" needs cited lines that name a claim target; intentDocsOnly: cited lines that
      // are all documentation files. Either rule failing makes the answer unclear.
      const namesTarget = input.verificationChecks?.intentSourceNamesTarget === "on"
      const docsOnly = input.verificationChecks?.intentDocsOnly === "on"
      if (answered?.intendedBehavior === "yes" && (namesTarget || docsOnly)) {
        const source = answered.intendedBehaviorSource
        const spans = source === undefined
          ? []
          : await readCitedSpans({ snapshot: deps.snapshot, security: deps.security }, { text: source, snapshotId: input.snapshotId, signal: input.signal })
            .catch(asFault("worker_interrupted"))
        if ((namesTarget && !spansNameTarget(spans, claimFromItems(input.items))) || (docsOnly && !spansAreDocs(spans)))
          answered = { ...answered, intendedBehavior: "unclear" }
      }
      // A direction forced to answer that still does not is incomplete: missing evidence never becomes a negative.
      const parsed = answered ?? (directionForced ? unanswered(direction) : undefined)
      if (parsed === undefined) {
        const attempt = input.repairsUsed + 1
        const maxRepairs = input.flags.enableSchemaRepair ? MaxSchemaRepairs : 0
        await persist("verdict.validation_failed", { attempt, issues: [{ reason: "SCHEMA_VIOLATION", path: [] }] })
        if (input.repairsUsed >= maxRepairs)
          return finish({ type: "failed", error: "bidirectional output validation failed", reason: "schema_repair_exhausted" })
        const field = direction === "forward" ? "reachability" : "reconstruction"
        const repair = input.verificationChecks?.directionRepairHint === "on"
          ? directionRepairHint(direction, text, attempt)
          : `Return only JSON with the required ${field} and explanation fields for the ${direction} direction. Validation attempt ${attempt}.`
        return finish({ type: "continue_turn", toolOutcomes: [] }, {
          newItems: [
            ...reasoning,
            newItem("system_prompt", repair),
          ],
          repairsUsed: input.repairsUsed + 1,
        })
      }
      return concludeDirection(direction, parsed)
    }

    // Gate 5: text without tool calls is the verdict.
    if (calls.length === 0) {
      const synthesis = await synthesizeVerdict(
        { snapshot: deps.snapshot, security: deps.security },
        {
          text,
          runId,
          findingId: input.findingId,
          snapshotId: input.snapshotId,
          traceDigest: input.traceDigest,
          enableSchemaRepair: input.flags.enableSchemaRepair,
          repairsUsed: input.repairsUsed,
          signal: input.signal,
        },
      ).catch(asFault("worker_interrupted"))
      if (synthesis.kind === "accepted") {
        if (synthesis.verdict.validity !== "unverified") {
          // Every valid/invalid verdict passes the TV4 conclusion rules. The source the model referred to in its own
          // words (the reasoning, the direction results) is read from the snapshot and added as evidence first, so a
          // guard it named but did not cite can still be confirmed in the code.
          const verdict = await withReferencedEvidence(
            { snapshot: deps.snapshot, security: deps.security },
            {
              verdict: synthesis.verdict,
              texts: [synthesis.verdict.summary, synthesis.verdict.reasoning, verification.forward?.explanation ?? "", verification.backward?.explanation ?? ""],
              snapshotId: input.snapshotId,
              signal: input.signal,
            },
          ).catch(asFault("worker_interrupted"))
          const checked = checkedVerdictDecision(verdict, verification.consensus, {
            checks: input.verificationChecks,
            forward: verification.forward,
            backward: verification.backward,
          })
          if (checked.decision.kind === "withhold")
            return finish({ type: "completed", verdict: withheldVerdict(checked.verdict, checked.decision.wording) })
          return finish({ type: "completed", verdict: checked.verdict })
        }
        return finish({ type: "completed", verdict: synthesis.verdict })
      }
      await persist("verdict.validation_failed", {
        attempt: synthesis.attempt,
        issues: synthesis.issues.map((issue) => ({ reason: issue.reason, path: issue.path })),
      })
      // A verdict phase forced to answer that still gives no valid verdict ends unresolved: no answer is not a negative.
      if (synthesis.kind === "rejected" && verdictForced) {
        const composed = await composeFromConsensus()
        if (composed !== undefined) return composed
      }
      if (synthesis.kind === "rejected" && verdictForced)
        return unresolved(
          "No valid verdict was given after the reading was complete.",
          "Both verification directions agreed, but once the reading stopped finding new evidence the model gave no verdict that passed validation within the repair budget, so the result remains unresolved.",
        )
      if (synthesis.kind === "rejected")
        return finish({
          type: "failed",
          error: input.flags.enableSchemaRepair
            ? `the verdict failed validation ${synthesis.attempt} times and no repair is left`
            : "the verdict failed validation and schema repair is disabled",
          reason: "schema_repair_exhausted",
        })
      return finish(
        { type: "continue_turn", toolOutcomes: [] },
        {
          newItems: [...reasoning, newItem("system_prompt", synthesis.feedback)],
          repairsUsed: input.repairsUsed + 1,
        },
      )
    }

    // Gates 6 and 7: tools, then security filter before shaping, per call in index order.
    const branch = await runToolBranch({ deps, input, persist, newItem, toolsDisabled: forced }, calls)
    if (branch.kind === "cancelled")
      return finish(
        { type: "failed", error: "cancelled before tool dispatch", reason: "cancelled_by_user" },
        { cancelledAt: branch.boundary },
      )
    return finish(
      { type: "continue_turn", toolOutcomes: branch.outcomes },
      { newItems: [...reasoning, ...branch.items] },
    )
  }
}
