import {
  DefaultMaxProbeRuns,
  RuntimeEvidenceSchema,
  isValidDeconstructedClaim,
  type ClaimField,
  type ContextItem,
  type DeconstructedClaim,
  type EventPayload,
  type IngestionResult,
  type ReportPocArtifact,
  type StopReason,
  type TargetSource,
  type ToolRegistryPort,
} from "@harness/protocol"
import {
  RunStateProbeToolName,
  buildInitialContext,
  claimFromItems,
  composeTools,
  createProbeCounter,
  selectTier,
  stateProbeFor,
  type SanitizedPoc,
} from "../judge/adjudication-step"
import { MaxExtractionOutputTokens, claimExtractionItems, parseExtractedFields } from "../judge/claim-extraction"
import { DefaultClaimExtractionAttempts } from "./run-config"
import { structuredOutputPrompt, withSubmissionTools } from "../judge/structured-output"
import { withEndLineWindow } from "../tool/end-line-window"
import { verificationChecksOf } from "../judge/bidirectional-verifier"
import { VerificationUnverified, unverifiedVerdict, type VerdictWording } from "../judge/unverified-verdict"
import { isDeniedSourceFile } from "../source/source-snapshot"
import { digestOf, textDigest } from "../util/digest"
import type { VerificationResult } from "../verification"
import { checkBoundary, type CancellationBoundary } from "./cancellation"
import { fastRejectVerdict, type FastReject } from "./fast-reject"
import type { HydratedHistory } from "./history-hydrator"
import type { JudgeRunInput, JudgeRunnerDeps } from "./judge-runner"
import { StaleWrite, StepFault, asFault, attemptPayload, bounded, type Persist } from "./judge-step-support"
import type { AttemptRecord, RetryPolicy } from "./retry-policy"
import type { TerminalCommit } from "./run-writer"

/** What the stage code of one run needs from the runner. */
export interface StageContext {
  deps: JudgeRunnerDeps
  runId: string
  input: JudgeRunInput
  invalidReport: boolean
  persist: Persist
  systemPrompt: string
  signal?: AbortSignal
  probeEvidence: Map<string, { before: string; after: string }>
  /** The run's retry policy and accounting, for the one stage that calls the model (claim extraction). */
  retryPolicy: RetryPolicy
  charge: (attempt: AttemptRecord) => void
  beforeRetry: () => StopReason | undefined
  deadlineMs: number
}

type StageName = "ingestion" | "claim_extraction" | "sanitizer" | "verification"

class VerificationCallFailed extends Error {
  constructor(readonly verificationError: unknown) { super("verification call failed") }
}

export type Staged =
  | { kind: "ended"; terminal: TerminalCommit }
  | { kind: "passed"; pocCode?: string; claim?: DeconstructedClaim; sanitized?: SanitizedPoc; trace: string }

export type Tooling =
  { kind: "ready"; tools: ToolRegistryPort; traceDigest?: string } | { kind: "ended"; terminal: TerminalCommit }

/** One stage port call between `stage.started` and `stage.finished`; a throwing port is recorded as `failed`. */
const runStage = async <Result>(
  context: StageContext,
  stage: StageName,
  call: () => Promise<Result>,
  rejected: (result: Result) => string | undefined,
  telemetry?: (result: Result) => Pick<EventPayload<"stage.finished">, "verification" | "pocArtifact" | "runtimeEvidence" | "extractionReplies" | "targetSource"> | undefined,
) => {
  const { clock } = context.deps
  const startedAt = clock.nowMs()
  const durationMs = () => Math.max(0, Math.round(clock.nowMs() - startedAt))
  await context.persist("stage.started", { stage })
  const result = await call().catch(async (error: unknown) => {
    // A refused write ends this worker's writes; a typed fault (a failed provider call) keeps its reason.
    if (error instanceof StaleWrite) throw error
    await context.persist("stage.finished", { stage, outcome: "failed", durationMs: durationMs() })
    if (stage === "verification" && !context.signal?.aborted) throw new VerificationCallFailed(error)
    throw error instanceof StepFault ? error : new StepFault("worker_interrupted", error)
  })
  const reasonCode = rejected(result)
  await context.persist("stage.finished", {
    stage,
    outcome: reasonCode === undefined ? "ok" : "rejected",
    ...(reasonCode === undefined ? {} : { reasonCode }),
    ...telemetry?.(result),
    durationMs: durationMs(),
  })
  return result
}

