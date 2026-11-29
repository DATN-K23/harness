import { createIdGenerator, digestOf, JudgeRunner, ProductionSecurityFilter, SnapshotIngestion, systemIdSources, ToolRegistry } from "@harness/core"
import { FakeCancellation, InMemoryRunStore, InMemorySnapshot, PassThroughContextEngine, ScriptedModelGateway, textResponse, toolCallResponse, usageOf } from "@harness/core/testing"
import { resolveReviewedRegression, unavailableVerification } from "@harness/core/verification"
import { DefaultRetryConfig } from "@harness/protocol"
import type { JudgeRunConfig } from "@harness/core"

/** A source-backed control with fixed responses and synthetic usage. It makes no external provider request. */
export const runStaticControl = async () => {
  const job = resolveReviewedRegression("reviewed-value", "recorded-value")!
  const { finding, files, profileId } = job
  const { snapshotId } = job.approvedFixture
  const snapshot = new InMemorySnapshot({ snapshotId, files })
  const clock = { nowMs: Date.now }
  const ids = createIdGenerator(systemIdSources)
  const store = new InMemoryRunStore({ clock })
  const runId = ids.next("run_")
  const contextFlags = {
    enableToolTruncation: false, enableObsMasking: false, enableSupersedeReads: false,
    enableDropEmpty: false, enableLlmCompaction: false, enableSessionNote: false,
  }
  const config: JudgeRunConfig = {
    flags: { ...contextFlags, enableSchemaRepair: false, enableMaxStepsForcing: false, enableInfraRetry: false,
      enableNoProgressDetection: false, enableParallelToolDispatch: false },
    policy: { flags: contextFlags, policyVersion: "fixture-static-control-v1", windowLimitTokens: 4096,
      outputReserveTokens: 512, compactionThreshold: 0.8, safetyMarginFactor: 1, recentWindowTokens: 1024,
      toolOutputMaxTokens: 1024, toolOutputMaxLines: 50, maxCompactions: 0 },
    retry: DefaultRetryConfig, maxProbeRuns: 0, enablePocExecution: false,
    enableBidirectionalVerification: false, enableClaimExtraction: false, profileId,
    limits: { wallClockTimeoutMs: 70_000, totalTokenBudget: 512, maxSteps: 2, noProgressMaxRepeats: 1 },
    modelLimits: { maxContextTokens: 4096, maxOutputTokens: 512, safetyMarginFactor: 1 },
  }
  const gateway = new ScriptedModelGateway([
    toolCallResponse([{ id: "source", name: "read_file", arguments: { path: "src/Target.sol", startLine: 1, endLine: 1 } }], { usage: usageOf(12, 4, 0) }),
    textResponse(JSON.stringify({
      validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED", confidence: "LOW",
      summary: "The source shows the expected constant.",
      reasoning: "The reviewed source returns seven. This static reading does not observe the fixture's stored value at runtime.",
      citesEvidence: [],
    }), { usage: usageOf(17, 8, 0) }),
  ])
  await store.admit({
    runId, findingId: finding.findingId, reportMarkdown: finding.reportMarkdown, snapshotId,
    config: { ...config }, idempotencyKey: runId, requestDigest: digestOf({ finding, snapshotId, config }),
  })
  const claimed = await store.claim({ runId, workerId: "fixture-static-control" })
  if (claimed.kind !== "claimed") throw new Error("Could not claim the static fixture control")
  const runner = new JudgeRunner({
    store, snapshot, ids, clock, gateway, contextEngine: new PassThroughContextEngine(),
    tools: new ToolRegistry({ snapshot, snapshotId }), ingestion: new SnapshotIngestion({ source: snapshot }),
    security: new ProductionSecurityFilter(), verification: unavailableVerification,
    sanitizer: {
      async sanitize() { return { kind: "unavailable", findings: [] } },
      async injectStateProbes() { throw new Error("State probe unavailable") },
    },
    cancellation: new FakeCancellation(), random: { next: Math.random }, sleep: { sleep: async () => {} },
  })
  const start = performance.now()
  const result = await runner.run(claimed.claim, { finding, snapshotId, config })
  return {
    runId, result, events: await store.loadEvents({ runId }), latencyMs: performance.now() - start,
    finding, snapshotId, profileId, providerAttempts: gateway.calls.length, usageSource: "scripted",
  }
}
