import { createIdGenerator, digestOf, JudgeRunner, ProductionSecurityFilter, SnapshotIngestion, systemIdSources, ToolRegistry } from "@harness/core"
import { InMemoryRunStore, InMemorySnapshot, PassThroughContextEngine, ScriptedModelGateway } from "@harness/core/testing"
import { createReviewedFoundryVerification, resolveReviewedRegression } from "@harness/core/verification"
import { DefaultRetryConfig, EventPayloadSchemas } from "@harness/protocol"
import type { JudgeRunConfig } from "@harness/core"

const contextFlags = {
  enableToolTruncation: false, enableObsMasking: false, enableSupersedeReads: false,
  enableDropEmpty: false, enableLlmCompaction: false, enableSessionNote: false,
}

export const runJudgeFixture = async (fixtureId: string, enabled: boolean, signal: AbortSignal, probeId?: string) => {
  const job = resolveReviewedRegression(fixtureId, probeId)
  if (!job) throw new Error(probeId === undefined ? "Unknown reviewed fixture" : "Unknown reviewed state probe for fixture")
  const { snapshotId, review } = job.approvedFixture
  const { finding } = job
  const clock = { nowMs: Date.now }
  const snapshot = new InMemorySnapshot({ snapshotId, files: job.files })
  const ids = createIdGenerator(systemIdSources)
  const runId = ids.next("run_")
  const store = new InMemoryRunStore({ clock })
  const verification = createReviewedFoundryVerification({
    enabled, snapshot, approvedFixture: job.approvedFixture, worker: job.worker,
    ...(probeId === undefined ? {} : { approvedProbeTestFile: job.testFile }),
  })
  const config: JudgeRunConfig = {
    flags: { ...contextFlags, enableSchemaRepair: false, enableMaxStepsForcing: false,
      enableNoProgressDetection: false, enableInfraRetry: false, enableParallelToolDispatch: false },
    policy: { policyVersion: "reviewed-fixture-v1", windowLimitTokens: 4096, outputReserveTokens: 512,
      compactionThreshold: 0.8, safetyMarginFactor: 1, recentWindowTokens: 1024,
      toolOutputMaxTokens: 1024, toolOutputMaxLines: 50, maxCompactions: 0, flags: contextFlags },
    retry: DefaultRetryConfig,
    limits: { wallClockTimeoutMs: 70_000, totalTokenBudget: 512, maxSteps: 1, noProgressMaxRepeats: 1 },
    maxProbeRuns: enabled && probeId !== undefined ? 1 : 0,
    enablePocExecution: enabled, enableBidirectionalVerification: false,
    enableClaimExtraction: false, profileId: job.profileId, modelLimits: {
      maxContextTokens: 4096, maxOutputTokens: 512, safetyMarginFactor: 1,
    },
  }
  const reviewedFixture = {
    fixtureId, claimId: review.claimId, snapshotId, testFile: job.testFile,
    suite: job.approvedFixture.contract, test: job.approvedFixture.test,
    ...(probeId === undefined ? {} : { probeId }),
  }
  await store.admit({
    runId, findingId: finding.findingId, reportMarkdown: finding.reportMarkdown, snapshotId,
    config: { ...config }, idempotencyKey: runId, requestDigest: digestOf({ finding, snapshotId, config }),
  })
  const claimed = await store.claim({ runId, workerId: "reviewed-fixture-worker" })
  if (claimed.kind !== "claimed") throw new Error("Could not claim the reviewed fixture run")
  const cancel = new AbortController()
  const cancellationSignal = AbortSignal.any([signal, cancel.signal])
  const withCancellation = (runSignal?: AbortSignal) =>
    runSignal ? AbortSignal.any([runSignal, cancellationSignal]) : cancellationSignal
  const runProbe = verification.runReviewedStateProbe
  const runner = new JudgeRunner({
    store, snapshot, clock, ids, reviewedFixture,
    verification: {
      ...verification,
      runSingleShot: (input, runSignal) => verification.runSingleShot(input, withCancellation(runSignal)),
      ...(runProbe ? { runReviewedStateProbe: (input, runSignal) => runProbe(input, withCancellation(runSignal)) } : {}),
    },
    contextEngine: new PassThroughContextEngine(), gateway: new ScriptedModelGateway([]),
    tools: new ToolRegistry({ snapshot, snapshotId }), security: new ProductionSecurityFilter(),
    ingestion: new SnapshotIngestion({ source: snapshot }),
    sanitizer: {
      async sanitize() { return { kind: "unavailable", findings: [] } },
      async injectStateProbes() { throw new Error("State probe unavailable") },
    },
    cancellation: {
      async request(id) {
        if (id !== runId) return { kind: "not_found" }
        if (cancellationSignal.aborted) return { kind: "already_requested" }
        cancel.abort()
        return { kind: "requested" }
      },
      isRequested: async () => cancellationSignal.aborted,
    },
    random: { next: Math.random }, sleep: { sleep: async () => {} },
  })
  const result = await runner.run(claimed.claim, { finding, snapshotId, config })
  const events = await store.loadEvents({ runId })
  const outcome = events.filter((event) => event.type === "stage.finished")
    .map((event) => EventPayloadSchemas["stage.finished"].parse(event.payload).runtimeEvidence?.outcome).at(-1)
  const code = signal.aborted ? 130 : result.kind === "committed" && result.state === "completed" &&
    (!enabled || outcome === "passed") ? 0 : 1
  return { code, report: { runId, events, ...(result.kind === "committed" ? { state: result.state } : {}) } }
}