/** What an ingestion result means for the run: a claim to judge, a zero-token fast-reject, or an unresolved end. */
type Admission =
  | { kind: "judge"; claim?: DeconstructedClaim; pocCode?: string; pocArtifact?: ReportPocArtifact; fixtureEligible: boolean; targetSource?: TargetSource }
  | { kind: "fast_reject"; reject: FastReject }
  /** `missing` is set when the report only lacked claim fields, which claim extraction may still locate. */
  | { kind: "unresolved"; wording: VerdictWording; missing?: ClaimField[] }

const InvalidReport: VerdictWording = {
  summary: "The submitted report could not be safely interpreted.",
  reasoning:
    "Report input was malformed or contained prohibited metadata, so no provider or verification evaluation was attempted.",
}

const InvalidClaim: VerdictWording = {
  summary: "The report claim is incomplete and cannot be verified.",
  reasoning: "The deconstructed claim lacks required target or semantic fields.",
}

const pocNotAdmitted = (kind: "unavailable" | "unsupported"): VerdictWording => ({
  summary: "The PoC could not be admitted for verification.",
  reasoning: kind === "unavailable"
    ? "The local toolchain or verification policy is unavailable, so execution did not provide evidence about the claim."
    : "The submitted PoC is outside the supported verification policy, so execution did not provide evidence about the claim.",
})

const runReviewedFixture = async (
  context: StageContext, fixture: NonNullable<JudgeRunnerDeps["reviewedFixture"]>,
): Promise<Staged> => {
  const { deps, runId, input, signal } = context
  const identity = { runId, findingId: input.finding.findingId }
  const end = (wording: VerdictWording, reason: "UNRESOLVED" | "EXECUTION_FAILED" = "UNRESOLVED"): Staged =>
    ({ kind: "ended", terminal: { state: "completed", verdict: unverifiedVerdict(identity, reason, wording) } })
  const before = await checkBoundary(deps.cancellation, runId, "before_stages", { stage: "verification", signal })
  if (before.kind === "cancel") return { kind: "ended", terminal: { state: "cancelled", boundary: before.boundary } }
  if (context.invalidReport || input.snapshotId !== fixture.snapshotId || identity.findingId !== fixture.claimId)
    return end(InvalidReport)
  if (!input.config.enablePocExecution) return end({
    summary: "The reviewed fixture was recorded with execution disabled.",
    reasoning: "This internal fixture run recorded the case and its disabled configuration without collecting runtime evidence.",
  })
  if (fixture.probeId !== undefined && (input.config.maxProbeRuns ?? DefaultMaxProbeRuns) === 0)
    return end({
      summary: "The reviewed fixture has no state probe budget.",
      reasoning: "The recorded run configuration permits zero probe executions, so no state measurement was collected.",
    }, "EXECUTION_FAILED")

  const profile = deps.verification.executionProfile
  const execute = async (): Promise<VerificationResult> => {
    if (profile?.backend !== "host" || profile.testDigest !== textDigest(fixture.testFile))
      return { outcome: "unavailable", exitCode: -1, trace: "", durationMs: 0 }
    const stage = { runId, snapshotId: fixture.snapshotId, claimId: fixture.claimId }
    const result = fixture.probeId === undefined
      ? await deps.verification.runSingleShot({ ...stage, testFile: fixture.testFile }, signal)
      : await deps.verification.runReviewedStateProbe?.({ ...stage, probeId: fixture.probeId }, signal)
    if (result === undefined) return { outcome: "unavailable", exitCode: -1, trace: "", durationMs: 0 }
    const parsed = RuntimeEvidenceSchema.safeParse(result.evidence)
    const evidence = parsed.data
    const validExit = result.outcome === "passed" ? result.exitCode === 0 : result.exitCode > 0
    const matches = evidence && result.telemetry?.outcome === result.outcome &&
      result.telemetry.permissionDecision === "allowed" && result.telemetry.processMs > 0 && validExit &&
      evidence.outcome === result.outcome && evidence.fixtureId === fixture.fixtureId && evidence.claimId === fixture.claimId &&
      evidence.snapshotId === fixture.snapshotId && evidence.profileDigest === digestOf(profile) &&
      evidence.suite === fixture.suite && evidence.test === fixture.test &&
      evidence.stateMeasurement?.probeId === (result.outcome === "passed" ? fixture.probeId : undefined)
    if (matches) return { ...result, evidence }
    const outcome = result.outcome === "passed" || result.outcome === "assertion_failed" ? "setup_failed" : result.outcome
    return {
      ...result, outcome, evidence: undefined,
      ...(result.telemetry ? { telemetry: {
        ...result.telemetry, outcome,
        ...(outcome !== result.outcome ? { evidenceReason: "binding_mismatch" as const } : {}),
      } } : {}),
    }
  }
  const result = await runStage(
    context, "verification", execute,
    (result) => result.outcome === "passed" ? undefined : `FIXTURE_${result.outcome.toUpperCase()}`,
    (result) => ({ verification: result.telemetry, runtimeEvidence: result.evidence }),
  ).catch((error: unknown) => {
    if (error instanceof VerificationCallFailed) return undefined
    throw error
  })
  if (signal?.aborted || result?.outcome === "cancelled") {
    const cancelled = await checkBoundary(deps.cancellation, runId, "before_stages", { stage: "verification", signal })
    if (cancelled.kind === "cancel") return { kind: "ended", terminal: { state: "cancelled", boundary: cancelled.boundary } }
    if (signal?.reason === "wall_clock_timeout")
      return { kind: "ended", terminal: { state: "budget_exhausted", reason: "wall_clock_timeout", observed: ["wall_clock_timeout"] } }
  }
  return result?.evidence ? end({
    summary: "The reviewed fixture produced runtime evidence.",
    reasoning: "The evidence records the reviewed test outcome for this synthetic claim. This run does not issue a vulnerability conclusion.",
  }) : end(VerificationUnverified, "EXECUTION_FAILED")
}

const fieldLabels: Record<ClaimField, string> = {
  target: "the target function",
  rootCause: "the root cause",
  attackOrImpact: "the attack scenario or impact",
}

const insufficient = (missing: readonly ClaimField[], extracted: boolean): VerdictWording => ({
  summary: "The report does not state enough to verify the claim.",
  reasoning: `The report does not state ${missing.map((field) => fieldLabels[field]).join(", ")}${
    extracted
      ? " in a form the snapshot confirms, even after the model was asked to locate them word for word in the report"
      : " in any recognized layout, and claim extraction is disabled for this run"
  }, so the finding remains unresolved and no reasoning step was run.`,
})

const unmapped = (reason: string): VerdictWording => ({
  summary: "The report or source context could not be mapped completely.",
  reasoning: `Ingestion was incomplete (${reason}); no structured claim or source evidence was available, so the finding remains unresolved.`,
})

/** An empty PoC is no PoC. */
const pocOf = (pocCode: string | undefined) => (pocCode === undefined || pocCode.trim() === "" ? undefined : pocCode)

const admit = (ingested: IngestionResult): Admission => {
  switch (ingested.kind) {
    case "missing_poc":
      return { kind: "fast_reject", reject: { reasonCode: "MISSING_POC" } }
    case "invalid_report":
      return { kind: "unresolved", wording: InvalidReport }
    case "ok":
      // A malformed claim next to a PoC is dropped: the PoC is still judged, without claim-driven verification.
      return {
        kind: "judge",
        fixtureEligible: true,
        pocCode: pocOf(ingested.pocCode),
        ...(ingested.claim !== undefined && isValidDeconstructedClaim(ingested.claim) ? { claim: ingested.claim } : {}),
      }
    case "incomplete":
    case "narrative_only": {
      if (ingested.kind === "incomplete" && ingested.missingFields !== undefined && ingested.missingFields.length > 0)
        return { kind: "unresolved", wording: insufficient(ingested.missingFields, false), missing: ingested.missingFields }
      if (ingested.claim === undefined) return { kind: "unresolved", wording: unmapped(ingested.kind === "incomplete" ? ingested.reason : ingested.kind) }
      if (!isValidDeconstructedClaim(ingested.claim)) return { kind: "unresolved", wording: InvalidClaim }
      return {
        kind: "judge", claim: ingested.claim, pocCode: pocOf(ingested.pocCode), fixtureEligible: false,
        ...(ingested.kind === "narrative_only" ? { pocArtifact: ingested.pocArtifact } : {}),
        ...(ingested.kind === "narrative_only" && ingested.targetSource !== undefined ? { targetSource: ingested.targetSource } : {}),
      }
    }
  }
}

/** The ingestion stage is `rejected` whenever the run ends there, so the trajectory says why no model was called. */
const admissionRejection = (admission: Admission) => {
  if (admission.kind === "judge") return undefined
  if (admission.kind === "fast_reject") return admission.reject.reasonCode
  return admission.missing === undefined ? "UNRESOLVED" : "CLAIM_INCOMPLETE"
}

const bareNameMode = (input: JudgeRunInput) => input.config.bareNameTargets ?? "off"
const missingFunctionsOf = (input: JudgeRunInput) => input.config.missingFunctionClaims === "on"
/** Before any model call a bare name may decide under `first`, or under `fallback` when no model call will follow. */
const bareNamesBeforeModel = (input: JudgeRunInput) =>
  bareNameMode(input) === "first" || (bareNameMode(input) === "fallback" && input.config.enableClaimExtraction !== true)

type ExtractionReply = { attempt: number; finishReason: string; text: string }
type Extraction =
  | { kind: "admitted"; admission: Admission; replies: ExtractionReply[] }
  | { kind: "ended"; terminal: TerminalCommit; code: string; replies: ExtractionReply[] }

/** Longest reply text a `stage.finished` event keeps for one extraction attempt. */
const MaxStoredReplyChars = 4_000

/**
 * Asks the model to locate the missing claim fields in the report, then lets the ingestion port take the claim again
 * with them. The port keeps only verbatim excerpts and a target the snapshot confirms, so the model can point at the
 * report but never rewrite it. A reply that is not JSON, was cut off, or yields no judgeable claim is asked again, up
 * to `claimExtractionAttempts` calls; each call is its own step (1, 2, ...) charged to the run as it happens.
 */
const extractClaim = async (context: StageContext): Promise<Extraction> => {
  const { deps, runId, input, signal } = context
  const { profileId, modelLimits } = input.config
  const attempts = input.config.claimExtractionAttempts ?? DefaultClaimExtractionAttempts
  const sourcePaths = (await deps.snapshot.listFiles({ snapshotId: input.snapshotId }, signal))
    .filter((path) => path.endsWith(".sol") && !isDeniedSourceFile(path))
    .sort()
  const replies: ExtractionReply[] = []
  let admission: Admission | undefined
  for (let call = 1; call <= attempts; call++) {
    const items = claimExtractionItems({
      reportMarkdown: input.finding.reportMarkdown,
      sourcePaths,
      id: () => deps.ids.next("itm_"),
    })
    const outcome = await context.retryPolicy
      .run({
        request: {
          runId,
          stepIndex: call,
          profileId,
          items,
          toolsDisabled: true,
          maxOutputTokens: Math.min(modelLimits.maxOutputTokens, MaxExtractionOutputTokens),
        },
        deadlineMs: context.deadlineMs,
        signal,
        beforeRetry: context.beforeRetry,
        onAttempt: async (attempt) => {
          context.charge(attempt)
          await context.persist("provider.attempted", attemptPayload(call, "claim_extraction", profileId, attempt))
        },
      })
      .catch(asFault("worker_interrupted"))
    if (outcome.kind === "failed")
      throw new StepFault(outcome.reason, new Error(`claim extraction failed: ${bounded(outcome.error.message, 500)}`))
    if (outcome.kind === "context_overflow" || outcome.kind === "stopped") {
      const reason = outcome.kind === "stopped" ? outcome.reason : "context_budget_exhausted"
      return { kind: "ended", terminal: { state: "budget_exhausted", reason, observed: [reason] }, code: "BUDGET_EXHAUSTED", replies }
    }
    if (outcome.kind === "cancelled")
      return { kind: "ended", terminal: { state: "cancelled", boundary: "before_provider_call" }, code: "CANCELLED", replies }
    const content = outcome.response.content ?? ""
    const filtered = await deps.security.filterSecrets(content, signal).catch(asFault("worker_interrupted"))
    replies.push({ attempt: call, finishReason: String(outcome.response.finishReason).slice(0, 32), text: filtered.content.slice(0, MaxStoredReplyChars) })
    const extracted = parseExtractedFields(content)
    // `fallback` lets a bare function name decide only once the model's last attempt found no target either.
    const bareNames = bareNameMode(input) === "first" || (bareNameMode(input) === "fallback" && call === attempts)
    const ingested = await deps.ingestion.ingest(
      { runId, snapshotId: input.snapshotId, finding: input.finding, bareNames, missingFunctions: missingFunctionsOf(input), ...(extracted === undefined ? {} : { extracted }) },
      signal,
    )
    admission = admit(ingested)
    if (admission.kind !== "unresolved") break
  }
  const final = admission!
  return {
    kind: "admitted",
    replies,
    admission:
      final.kind === "unresolved" && final.missing !== undefined
        ? { ...final, wording: insufficient(final.missing, true) }
        : final,
  }
}

/**
 * Stages 1-3 (design 4.1-4.3, D12) with cancellation boundary 1 before ingestion and before the verification. A reject ends
 * the run `completed` with a fast-reject verdict, an unusable report or a verification without a validated outcome ends it
 * `unverified`. The only model call possible here is claim extraction, when the run enables it and the report's
 * layout left claim fields missing.
 */
export const runStages = async (context: StageContext): Promise<Staged> => {
  const { deps, runId, input, signal } = context
  if (deps.reviewedFixture) return runReviewedFixture(context, deps.reviewedFixture)
  const stage = { runId, snapshotId: input.snapshotId }
  const identity = { runId, findingId: input.finding.findingId }
  const end = (terminal: TerminalCommit): Staged => ({ kind: "ended", terminal })
  const reject = (fastReject: FastReject) =>
    end({ state: "completed", verdict: fastRejectVerdict(identity, fastReject) })
  const unverified = (wording: VerdictWording, reasonCode: "UNRESOLVED" | "EXECUTION_FAILED", traceDigest?: string) =>
    end({ state: "completed", verdict: unverifiedVerdict({ ...identity, ...(traceDigest === undefined ? {} : { traceDigest }) }, reasonCode, wording) })
  const cancelled = (boundary: CancellationBoundary) => end({ state: "cancelled", boundary })

  const beforeIngestion = await checkBoundary(deps.cancellation, runId, "before_stages", { stage: "ingestion", signal })
  if (beforeIngestion.kind === "cancel") return cancelled(beforeIngestion.boundary)
  const ingested = await runStage(
    context,
    "ingestion",
    () => context.invalidReport
      ? Promise.resolve<IngestionResult>({ kind: "invalid_report" })
      : deps.ingestion.ingest({ ...stage, finding: input.finding, bareNames: bareNamesBeforeModel(input), missingFunctions: missingFunctionsOf(input) }, signal),
    (result) => admissionRejection(admit(result)),
    (result) => result.kind === "narrative_only"
      ? { pocArtifact: result.pocArtifact, ...(result.targetSource === undefined ? {} : { targetSource: result.targetSource }) }
      : undefined,
  )
  let admission = admit(ingested)
  if (admission.kind === "unresolved" && admission.missing !== undefined && input.config.enableClaimExtraction === true) {
    const extraction = await runStage(
      context,
      "claim_extraction",
      () => extractClaim(context),
      (result) => (result.kind === "ended" ? result.code : result.admission.kind === "judge" ? undefined : "INSUFFICIENT_REPORT"),
      (result) => ({
        ...(result.kind === "admitted" && result.admission.kind === "judge" ? { pocArtifact: result.admission.pocArtifact } : {}),
        ...(result.kind === "admitted" && result.admission.kind === "judge" && result.admission.targetSource !== undefined
          ? { targetSource: result.admission.targetSource } : {}),
        ...(result.replies.length > 0 ? { extractionReplies: result.replies } : {}),
      }),
    )
    if (extraction.kind === "ended") return end(extraction.terminal)
    admission = extraction.admission
  }
  if (admission.kind === "fast_reject") return reject(admission.reject)
  if (admission.kind === "unresolved") return unverified(admission.wording, "UNRESOLVED")

  const judged = { claim: admission.claim }
  const { pocCode } = admission
  if (pocCode === undefined) return { kind: "passed", ...judged, trace: "" }
  if (!input.config.enablePocExecution) return { kind: "passed", ...judged, pocCode, trace: "" }
  // Excerpts indexed by report ingestion remain narrative evidence. An internal composition supplies approved fixtures separately.
  if (!admission.fixtureEligible && !deps.reportPocExecution) return { kind: "passed", ...judged, pocCode, trace: "" }

  const sanitized = await runStage(
    context,
    "sanitizer",
    () => deps.sanitizer.sanitize({ ...stage, pocCode }, signal),
    (result) => {
      switch (result.kind) {
        case "cheat_detected": return "NON_FAITHFUL_OVERRIDE"
        case "unavailable": return "POC_POLICY_UNAVAILABLE"
        case "unsupported": return "POC_UNSUPPORTED"
        case "ok": return undefined
      }
    },
  )
  if (sanitized.kind === "cheat_detected")
    return reject({ reasonCode: "NON_FAITHFUL_OVERRIDE", findings: sanitized.findings })
  if (sanitized.kind !== "ok")
    return unverified(pocNotAdmitted(sanitized.kind), "UNRESOLVED")

  const beforeVerification = await checkBoundary(deps.cancellation, runId, "before_stages", { stage: "verification", signal })
  if (beforeVerification.kind === "cancel") return cancelled(beforeVerification.boundary)
  const executed = await runStage(
    context,
    "verification",
    () => deps.verification.runSingleShot({ ...stage, testFile: sanitized.stitchedTestFile }, signal),
    (result) => (result.outcome === "passed" ? undefined : "EXECUTION_FAILED"),
    (result) => result.telemetry === undefined ? undefined
      : { verification: result.telemetry, ...(result.evidence === undefined ? {} : { runtimeEvidence: result.evidence }) },
  ).catch((error: unknown) => {
    if (error instanceof VerificationCallFailed) return undefined
    throw error
  })
  // An infrastructure failure or a failing exit code never becomes an invalid finding.
  if (executed === undefined)
    return unverified(
      { summary: VerificationUnverified.summary, reasoning: "The verification failed before reporting a validated test outcome." },
      "EXECUTION_FAILED",
    )
  // A PoC that ran but did not pass is evidence, not a verdict: with the flag on the model judges with that trace.
  // `kind: "passed"` here means the run passed its stages, not that the PoC passed.
  const ran = executed.outcome === "assertion_failed" || executed.outcome === "setup_failed" || executed.outcome === "timed_out" ||
    executed.outcome === "output_limit"
  if (executed.outcome !== "passed" && !(ran && input.config.continueAfterPocFailure === true && executed.trace !== ""))
    return unverified(VerificationUnverified, "EXECUTION_FAILED", textDigest(executed.trace))
  return { kind: "passed", ...judged, pocCode, sanitized, trace: executed.trace }
}

const maxProbeRunsOf = (input: JudgeRunInput) => input.config.maxProbeRuns ?? DefaultMaxProbeRuns

const structured = (input: JudgeRunInput) => input.config.enableStructuredOutput === true

/**
 * The run's registry in a fixed order, so a takeover rebuilds the definitions it persisted: the snapshot tools,
 * `run_state_probe` only for a sanitized assertion-free PoC, then the submission tools when output is structured.
 */
const runTools = (context: StageContext, probe?: { sanitized: SanitizedPoc; probeRunsUsed: number; claim?: DeconstructedClaim }) => {
  const snapshotTools = probe === undefined ? context.deps.tools : probeTools(context, probe.sanitized, probe.probeRunsUsed, probe.claim)
  const base = context.input.config.readEndLineWindow === "on"
    ? withEndLineWindow(snapshotTools, context.input.config.policy.toolOutputMaxLines)
    : snapshotTools
  return structured(context.input) ? withSubmissionTools(base, verificationChecksOf(context.input.config)) : base
}

const probeTools = (context: StageContext, sanitized: SanitizedPoc, probeRunsUsed: number, claim?: DeconstructedClaim) => {
  const probe = stateProbeFor({
    sanitized,
    ...(claim === undefined ? {} : { claim }),
    stage: { runId: context.runId, snapshotId: context.input.snapshotId },
    sanitizer: context.deps.sanitizer,
    verification: context.deps.verification,
    security: context.deps.security,
    maxProbeRuns: maxProbeRunsOf(context.input),
    counter: createProbeCounter(probeRunsUsed),
    evidence: context.probeEvidence,
  })
  return composeTools(context.deps.tools, probe)
}

/**
 * Stage 4 entry (D12): the trace passes the security filter, then `shapeToolResult` (a truncation is recorded as
 * `context.transformed`), and the initial pinned items are built in cache order and each persisted.
 */
export const enterStageFour = async (
  context: StageContext,
  staged: Extract<Staged, { kind: "passed" }>,
): Promise<{ items: ContextItem[]; tools: ToolRegistryPort; traceDigest: string }> => {
  const { deps, input, signal } = context
  const tools = runTools(
    context,
    staged.sanitized === undefined ? undefined : { sanitized: staged.sanitized, probeRunsUsed: 0, claim: staged.claim },
  )
  const verifiesClaim = staged.claim !== undefined && input.config.enableBidirectionalVerification !== false
  const filtered = await deps.security.filterSecrets(staged.trace, signal).catch(asFault("worker_interrupted"))
  const shaped = await deps.contextEngine
    .shapeToolResult({ content: filtered.content, toolName: "execution_trace", policy: input.config.policy })
    .catch(asFault("worker_interrupted"))
  const note = shaped.isTruncated ? shaped.continuationNote : undefined
  const shapedTrace =
    note !== undefined && !shaped.content.includes(note) ? `${shaped.content}\n${note}` : shaped.content
  const items = buildInitialContext({
    runId: context.runId,
    snapshotId: input.snapshotId,
    finding: input.finding,
    pocCode: staged.pocCode ?? "",
    ...(staged.sanitized === undefined ? {} : { tier: selectTier(staged.sanitized) }),
    ...(staged.claim === undefined ? {} : { claim: staged.claim }),
    ...(verifiesClaim ? { verificationDirection: "forward" as const, verificationChecks: verificationChecksOf(input.config) } : {}),
    maxProbeRuns: maxProbeRunsOf(input),
    systemPrompt: context.systemPrompt,
    tools: tools.definitions(),
    ...(deps.verdictSchema === undefined ? {} : { verdictSchema: deps.verdictSchema }),
    ...(structured(input) ? { structuredOutputInstruction: structuredOutputPrompt().text } : {}),
    shapedTrace,
    ids: deps.ids,
  })
  for (const item of items) await context.persist("context.item_added", { item })
  const traceItem = items.find((item) => item.type === "execution_trace")
  if (shaped.isTruncated && traceItem !== undefined)
    await context.persist("context.transformed", {
      action: "truncated",
      targetItemId: traceItem.id,
      tokensBefore: shaped.tokensBefore,
      tokensAfter: shaped.tokensAfter,
      replacementNote: note ?? "",
    })
  return { items, tools, traceDigest: textDigest(shapedTrace) }
}

/**
 * The registry after a takeover. A Tier 2 run (its persisted tool descriptions offer the probe) needs the stitched
 * test file again: the sanitizer is a stage port without model or verification work, so it is asked once more, silently.
 * The probe counter starts at the probe runs the history already requested.
 */
export const recoverTools = async (context: StageContext, history: HydratedHistory): Promise<Tooling> => {
  const { deps, runId, input, signal } = context
  const traceItem = history.items.find((item) => item.type === "execution_trace")
  const traceDigest = traceItem === undefined ? undefined : textDigest(traceItem.content)
  const probeOffered = history.items.some(
    (item) => item.type === "tool_description" && item.content.startsWith(`${RunStateProbeToolName}:`),
  )
  if (!probeOffered || !input.config.enablePocExecution) return { kind: "ready", tools: runTools(context), traceDigest }
  const pocCode = history.items.find((item) => item.type === "submitter_poc")?.content ?? ""
  const sanitized = await deps.sanitizer
    .sanitize({ runId, snapshotId: input.snapshotId, pocCode }, signal)
    .catch(asFault("worker_interrupted"))
  if (sanitized.kind === "unavailable" || sanitized.kind === "unsupported")
    return {
      kind: "ended",
      terminal: {
        state: "completed",
        verdict: unverifiedVerdict(
          { runId, findingId: input.finding.findingId, traceDigest },
          "UNRESOLVED",
          pocNotAdmitted(sanitized.kind),
        ),
      },
    }
  if (sanitized.kind !== "ok")
    return {
      kind: "ended",
      terminal: {
        state: "failed",
        reason: "persistence_failure",
        message: "the sanitizer no longer accepts the persisted PoC, so the state probe cannot be restored",
      },
    }
  // The claim item, not the report (both are `candidate_finding`): without it the probe would silently disappear.
  const probe = { sanitized, probeRunsUsed: history.probeRunsUsed, claim: claimFromItems(history.items) }
  return { kind: "ready", tools: runTools(context, probe), traceDigest }
}
