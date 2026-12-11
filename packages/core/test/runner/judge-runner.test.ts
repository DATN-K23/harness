import { describe, expect, test } from "bun:test"
import {
  EventPayloadSchemas,
  JudgeVerdictSchema,
  type CandidateFinding,
  type ContextItem,
  type ContextPolicy,
  type LocalExecutionProfile,
  type RuntimeEvidence,
  type RunClaim,
  type RunStorePort,
} from "@harness/protocol"
import { type JudgeRunConfig, type JudgeRunInput, type JudgeRunResult } from "../../src/runner/judge-runner"
import { SnapshotIngestion } from "../../src/ingestion/snapshot-ingestion"
import { InMemorySnapshot } from "../../src/source/in-memory-snapshot"
import { ScriptedContextEngine } from "../../src/testing/fake-context-engines"
import { errorResponse, textResponse, toolCallResponse, usageOf } from "../../src/testing/scripted-model-gateway"
import { digestOf, textDigest } from "../../src/util/digest"
import {
  RunId,
  createWorld,
  expectContiguous,
  finding,
  okIngestion,
  okSanitizer,
  readVault,
  runInput,
  verdictText,
  type World,
  type Worker,
} from "../helpers/runner-world"
import { flags, invalidVerdict, limits, policy, validVerdict } from "./judge-step-harness"

const expectFastReject = async (world: World, worker: Worker, result: JudgeRunResult, reasonCode: string) => {
  expect(result).toMatchObject({
    kind: "committed",
    state: "completed",
    verdict: { reasonCode, validity: "invalid", verificationStatus: "FAIL", confidence: "HIGH" },
  })
  expect(worker.gateway.callCount).toBe(0)
  expect(result.usage.totalTokens).toBe(0)
  expect(worker.engine.prepareCalls).toHaveLength(0)
  expect(await world.state()).toBe("completed")
  const [completed] = await world.events("run.completed")
  expect(JudgeVerdictSchema.safeParse(completed.payload.verdict).success).toBe(true)
  expect(completed.payload.verdict).toMatchObject({ reasonCode, runId: RunId, findingId: finding.findingId })
}

describe("JudgeRunner: state machine", () => {
  test("stale worker: a write after another worker claimed the run is refused and the runner returns", async () => {
    const world = createWorld({ leaseMs: 1_000 })
    const a = world.worker()
    const claimA = await world.claim("worker-a")
    world.clock.advance(2_000)
    await world.claim("worker-b")

    const result = await a.runner.run(claimA, runInput())
    expect(result).toMatchObject({ kind: "stale", reason: "claim_lost" })
    expect(await world.state()).toBe("queued")
    expect(await world.events()).toEqual([])
    expect(a.ingestion.calls).toHaveLength(0)
  })
})

describe("JudgeRunner: zero-token fast-reject", () => {
  test.each([undefined, false])("extracted PoC is not sanitized or executed when runtime is disabled (%s)", async (enablePocExecution) => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const w = world.worker({
      ingestion: { kind: "ok", pocCode: "contract Test {}", claim },
      script: [textResponse("acknowledged"), textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'), textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'), verdictText],
    })
    const inputConfig = { enablePocExecution: enablePocExecution ?? false }
    const result = await w.start("worker-a", runInput(inputConfig))
    expect(result).toMatchObject({ kind: "committed", state: "completed" })
    expect(w.sanitizer.sanitizeCalls).toHaveLength(0)
    expect(w.verification.singleShotCalls).toHaveLength(0)
    expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ enablePocExecution: false })
  })

  test("explicit runtime opt-in retains the sanitizer and verification PoC path", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const w = world.worker({ ingestion: { kind: "ok", pocCode: "contract Test {}", claim }, script: [textResponse("acknowledged"), textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'), textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'), verdictText] })
    await w.start("worker-a", runInput({ enablePocExecution: true }))
    expect(w.sanitizer.sanitizeCalls).toHaveLength(1)
    expect(w.verification.singleShotCalls).toHaveLength(1)
    expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ enablePocExecution: true })
  })

  test("records report artifact provenance without sending the excerpt to verification", async () => {
    const world = createWorld()
    const snapshot = new InMemorySnapshot({
      snapshotId: "snap-1", files: { "src/Vault.sol": "contract Vault { function withdraw() external {} }" },
    })
    const worker = world.worker({
      ingestionPort: new SnapshotIngestion({ source: snapshot }), script: [verdictText],
    })
    const input = runInput({ enablePocExecution: true, enableBidirectionalVerification: false })
    const reportMarkdown = [
      "Target: Vault.withdraw", "Root cause: sample claim", "Impact: expected output",
      "```solidity", "contract Sample { function testValue() public { assert(true); } }", "```",
    ].join("\n")
    const result = await worker.start("worker-a", { ...input, finding: { ...input.finding, reportMarkdown } })
    expect(result).toMatchObject({ kind: "committed", state: "completed" })
    expect((await world.events("stage.finished"))[0].payload).toMatchObject({
      stage: "ingestion", pocArtifact: {
        kind: "selected", snapshotId: "snap-1", targetContract: "Vault", targetFunction: "withdraw",
        startLine: 5, endLine: 5, digest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      },
    })
    expect(worker.sanitizer.sanitizeCalls).toHaveLength(0)
    expect(worker.verification.singleShotCalls).toHaveLength(0)
  })

  test("explicit opt-in does not make narrative-only input generate or execute a witness", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      textResponse("acknowledged"),
      textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'),
      textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'),
      textResponse('{"validity":"unverified","verificationStatus":"UNVERIFIED","reasonCode":"UNRESOLVED","confidence":"LOW","summary":"The claim remains unresolved by incomplete evidence.","reasoning":"No submitter PoC was provided, and witness synthesis is not available.","citesEvidence":[]}'),
    ] })
    await w.start("worker-a", runInput({ enablePocExecution: true }))
    expect(w.sanitizer.sanitizeCalls).toHaveLength(0)
    expect(w.verification.singleShotCalls).toHaveLength(0)
  })

  test("legacy missing_poc remains a compatibility fast-reject", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "missing_poc" } })
    await expectFastReject(world, w, await w.start(), "MISSING_POC")
  })

  test.each([
    ["malformed fenced JSON", "Target: Vault.withdraw\nRoot cause: missing auth\nAttack scenario: attacker calls\nImpact: funds stolen\nState: balance falls\n\n```json\n{ malformed JSON }\n```"],
    ["prohibited metadata", "Target: Vault.withdraw\nRoot cause: missing auth\nAttack scenario: attacker calls\nImpact: funds stolen\nState: balance falls\n\n```json\n{\"nested\":{\"groundTruthLabel\":\"vulnerable\"}}\n```"],
  ] as const)("actual %s completes unverified without provider or verification calls", async (_name, reportMarkdown) => {
    const world = createWorld()
    const source = new InMemorySnapshot({ snapshotId: "snap-1", files: {} })
    const w = world.worker({ ingestionPort: new SnapshotIngestion({ source }) })
    const result = await w.start("worker-a", { ...runInput({ enablePocExecution: true }), finding: { findingId: "finding-7", reportMarkdown } })
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED" } })
    const committed = result.kind === "committed" ? result.verdict : undefined
    expect(committed?.reasoning.length).toBeGreaterThanOrEqual(50)
    expect(w.gateway.callCount).toBe(0)
    expect(w.sanitizer.sanitizeCalls).toHaveLength(0)
    expect(w.verification.singleShotCalls).toHaveLength(0)
    expect(source.reads).toHaveLength(0)
  })

  test("unsupported report content commits a protocol-valid unresolved verdict", async () => {
    const world = createWorld()
    const source = new InMemorySnapshot({ snapshotId: "snap-1", files: {} })
    const w = world.worker({ ingestionPort: new SnapshotIngestion({ source }) })
    const result = await w.start("worker-a", { ...runInput(), finding: { findingId: "finding-unsupported", reportMarkdown: "Short unsupported report." } })
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED" } })
    if (result.kind === "committed" && result.verdict) expect(result.verdict.reasoning.length).toBeGreaterThanOrEqual(50)
    expect(w.gateway.callCount).toBe(0)
    const [ingestionFinished] = (await world.events("stage.finished")).filter((event) => event.payload.stage === "ingestion")
    expect(ingestionFinished.payload).toMatchObject({ outcome: "rejected", reasonCode: "CLAIM_INCOMPLETE" })
    expect(w.sanitizer.sanitizeCalls).toHaveLength(0)
    expect(w.verification.singleShotCalls).toHaveLength(0)
  })

  test("anti-cheat violation: NON_FAITHFUL_OVERRIDE, verification never called", async () => {
    const world = createWorld()
    const w = world.worker({
      sanitizer: { kind: "cheat_detected", findings: [{ ruleId: "vm-ffi", message: "vm.ffi escapes the verification" }] },
    })
    await expectFastReject(world, w, await w.start(), "NON_FAITHFUL_OVERRIDE")
    expect(w.verification.singleShotCalls).toHaveLength(0)
  })

  test.each([
    ["unavailable", "compiler_unavailable", "POC_POLICY_UNAVAILABLE"],
    ["unavailable", "policy_unverified", "POC_POLICY_UNAVAILABLE"],
    ["unsupported", "unbound_assertion", "POC_UNSUPPORTED"],
  ] as const)("PoC policy %s (%s) leaves the finding unverified", async (kind, ruleId, reasonCode) => {
    const world = createWorld()
    const worker = world.worker({
      wrapSanitizer: (sanitizer) => ({
        sanitize: async () => ({ kind, findings: [{ ruleId, message: "Synthetic policy outcome" }] }),
        injectStateProbes: sanitizer.injectStateProbes.bind(sanitizer),
      }),
    })
    expect(await worker.start()).toMatchObject({
      kind: "committed", state: "completed", verdict: { validity: "unverified", verificationStatus: "UNVERIFIED" },
    })
    expect(worker.verification.singleShotCalls).toHaveLength(0)
    expect(worker.gateway.callCount).toBe(0)
    expect((await world.events("stage.finished")).at(-1)?.payload).toMatchObject({
      stage: "sanitizer", outcome: "rejected", reasonCode,
    })
  })

  test("verification failure is unverified: an exit code alone is not evidence of invalidity", async () => {
    const world = createWorld()
    const telemetry = { outcome: "infrastructure_failed", permissionDecision: "allowed", outputBytes: 24,
      preparationMs: 1, processMs: 2, cleanupMs: 1, totalMs: 4 } as const
    const w = world.worker({ verification: { outcome: "infrastructure_failed", exitCode: 1,
      trace: "[FAIL] testExploit() reverted", durationMs: 4, telemetry } })
    const result = await w.start()
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { reasonCode: "EXECUTION_FAILED", validity: "unverified", verificationStatus: "UNVERIFIED" } })
    expect(w.gateway.callCount).toBe(0)
    const [verificationFinished] = (await world.events("stage.finished")).filter(
      (event) => event.payload.stage === "verification",
    )
    expect(verificationFinished.payload).toMatchObject({ outcome: "rejected", reasonCode: "EXECUTION_FAILED", verification: telemetry })
  })

  test.each(["setup_failed", "timed_out"] as const)("verification %s outcome is unverified", async (outcome) => {
    const world = createWorld()
    const w = world.worker({ verification: { outcome, exitCode: 1, trace: "", durationMs: 4 } })
    expect(await w.start()).toMatchObject({ kind: "committed", state: "completed", verdict: { reasonCode: "EXECUTION_FAILED", validity: "unverified", verificationStatus: "UNVERIFIED" } })
  })

  test("a thrown verification error ends unverified instead of interrupting the worker", async () => {
    const world = createWorld()
    const w = world.worker({ wrapVerification: (verification) => ({
      runSingleShot: async () => { throw new Error("verification unavailable") },
      runStateProbe: (input, signal) => verification.runStateProbe(input, signal),
    }) })
    expect(await w.start()).toMatchObject({ kind: "committed", state: "completed", verdict: { reasonCode: "EXECUTION_FAILED", validity: "unverified", verificationStatus: "UNVERIFIED" } })
  })

  test.each(["assertion_failed", "setup_failed", "timed_out"] as const)(
    "with continueAfterPocFailure a %s PoC becomes evidence and the model still judges", async (outcome) => {
      const world = createWorld()
      const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
      const trace = `Foundry ran the submitted PoC Test.testExploit in test/Exploit.t.sol: ${outcome}. Forge reason: revert`
      const w = world.worker({
        ingestion: { kind: "ok", pocCode: "contract Test {}", claim },
        verification: { outcome, exitCode: 1, trace, durationMs: 4 },
        script: [textResponse("acknowledged"), textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'), textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'), verdictText],
      })
      const result = await w.start("worker-a", runInput({ continueAfterPocFailure: true }))
      expect(result).toMatchObject({ kind: "committed", state: "completed" })
      expect(result.kind === "committed" && result.verdict?.reasonCode).not.toBe("EXECUTION_FAILED")
      expect(w.gateway.callCount).toBeGreaterThan(0)
      expect(JSON.stringify(w.gateway.calls[0])).toContain(`${outcome}. Forge reason: revert`)
      expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ continueAfterPocFailure: true })
    })

  test("with continueAfterPocFailure a run whose PoC never ran still ends unverified", async () => {
    const world = createWorld()
    const w = world.worker({ verification: { outcome: "unavailable", exitCode: -1, trace: "", durationMs: 0 } })
    expect(await w.start("worker-a", runInput({ continueAfterPocFailure: true }))).toMatchObject({
      kind: "committed", state: "completed", verdict: { reasonCode: "EXECUTION_FAILED", validity: "unverified" },
    })
    expect(w.gateway.callCount).toBe(0)
  })

  test("an assertion failure without validated claim evidence remains unverified", async () => {
    const world = createWorld()
    const w = world.worker({ verification: { outcome: "assertion_failed", exitCode: 1, trace: "[FAIL] testExploit()", durationMs: 4 } })
    expect(await w.start()).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", verificationStatus: "UNVERIFIED" } })
  })
})

describe("JudgeRunner: reasoning loop", () => {
  test("Tier 2 probe dispatch and result are committed with terminal outcome via CAS", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "totalSupply changes", claimedState: "totalSupply" }
    const w = world.worker({
      ingestion: { kind: "ok", pocCode: "contract Test {}", claim },
      sanitizerResult: { kind: "ok", stitchedTestFile: "contract Test {}", hasSubmitterAssertions: false, antiCheatReport: { rulesChecked: [], findings: [] } },
      stateProbe: { outcome: "passed", exitCode: 0, trace: "probe completed", stateDeltas: [{ variable: "totalSupply", before: "1", after: "2" }] },
      script: [
        textResponse("acknowledged"),
        textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'),
        textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'),
        textResponse("Bidirectional consensus: disputed"),
        toolCallResponse([{ id: "probe-1", name: "run_state_probe", arguments: { stateVariables: ["totalSupply"] } }]),
        textResponse(JSON.stringify({ validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED", confidence: "LOW", summary: "The probe does not resolve the claim.", reasoning: "The measured total supply changed, but the available evidence does not connect that change to the claimed unauthorized impact.", citesEvidence: [] })),
      ],
    })
    const result = await w.start("worker-a", runInput({ maxProbeRuns: 1 }))
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED" } })
    expect(w.verification.stateProbeCalls).toHaveLength(1)
    expect(w.sanitizer.probeCalls).toHaveLength(1)
    expect((await world.events("tool.requested")).some((event) => event.payload.toolName === "run_state_probe")).toBe(true)
    expect(await world.state()).toBe("completed")
    await expectContiguous(world)
  })

  test("disputed witness typed evidence can resolve through normative snapshot citation synthesis", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "external call before balance update", attackScenario: "re-enter withdraw", callerAssumptions: [], claimedImpact: "attacker balance exceeds deposit", claimedState: "balanceOf(attacker) grows" }
    const w = world.worker({
      ingestion: { kind: "ok", pocCode: "contract Test {}", claim },
      sanitizerResult: { kind: "ok", stitchedTestFile: "contract Test {}", hasSubmitterAssertions: false, antiCheatReport: { rulesChecked: [], findings: [] } },
      stateProbe: { outcome: "passed", exitCode: 0, trace: "probe completed", stateDeltas: [{ variable: "balanceOf(attacker)", before: "0", after: "3 ether" }] },
      script: [
        textResponse("acknowledged"),
        textResponse('{"reachability":"incomplete","explanation":"The disputed payout magnitude requires measurement."}'),
        textResponse('{"reconstruction":"reconstructed","explanation":"The call ordering allows re-entry before the balance update."}'),
        textResponse("Bidirectional consensus: disputed"),
        toolCallResponse([{ id: "probe-valid", name: "run_state_probe", arguments: { stateVariables: ["balanceOf(attacker)"] } }]),
        textResponse(JSON.stringify({
          validity: "valid", verificationStatus: "PASS", reasonCode: "EXPLOIT_CONFIRMED", severity: "HIGH", confidence: "HIGH",
          summary: "The bounded witness measured the attacker balance growing during re-entry.",
          reasoning: "The exact targeted witness measured the attacker balance increasing from zero to three ether. The immutable source snapshot shows withdraw transfers to the caller before decrementing that caller's balance, permitting another withdrawal during the callback.",
          targetedCondition: "balanceOf(attacker)", observedBefore: "0", observedAfter: "3 ether",
          deltaExplanation: "The bounded probe measured a three-ether increase while the source performs the external transfer before reducing the caller balance, permitting repeated withdrawals.",
          citesEvidence: [{ filePath: "src/Vault.sol", startLine: 21, endLine: 25, explanation: "withdraw transfers before decrementing the caller balance" }],
        })),
      ],
    })
    const result = await w.start("worker-a", runInput({ maxProbeRuns: 1 }))
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "valid", verificationStatus: "PASS", citesEvidence: [{ filePath: "src/Vault.sol", startLine: 21, endLine: 25 }] } })
    expect(w.verification.stateProbeCalls).toHaveLength(1)
    expect((await world.events("tool.requested")).some((event) => event.payload.toolName === "run_state_probe")).toBe(true)
    expect(await world.state()).toBe("completed")
    await expectContiguous(world)
  })

  test("does not probe a target absent from the claim", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "external call before balance update", attackScenario: "re-enter withdraw", callerAssumptions: [], claimedImpact: "attacker balance exceeds deposit", claimedState: "balanceOf(attacker) grows" }
    const w = world.worker({
      ingestion: { kind: "ok", pocCode: "contract Test {}", claim },
      sanitizerResult: { kind: "ok", stitchedTestFile: "contract Test {}", hasSubmitterAssertions: false, antiCheatReport: { rulesChecked: [], findings: [] } },
      script: [textResponse("acknowledged"), textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'), textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'), textResponse("Bidirectional consensus: disputed"), toolCallResponse([{ id: "probe-unclaimed", name: "run_state_probe", arguments: { stateVariables: ["totalSupply"] } }]), textResponse('{"validity":"unverified","verificationStatus":"UNVERIFIED","reasonCode":"UNRESOLVED","confidence":"LOW","summary":"The claim remains unresolved.","reasoning":"The model requested a state expression that is absent from the claim, so no bounded witness was run.","citesEvidence":[]}')],
    })
    const result = await w.start()
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED" } })
    expect(w.verification.stateProbeCalls).toHaveLength(0)
    expect(w.sanitizer.probeCalls).toHaveLength(0)
  })

  test("narrative-only claims missing targets fail closed without ordinary verdict", async () => {
    const world = createWorld()
    const claim = { targetContracts: [], targetFunctions: [], rootCause: "", attackScenario: "", callerAssumptions: [], claimedImpact: "", claimedState: "" }
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [verdictText] })
    const result = await w.start()
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED" } })
    expect(w.gateway.callCount).toBe(0)
  })

  test("Task 3 inconclusive narrative claim commits UNVERIFIED through terminal CAS", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      textResponse("acknowledged"),
      textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'),
      textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'),
      textResponse('{"validity":"unverified","verificationStatus":"UNVERIFIED","reasonCode":"UNRESOLVED","confidence":"LOW","summary":"The disputed claim remains unresolved by the bounded evidence.","reasoning":"The available source and exploration do not establish reachability or reconstruct the claimed impact, so no semantic conclusion is supported.","citesEvidence":[]}'),
    ] })
    const result = await w.start()
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED" } })
    expect(await world.events("run.completed")).toHaveLength(1)
    expect(await world.state()).toBe("completed")
    await expectContiguous(world)
  })

  test("continues judging a valid candidate claim the ingestion mapped onto the snapshot", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      textResponse("acknowledged"),
      textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'),
      textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'),
      textResponse('{"validity":"unverified","verificationStatus":"UNVERIFIED","reasonCode":"UNRESOLVED","confidence":"LOW","summary":"The claim remains unresolved.","reasoning":"Neither direction established the claim.","citesEvidence":[]}'),
    ] })
    const result = await w.start()
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", reasonCode: "UNRESOLVED" } })
    // An inconclusive consensus with no witness available is decided without a fourth, wasted provider call.
    expect(w.gateway.callCount).toBe(3)
  })

  test("every provider.attempted event is mirrored into model_attempts", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      textResponse("acknowledged"),
      textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'),
      textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'),
      textResponse('{"validity":"unverified","verificationStatus":"UNVERIFIED","reasonCode":"UNRESOLVED","confidence":"LOW","summary":"The claim remains unresolved.","reasoning":"Neither direction established the claim.","citesEvidence":[]}'),
    ] })
    await w.start()
    const attempted = (await world.events("provider.attempted")).map((event) => EventPayloadSchemas["provider.attempted"].parse(event.payload))
    const rows = await world.store.inner.loadModelAttempts(RunId)
    expect(attempted.length).toBeGreaterThan(0)
    expect(rows.map((row) => [row.stepIndex, row.attemptPurpose, row.attemptNumber, row.totalTokens])).toEqual(
      attempted.map((attempt) => [attempt.stepIndex, attempt.purpose, attempt.attemptIndex, attempt.usage?.totalTokens ?? 0]),
    )
  })

  test("a blocking consensus goes to the verdict step, where an unverified answer stands", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      textResponse("acknowledged"),
      textResponse('{"reachability":"blocked","explanation":"guard"}'),
      textResponse('{"reconstruction":"blocked","explanation":"sink unreachable"}'),
      textResponse('{"validity":"unverified","verificationStatus":"UNVERIFIED","reasonCode":"UNRESOLVED","confidence":"LOW","summary":"The claim remains unresolved by incomplete evidence.","reasoning":"Both model directions report a blocker, but no cited check proves a guard blocks the claim.","citesEvidence":[]}'),
    ] })
    const result = await w.start()
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED" } })
    // The model is asked for the guard rather than the run being settled before the verdict step.
    expect(w.gateway.callCount).toBe(4)
    expect(await world.events("run.completed")).toHaveLength(1)
    expect(await world.state()).toBe("completed")
    await expectContiguous(world)
  })

  test("agreeing directions and a resolved citation conclude valid, and narrative-only never runs a witness", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      textResponse("acknowledged"),
      textResponse('{"reachability":"reachable","explanation":"entry reaches target"}'),
      textResponse('{"reconstruction":"reconstructed","explanation":"impact follows"}'),
      textResponse('{"validity":"valid","verificationStatus":"PASS","reasonCode":"EXPLOIT_CONFIRMED","severity":"HIGH","confidence":"HIGH","summary":"Withdraw permits an attacker to drain funds.","reasoning":"The cited source lines resolve and show the state update after the call.","citesEvidence":[{"filePath":"src/Vault.sol","startLine":10,"endLine":20,"explanation":"state update after call"}]}'),
    ] })
    const result = await w.start("worker-a", runInput({ enablePocExecution: true }))
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "valid", verificationStatus: "PASS" } })
    expect(w.sanitizer.sanitizeCalls).toHaveLength(0)
    expect(w.verification.singleShotCalls).toHaveLength(0)
  })

  test("structured output: directions and verdict arrive through submission tools that are never dispatched", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const submit = (id: string, name: string, args: Record<string, unknown>) => toolCallResponse([{ id, name, arguments: args }])
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      submit("s-1", "submit_verification", { reachability: "reachable", explanation: "entry reaches target" }),
      submit("s-2", "submit_verification", { reconstruction: "reconstructed", explanation: "impact follows" }),
      submit("s-3", "submit_verdict", validVerdict),
    ] })
    const result = await w.start("worker-a", runInput({ enableStructuredOutput: true }))

    // Both directions agree and the verdict cites resolved source, so the TV4 rules accept it.
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "valid", verificationStatus: "PASS" } })
    expect(w.gateway.callCount).toBe(3)
    expect(w.gateway.calls.every((call) => call.toolChoice === "required")).toBe(true)
    // The forward direction is offered its own submission only; the verdict phase gets submit_verdict.
    expect(w.gateway.calls[0].tools?.map((tool) => tool.name)).toContain("submit_verification")
    expect(w.gateway.calls[0].tools?.map((tool) => tool.name)).not.toContain("submit_verdict")
    expect(w.gateway.calls[2].tools?.map((tool) => tool.name)).toContain("submit_verdict")
    expect(await world.events("tool.requested")).toHaveLength(0)
    const [started] = await world.events("run.started")
    expect(started.payload.snapshot).toMatchObject({ enableStructuredOutput: true })
    expect((started.payload.snapshot as { structuredOutputPromptDigest?: string }).structuredOutputPromptDigest).toStartWith("sha256:")
  })

  test("structured output off by default: no submission tools and the snapshot records false", async () => {
    const world = createWorld()
    const w = world.worker({ script: [verdictText] })
    await w.start()
    expect(w.gateway.calls[0].tools?.some((tool) => tool.name.startsWith("submit_"))).toBe(false)
    expect(w.gateway.calls[0].toolChoice).toBeUndefined()
    const [started] = await world.events("run.started")
    expect(started.payload.snapshot).toMatchObject({ enableStructuredOutput: false })
  })

  test("bidirectional verification off: the claim goes straight to the verdict and the snapshot records the flag", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [verdictText] })
    const result = await w.start("worker-a", runInput({ enableBidirectionalVerification: false }))
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified" } })
    expect(w.gateway.callCount).toBe(1)
    expect(w.gateway.calls[0].items.some((item) => item.content.startsWith("Verification direction:"))).toBe(false)
    const [started] = await world.events("run.started")
    expect(started.payload.snapshot).toMatchObject({ enableBidirectionalVerification: false })
    expect(started.payload.snapshot).not.toHaveProperty("verificationPromptDigest")
  })

  test("narrative-only report reaches semantic verification without PoC sanitation", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "balance reduced" }
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [verdictText] })
    await w.start()
    expect(w.gateway.callCount).toBeGreaterThan(0)
    expect(w.sanitizer.sanitizeCalls).toHaveLength(0)
    expect(w.gateway.calls[0].items.some((item) => item.content.includes("Claim decomposition"))).toBe(true)
  })

  test("each step hands the context engine the real prompt counts of the steps before it", async () => {
    const world = createWorld()
    const withPrompt = (entry: ReturnType<typeof readVault>, promptTokens: number) => ({ ...entry, usage: usageOf(promptTokens, 5, 0) })
    const w = world.worker({ script: [withPrompt(readVault("call-1", 1, 5), 1_000), withPrompt(readVault("call-2", 6, 9), 1_400), verdictText] })
    await w.start()
    const observed = w.engine.prepareCalls.map((call) => call.observedPrompts)
    expect(observed.slice(0, 3)).toEqual([[], [{ stepIndex: 1, promptTokens: 1_000 }], [{ stepIndex: 1, promptTokens: 1_000 }, { stepIndex: 2, promptTokens: 1_400 }]])
  })

  test("multi-step run: two tool steps then a verdict completes with three provider attempts", async () => {
    const world = createWorld()
    const w = world.worker({ script: [readVault("call-1", 1, 5), readVault("call-2", 10, 20), verdictText] })
    const result = await w.start()

    expect(result).toMatchObject({ kind: "committed", state: "completed", lastStepIndex: 3 })
    if (result.kind !== "committed") throw new Error("expected a committed run")
    expect(JudgeVerdictSchema.safeParse(result.verdict).success).toBe(true)
    expect(await world.events("provider.attempted")).toHaveLength(3)
    expect(await world.state()).toBe("completed")
    await expectContiguous(world)
    // Every item the model saw was persisted as context.item_added.
    const persisted = new Set(
      (await world.events("context.item_added")).map(
        (event) => EventPayloadSchemas["context.item_added"].parse(event.payload).item.id,
      ),
    )
    expect(w.gateway.calls[2].items.every((item) => persisted.has(item.id))).toBe(true)
  })

  test("max steps: a model that never concludes ends budget_exhausted(max_steps)", async () => {
    const world = createWorld()
    const w = world.worker({ script: [readVault("call-1", 1, 5), readVault("call-2", 6, 9)] })
    const result = await w.start("worker-a", runInput({ limits: { ...limits, maxSteps: 2 } }))
    expect(result).toMatchObject({ kind: "committed", state: "budget_exhausted", terminalReason: "max_steps" })
    expect(w.gateway.callCount).toBe(2)
    expect(w.registry.calls).toHaveLength(0)
  })

  test("no progress: the third identical tool call ends budget_exhausted(no_progress)", async () => {
    const world = createWorld()
    const w = world.worker({
      script: [readVault("call-1", 1, 5), readVault("call-2", 1, 5), readVault("call-3", 1, 5), verdictText],
    })
    const result = await w.start()
    expect(result).toMatchObject({ kind: "committed", state: "budget_exhausted", terminalReason: "no_progress" })
    expect(w.gateway.callCount).toBe(3)
    const [exhausted] = await world.events("run.budget_exhausted")
    expect(exhausted.payload).toEqual({ reason: "no_progress", observedLimits: ["no_progress"] })
  })

  test("noProgressForcesAnswer on: the first streak gets one answer step without tools, a second streak ends the run", async () => {
    const world = createWorld()
    const w = world.worker({
      script: [readVault("call-1", 1, 5), readVault("call-2", 1, 5), readVault("call-3", 1, 5), verdictText],
    })
    const result = await w.start("worker-a", runInput({ noProgressForcesAnswer: "on" }))
    expect(result).toMatchObject({ kind: "committed", state: "completed" })
    expect(w.gateway.callCount).toBe(4)
    expect(w.registry.calls).toHaveLength(3)
    const [started] = await world.events("run.started")
    expect(started.payload.snapshot).toMatchObject({ noProgressForcesAnswer: "on" })
    const steps = (await world.events("step.started")).map((event) => (event.payload as { toolsDisabled: boolean }).toolsDisabled)
    expect(steps[3]).toBe(true)
  })

  test("noProgressForcesAnswer on: a model that keeps repeating after the answer step still ends budget_exhausted(no_progress)", async () => {
    const world = createWorld()
    const w = world.worker({ script: Array.from({ length: 8 }, (_, index) => readVault(`call-${index}`, 1, 5)) })
    const result = await w.start("worker-a", runInput({ noProgressForcesAnswer: "on" }))
    expect(result).toMatchObject({ kind: "committed", state: "budget_exhausted", terminalReason: "no_progress" })
    expect(w.gateway.callCount).toBe(6)
    expect(w.registry.calls).toHaveLength(5)
  })
})

describe("JudgeRunner: compaction", () => {
  const summarizeUnpinned = (input: { items: ContextItem[] }) => ({
    status: "needs_compaction" as const,
    summaryPrompt: "Summarize the investigation so far.",
    itemsToSummarize: input.items.filter((item) => !item.isPinned),
  })

  /** Step 1 calls a tool; step 2 first compacts (one summary attempt), then gives the verdict. */
  const runCompacted = async () => {
    const world = createWorld()
    const engine = new ScriptedContextEngine([
      (input) => ({ status: "ready", preparedItems: input.items }),
      summarizeUnpinned,
    ])
    const summary = textResponse("Step 1 read Vault.sol lines 1-5: withdraw sends ether first.", {
      usage: usageOf(50, 10, 0.005),
    })
    const w = world.worker({ engine, script: [readVault("call-1", 1, 5), summary, verdictText] })
    return { world, w, result: await w.start() }
  }

  test("the summary takes the turn of the oldest item it replaces, not the previous step's turn", async () => {
    const world = createWorld()
    const engine = new ScriptedContextEngine([
      (input) => ({ status: "ready", preparedItems: input.items }),
      (input) => ({ status: "ready", preparedItems: input.items }),
      summarizeUnpinned,
    ])
    const summary = textResponse("Steps 1-2 read Vault.sol.", { usage: usageOf(50, 10, 0.005) })
    const w = world.worker({ engine, script: [readVault("call-1", 1, 5), readVault("call-2", 6, 9), summary, verdictText] })
    expect(await w.start()).toMatchObject({ kind: "committed", state: "completed" })
    const [compacted] = await world.events("context.compacted")
    const { replacedItemIds, summaryItem } = EventPayloadSchemas["context.compacted"].parse(compacted!.payload)
    const added = (await world.events("context.item_added")).map((event) => EventPayloadSchemas["context.item_added"].parse(event.payload).item)
    const turns = added.filter((item) => replacedItemIds.includes(item.id)).map((item) => item.turn)
    // Compaction runs before step 3, so the previous step's turn is 2; the oldest replaced item is older.
    expect(Math.min(...turns)).toBeLessThan(2)
    expect(summaryItem.turn).toBe(Math.min(...turns))
  })

  test("compaction succeeds: context.compacted persisted, its attempt counted in the totals, run continues", async () => {
    const { world, w, result } = await runCompacted()

    expect(result).toMatchObject({ kind: "committed", state: "completed" })
    expect(await world.events("context.compacted")).toHaveLength(1)
    expect(w.gateway.calls[1].toolsDisabled).toBe(true)
    // The summary request is one plain-text transcript, with no tool-call structure to pair up.
    expect(w.gateway.calls[1].items.map((item) => item.type)).toEqual(["harness_instruction"])
    expect(w.gateway.calls[1].items[0]!.content).toStartWith("Summarize the investigation so far.\n\n--- ")
    expect(w.gateway.calls[1].items[0]!.content).toContain("--- tool_result read_file")
    expect(w.gateway.calls[2].items.some((item) => item.type === "compaction_summary")).toBe(true)
    expect(w.gateway.calls[2].items.some((item) => item.type === "tool_result")).toBe(false)
    const attempts = (await world.events("provider.attempted")).map((event) => event.payload)
    const tokens = attempts.reduce((sum, payload) => sum + (payload.usage as { totalTokens: number }).totalTokens, 0)
    const cost = attempts.reduce((sum, payload) => sum + Number(payload.costUsd), 0)
    expect(result.usage.totalTokens).toBe(120 + 60 + 100)
    expect(tokens).toBe(result.usage.totalTokens)
    expect(cost).toBeCloseTo(result.usage.costUsd, 10)
  })

  test("attempt identity: compaction and reasoning attempts of one step have distinct (step, purpose, attempt)", async () => {
    const { world, result } = await runCompacted()
    const attempts = (await world.events("provider.attempted")).map((event) =>
      EventPayloadSchemas["provider.attempted"].parse(event.payload),
    )
    const identities = attempts.map((attempt) => `${attempt.stepIndex}/${attempt.purpose}/${attempt.attemptIndex}`)
    expect(identities).toEqual(["1/reasoning/1", "2/compaction/1", "2/reasoning/1"])
    expect(attempts.reduce((sum, attempt) => sum + (attempt.usage?.totalTokens ?? 0), 0)).toBe(result.usage.totalTokens)
  })

  test("compaction disabled: budget_exhausted(context_budget) and no summary attempt", async () => {
    const world = createWorld()
    const off: ContextPolicy = { ...policy, flags: { ...policy.flags, enableLlmCompaction: false } }
    const w = world.worker({ engine: new ScriptedContextEngine([summarizeUnpinned]), script: [verdictText] })
    const result = await w.start("worker-a", runInput({ policy: off, flags: { ...flags, enableLlmCompaction: false } }))
    expect(result).toMatchObject({ kind: "committed", state: "budget_exhausted", terminalReason: "context_budget" })
    expect(w.gateway.callCount).toBe(0)
    expect(await world.events("context.compacted")).toHaveLength(0)
  })
})

describe("JudgeRunner: step budgets", () => {
  test("each direction is forced to answer at its budget, so a model that keeps reading still reaches a verdict", async () => {
    const world = createWorld()
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "" }
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      readVault("f-1", 1, 5),
      // The forward budget of 2 forces step 2 on; reads there are refused and asked again until the two repairs are
      // spent, then the direction is incomplete.
      readVault("f-2", 6, 10),
      readVault("f-3", 6, 10),
      readVault("f-4", 6, 10),
      readVault("b-1", 11, 15),
      textResponse('{"reconstruction":"reconstructed","explanation":"impact follows"}'),
    ] })
    const result = await w.start("worker-a", runInput({ verificationStepBudget: 2 }))
    const forcedToSubmit = (call: (typeof w.gateway.calls)[number]) =>
      call.toolChoice === "required" && call.tools?.map((tool) => tool.name).join() === "submit_verification"
    expect(w.gateway.calls.map(forcedToSubmit)).toEqual([false, true, true, true, false, true])
    expect((await world.events("tool.failed")).length).toBe(2)
    // incomplete + reconstructed is disputed; without a witness it is settled before a seventh provider call.
    expect(result).toMatchObject({ kind: "committed", state: "completed", lastStepIndex: 7, verdict: { validity: "unverified", reasonCode: "UNRESOLVED" } })
    expect(w.gateway.callCount).toBe(6)
    const [started] = await world.events("run.started")
    expect(started.payload.snapshot).toMatchObject({ verificationStepBudget: 2 })
  })
})

describe("JudgeRunner: TV4 conclusion rules", () => {
  const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "fund loss", claimedState: "" }
  const agreedValid = [
    textResponse('{"reachability":"reachable","explanation":"withdraw is external and unguarded"}'),
    textResponse('{"reconstruction":"reconstructed","explanation":"balance written after the call"}'),
    verdictText,
  ]

  test("an agreed-valid claim with resolved citations is concluded valid, and the snapshot records the rules", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: agreedValid })
    const result = await w.start("worker-a", runInput())
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "valid", verificationStatus: "PASS" } })
    const [started] = await world.events("run.started")
    expect(started.payload.snapshot).toMatchObject({ enableStaticVerdicts: true })
    expect((await world.events("run.completed"))[0].payload).toMatchObject({
      verdictBasis: "static", verdict: { validity: "valid", verificationStatus: "PASS" },
    })
  })

  test("an agreed-invalid claim asks the model for the guard, and a rejection citing no guard is withheld", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      textResponse('{"reachability":"blocked","explanation":"guarded"}'),
      textResponse('{"reconstruction":"blocked","explanation":"guarded"}'),
      textResponse(JSON.stringify({ ...invalidVerdict, citesEvidence: [{ filePath: "src/Vault.sol", startLine: 3, endLine: 3, explanation: "the guard" }] })),
    ] })
    const result = await w.start("worker-a", runInput())
    expect(w.gateway.callCount).toBe(3)
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", summary: "No blocking guard was confirmed in the cited source." } })
  })

  test("checks off: v2 prompts, the flags recorded off and the valid verdict unchanged", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: agreedValid })
    const result = await w.start("worker-a", runInput())
    expect(result).toMatchObject({ verdict: { validity: "valid", severity: "HIGH" } })
    expect(w.gateway.calls[0].items.some((item) => item.content.includes("trustedMisuse"))).toBe(false)
    expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ trustCheck: "off", impactCheck: "off" })
  })

  test("impactCheck on: a Low impact from the backward direction makes the valid claim invalid IMPACT_OVERSTATED", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      textResponse('{"reachability":"reachable","trustedMisuse":"no","explanation":"withdraw is external and unguarded"}'),
      textResponse('{"reconstruction":"reconstructed","trustedMisuse":"no","actualImpact":"lower","actualSeverity":"LOW","explanation":"the user only needs an extra transaction"}'),
      verdictText,
    ] })
    const result = await w.start("worker-a", runInput({ impactCheck: "on" }))
    expect(result).toMatchObject({ verdict: { validity: "invalid", verificationStatus: "FAIL", reasonCode: "IMPACT_OVERSTATED" } })
    expect(w.gateway.calls[0].items.some((item) => item.content.includes("trustedMisuse"))).toBe(true)
    expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ trustCheck: "off", impactCheck: "on" })
  })

  test("trustCheck on: both directions need a trusted role, and without a cited role check the result is unresolved", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      textResponse('{"reachability":"reachable","trustedMisuse":"yes","explanation":"needs the owner to register a malicious vault"}'),
      textResponse('{"reconstruction":"reconstructed","trustedMisuse":"yes","explanation":"needs the owner to register a malicious vault"}'),
      verdictText,
    ] })
    const result = await w.start("worker-a", runInput({ trustCheck: "on" }))
    expect(result).toMatchObject({ verdict: { validity: "unverified", summary: "No role check was confirmed in the cited source." } })
  })

  const intended = (source: string) => [
    textResponse(`{"reachability":"reachable","trustedMisuse":"no","intendedBehavior":"yes","intendedBehaviorSource":"${source}","explanation":"the comment states it is intended"}`),
    textResponse(`{"reconstruction":"blocked","trustedMisuse":"no","intendedBehavior":"yes","intendedBehaviorSource":"${source}","explanation":"the comment states it is intended"}`),
    verdictText,
  ]

  test("intentCheck on: both directions cite resolvable documentation of intent, so the claim is invalid INTENDED_BEHAVIOR", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: intended("src/Vault.sol:1-2") })
    const result = await w.start("worker-a", runInput({ intentCheck: "on" }))
    expect(w.gateway.callCount).toBe(2)
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: {
      validity: "invalid", verificationStatus: "FAIL", reasonCode: "INTENDED_BEHAVIOR",
      citesEvidence: [{ filePath: "src/Vault.sol", startLine: 1, endLine: 2 }, { filePath: "src/Vault.sol", startLine: 1, endLine: 2 }],
    } })
    expect(w.gateway.calls[0].items.some((item) => item.content.includes("intendedBehavior"))).toBe(true)
    expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ intentCheck: "on", trustUnclearBlocksValid: "off", missingFunctionClaims: "off" })
  })

  test("intentCheck on: an agreed-invalid claim both directions document as intended is invalid INTENDED_BEHAVIOR without a guard", async () => {
    const world = createWorld()
    const blocked = (source: string) => [
      textResponse(`{"reachability":"blocked","trustedMisuse":"no","intendedBehavior":"yes","intendedBehaviorSource":"${source}","explanation":"documented as intended"}`),
      textResponse(`{"reconstruction":"blocked","trustedMisuse":"no","intendedBehavior":"yes","intendedBehaviorSource":"${source}","explanation":"documented as intended"}`),
      textResponse(JSON.stringify({ ...invalidVerdict, citesEvidence: [{ filePath: "src/Vault.sol", startLine: 3, endLine: 3, explanation: "no guard" }] })),
    ]
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: blocked("src/Vault.sol:1-2") })
    expect(await w.start("worker-a", runInput({ intentCheck: "on" }))).toMatchObject({ verdict: { validity: "invalid", reasonCode: "INTENDED_BEHAVIOR" } })
    expect(w.gateway.callCount).toBe(2)
    // Off, the same agreed-invalid claim still needs a cited guard, as before.
    const off = createWorld().worker({ ingestion: { kind: "narrative_only", claim }, script: blocked("src/Vault.sol:1-2") })
    expect(await off.start("worker-a", runInput())).toMatchObject({ verdict: { validity: "unverified" } })
  })

  test("intentCheck on with a citation the snapshot cannot resolve: the intent rule is skipped", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: intended("src/Vault.sol:900-901") })
    const result = await w.start("worker-a", runInput({ intentCheck: "on" }))
    expect(result).toMatchObject({ kind: "committed", verdict: { validity: "unverified" } })
    expect((result as { verdict?: { reasonCode?: string } }).verdict?.reasonCode).not.toBe("INTENDED_BEHAVIOR")
  })

  test("intentCheck off: the same replies never give INTENDED_BEHAVIOR and the flags are recorded off", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: intended("src/Vault.sol:1-2") })
    const result = await w.start("worker-a", runInput())
    expect(result).toMatchObject({ kind: "committed", verdict: { validity: "unverified" } })
    expect(w.gateway.calls[0].items.some((item) => item.content.includes("intendedBehavior"))).toBe(false)
    expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ intentCheck: "off", trustUnclearBlocksValid: "off", missingFunctionClaims: "off" })
  })

  test("intentSourceNamesTarget on: cited lines naming no claim target turn intended into unclear, so the intent rule is skipped", async () => {
    const pool = { ...claim, targetContracts: ["Pool"], targetFunctions: ["swap"] }
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim: pool }, script: intended("src/Vault.sol:1-2") })
    const result = await w.start("worker-a", runInput({ intentCheck: "on", intentSourceNamesTarget: "on" }))
    expect((result as { verdict?: { reasonCode?: string } }).verdict?.reasonCode).not.toBe("INTENDED_BEHAVIOR")
    expect(w.gateway.calls[1].items.some((item) => item.content.includes('"intendedBehavior":"unclear"'))).toBe(true)
    expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ intentSourceNamesTarget: "on", directionRepairHint: "off" })
    // Lines that name the target (Vault) still count.
    const named = createWorld().worker({ ingestion: { kind: "narrative_only", claim }, script: intended("src/Vault.sol:1-2") })
    expect(await named.start("worker-a", runInput({ intentCheck: "on", intentSourceNamesTarget: "on" }))).toMatchObject({ verdict: { reasonCode: "INTENDED_BEHAVIOR" } })
  })

  test("intentDocsOnly on: intent cited from code becomes unclear; off, the intent rule applies as before", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: intended("src/Vault.sol:1-2") })
    const result = await w.start("worker-a", runInput({ intentCheck: "on", intentDocsOnly: "on" }))
    expect((result as { verdict?: { reasonCode?: string } }).verdict?.reasonCode).not.toBe("INTENDED_BEHAVIOR")
    expect(w.gateway.calls[1].items.some((item) => item.content.includes('"intendedBehavior":"unclear"'))).toBe(true)
    expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ intentDocsOnly: "on" })
    const off = createWorld().worker({ ingestion: { kind: "narrative_only", claim }, script: intended("src/Vault.sol:1-2") })
    expect(await off.start("worker-a", runInput({ intentCheck: "on" }))).toMatchObject({ verdict: { reasonCode: "INTENDED_BEHAVIOR" } })
  })

  test("directionRepairHint on: a verdict given for a direction gets the shape repair; off, the plain one", async () => {
    const script = [verdictText, ...agreedValid]
    const on = createWorld().worker({ ingestion: { kind: "narrative_only", claim }, script })
    await on.start("worker-a", runInput({ directionRepairHint: "on" }))
    const repairOn = on.gateway.calls[1].items.map((item) => item.content).join("\n")
    expect(repairOn).toContain("This step records only the forward direction result, not the verdict")
    const off = createWorld().worker({ ingestion: { kind: "narrative_only", claim }, script })
    await off.start("worker-a", runInput())
    const repairOff = off.gateway.calls[1].items.map((item) => item.content).join("\n")
    expect(repairOff).toContain("Return only JSON with the required reachability and explanation fields for the forward direction.")
    expect(repairOff).not.toContain("not the verdict")
  })

  test("trustUnclearBlocksValid on: an unclear trust answer stops an agreed-valid claim from being concluded valid", async () => {
    const world = createWorld()
    const w = world.worker({ ingestion: { kind: "narrative_only", claim }, script: [
      textResponse('{"reachability":"reachable","trustedMisuse":"unclear","explanation":"withdraw is external and unguarded"}'),
      textResponse('{"reconstruction":"reconstructed","trustedMisuse":"no","explanation":"balance written after the call"}'),
      verdictText,
    ] })
    const result = await w.start("worker-a", runInput({ trustCheck: "on", trustUnclearBlocksValid: "on" }))
    expect(result).toMatchObject({ kind: "committed", verdict: { validity: "unverified" } })
  })
})

describe("JudgeRunner: reviewed fixture evidence", () => {
  const fixture = {
    fixtureId: "reviewed-value", claimId: finding.findingId, snapshotId: "snap-1",
    suite: "ReviewedTest", test: "testValue", testFile: "synthetic fixture test",
  }
  const profile: LocalExecutionProfile = {
    version: 1, backend: "host", platform: "linux", architecture: "arm64",
    policyDigest: textDigest("policy"), toolchainDigest: textDigest("tools"), snapshotDigest: textDigest("snapshot"),
    testDigest: textDigest(fixture.testFile), timeoutMs: 1000, maxOutputBytes: 1024,
  }
  const evidence: RuntimeEvidence = {
    version: 1, source: "reviewed_foundry", fixtureId: fixture.fixtureId, claimId: fixture.claimId,
    snapshotId: fixture.snapshotId, profileDigest: digestOf(profile), suite: fixture.suite, test: fixture.test, outcome: "passed",
  }
  test.each([
    ["passed", evidence, "passed"],
    ["passed", { ...evidence, claimId: "wrong-claim" }, "setup_failed"],
    ["passed", { ...evidence, test: "testOther" }, "setup_failed"],
    ["passed", { ...evidence, profileDigest: textDigest("different-toolchain") }, "setup_failed"],
    ["passed", undefined, "setup_failed"],
    ["assertion_failed", { ...evidence, outcome: "assertion_failed" }, "assertion_failed"],
    ["timed_out", undefined, "timed_out"],
    ["infrastructure_failed", undefined, "infrastructure_failed"],
  ] as const)("binds runtime outcome %s to reviewed evidence, case %#", async (outcome, reported, expected) => {
    const world = createWorld()
    const worker = world.worker({
      reviewedFixture: fixture,
      wrapVerification: (scripted) => ({
        executionProfile: profile,
        runStateProbe: scripted.runStateProbe.bind(scripted),
        async runSingleShot(input) {
          expect(input).toMatchObject({ claimId: fixture.claimId, snapshotId: fixture.snapshotId, testFile: fixture.testFile })
          return {
            outcome, evidence: reported, exitCode: outcome === "passed" ? 0 : 1, trace: "", durationMs: 1,
            telemetry: { outcome, permissionDecision: "allowed", outputBytes: 0, preparationMs: 0, cleanupMs: 0, processMs: 1, totalMs: 1 },
          }
        },
      }),
    })
    expect(await worker.start()).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified" } })
    const stage = (await world.events("stage.finished"))[0].payload
    expect(stage.verification).toMatchObject({ outcome: expected })
    if (expected !== outcome) expect(stage.verification).toMatchObject({ evidenceReason: "binding_mismatch" })
    expect(stage.runtimeEvidence).toEqual(expected === "passed" || expected === "assertion_failed" ? reported : undefined)
    expect(worker.gateway.calls).toHaveLength(0)
  })

  test.each([undefined, "recorded-value"])("takeover does not rerun a fixture after verification began, probe %s", async (probeId) => {
    const world = createWorld({ leaseMs: 1_000 })
    let executions = 0
    const execute = async () => {
      executions++
      return { outcome: "unavailable" as const, exitCode: -1, trace: "", durationMs: 1 }
    }
    const worker = () => world.worker({
      reviewedFixture: { ...fixture, probeId },
      wrapVerification: (scripted) => ({
        executionProfile: profile,
        runStateProbe: scripted.runStateProbe.bind(scripted),
        runSingleShot: execute,
        runReviewedStateProbe: execute,
      }),
    })
    world.store.failWhen((event) => event.type === "run.completed", { sticky: true })
    expect((await worker().start("worker-a")).kind).toBe("error")
    world.store.heal()
    world.clock.advance(2_000)
    expect(await worker().start("worker-b")).toMatchObject({
      kind: "committed", state: "failed", terminalReason: "worker_interrupted",
    })
    expect(executions).toBe(1)
    expect(await world.events("stage.finished")).toHaveLength(1)
  })

  test("the reviewed state probe respects a zero budget", async () => {
    const world = createWorld()
    let executions = 0
    const worker = world.worker({
      reviewedFixture: { ...fixture, probeId: "recorded-value" },
      wrapVerification: (scripted) => ({
        executionProfile: profile,
        runStateProbe: scripted.runStateProbe.bind(scripted),
        runSingleShot: scripted.runSingleShot.bind(scripted),
        async runReviewedStateProbe() {
          executions++
          return { outcome: "unavailable", exitCode: -1, trace: "", durationMs: 0 }
        },
      }),
    })
    expect(await worker.start("worker-a", runInput({ maxProbeRuns: 0 }))).toMatchObject({
      kind: "committed", state: "completed", verdict: { validity: "unverified", reasonCode: "EXECUTION_FAILED" },
    })
    expect(executions).toBe(0)
    expect(worker.verification.singleShotCalls).toHaveLength(0)
    expect(await world.events("stage.finished")).toHaveLength(0)
  })

  test("withholds a passing result that carries a measurement for another probe", async () => {
    const world = createWorld()
    const worker = world.worker({
      reviewedFixture: { ...fixture, probeId: "recorded-value" },
      wrapVerification: (scripted) => ({
        executionProfile: profile,
        runStateProbe: scripted.runStateProbe.bind(scripted),
        runSingleShot: scripted.runSingleShot.bind(scripted),
        async runReviewedStateProbe(input) {
          expect(input).toMatchObject({ probeId: "recorded-value", claimId: fixture.claimId, snapshotId: fixture.snapshotId })
          return {
            outcome: "passed", exitCode: 0, trace: "", durationMs: 1,
            evidence: { ...evidence, stateMeasurement: { probeId: "wrong-measurement", valueType: "uint256", before: "0", after: "7" } },
            telemetry: { outcome: "passed", permissionDecision: "allowed", outputBytes: 0, preparationMs: 0, cleanupMs: 0, processMs: 1, totalMs: 1 },
          }
        },
      }),
    })
    await worker.start()
    const stage = (await world.events("stage.finished"))[0].payload
    expect(stage.verification).toMatchObject({ outcome: "setup_failed", evidenceReason: "binding_mismatch" })
    expect(stage.runtimeEvidence).toBeUndefined()
    expect(worker.verification.singleShotCalls).toHaveLength(0)
  })
})

describe("JudgeRunner: claim extraction", () => {
  const vault = "pragma solidity ^0.8.20;\ncontract Vault {\n    function withdraw() external {}\n}\n"
  const realIngestion = () =>
    new SnapshotIngestion({ source: new InMemorySnapshot({ snapshotId: "snap-1", files: { "src/Vault.sol": vault } }) })
  // A real-world report with no recognizable layout: no target, no labelled sections.
  const vague = "Withdrawals are broken: the vault pays out twice when a caller re-enters during the transfer."
  const extraction = (fields: Record<string, string | null>) => textResponse(JSON.stringify(fields), { usage: usageOf(40, 10, 0.004) })
  const stages = async (world: World) =>
    (await world.events()).filter((event) => event.type.startsWith("stage.finished")).map((event) => [event.payload.stage, event.payload.outcome, event.payload.reasonCode])

  test("off: missing claim fields end UNRESOLVED without a model call, naming what is missing", async () => {
    const world = createWorld()
    const w = world.worker({ ingestionPort: realIngestion() })
    const result = await w.start("worker-a", { ...runInput(), finding: { findingId: "finding-7", reportMarkdown: vague } })
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", reasonCode: "UNRESOLVED" } })
    if (result.kind === "committed") expect(result.verdict?.reasoning).toContain("the target function")
    expect(w.gateway.callCount).toBe(0)
    expect(await stages(world)).toEqual([["ingestion", "rejected", "CLAIM_INCOMPLETE"]])
  })

  test("on: the model locates verbatim fields, the snapshot confirms the target and judging continues", async () => {
    const world = createWorld()
    const canary = "sk-synthetic-extraction-canary-1234"
    const report = vague + "\n\nFixture marker " + canary
    const sanitized = vague + "\n\nFixture marker <redacted>"
    const w = world.worker({
      ingestionPort: realIngestion(),
      script: [
        extraction({ target: "Vault.withdraw", rootCause: "the vault pays out twice when a caller re-enters during the transfer", attackScenario: null, impact: "Withdrawals are broken", state: null }),
        textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'),
        textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'),
      ],
    })
    const result = await w.start("worker-a", { ...runInput({ enableClaimExtraction: true }), finding: { findingId: "finding-7", reportMarkdown: report } })

    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified" } })
    // Extraction and reasoning use the same sanitized report and extraction offers no tools.
    expect(w.gateway.calls[0]).toMatchObject({ toolsDisabled: true })
    expect(w.gateway.calls[0].items.some((item) => item.content.includes(`<report>\n${sanitized}\n</report>`))).toBe(true)
    expect(w.gateway.callCount).toBe(3)
    expect(w.gateway.calls[1].items.some((item) => item.content.includes('"targetFunctions":["withdraw"]'))).toBe(true)
    expect(w.gateway.calls[1].items.some((item) => item.type === "candidate_finding" && item.content === sanitized)).toBe(true)
    expect(JSON.stringify(w.gateway.calls)).not.toContain(canary)
    const attempts = await world.events("provider.attempted")
    expect(attempts[0].payload).toMatchObject({ purpose: "claim_extraction", stepIndex: 1 })
    expect(result.usage.costUsd).toBeGreaterThanOrEqual(0.004)
    expect(await stages(world)).toEqual([["ingestion", "rejected", "CLAIM_INCOMPLETE"], ["claim_extraction", "ok", undefined]])
    const [started] = await world.events("run.started")
    expect(started.payload.snapshot).toMatchObject({ enableClaimExtraction: true })
    expect((started.payload.snapshot as { claimExtractionPromptDigest?: string }).claimExtractionPromptDigest).toStartWith("sha256:")
  })

  test.each([
    ["the report states nothing more", { target: null, rootCause: null, attackScenario: null, impact: null, state: null }],
    ["paraphrases and an unknown target are not accepted", { target: "Vault.drain", rootCause: "Reentrancy in withdraw", attackScenario: null, impact: "Loss of funds", state: null }],
    ["a reply that is not JSON", null],
  ] as const)("on: truly unresolved when %s, after the allowed two calls", async (_name, fields) => {
    const world = createWorld()
    const reply = () => fields === null ? textResponse("I cannot find a target.") : extraction(fields)
    const w = world.worker({ ingestionPort: realIngestion(), script: [reply(), reply()] })
    const result = await w.start("worker-a", { ...runInput({ enableClaimExtraction: true }), finding: { findingId: "finding-7", reportMarkdown: vague } })
    expect(result).toMatchObject({ kind: "committed", state: "completed", verdict: { validity: "unverified", reasonCode: "UNRESOLVED" } })
    if (result.kind === "committed") expect(result.verdict?.reasoning).toContain("word for word")
    expect(w.gateway.callCount).toBe(2)
    expect(await stages(world)).toEqual([["ingestion", "rejected", "CLAIM_INCOMPLETE"], ["claim_extraction", "rejected", "INSUFFICIENT_REPORT"]])
    const finished = (await world.events("stage.finished")).find((event) => event.payload.stage === "claim_extraction")
    expect((finished?.payload.extractionReplies as Array<{ attempt: number }> | undefined)?.map((stored) => stored.attempt)).toEqual([1, 2])
    expect((await world.events("provider.attempted")).map((event) => event.payload.stepIndex)).toEqual([1, 2])
  })

  test("on: stored extraction replies are secret-filtered", async () => {
    const world = createWorld()
    const canary = "sk-synthetic-reply-canary-0123456789abcdef"
    const w = world.worker({ ingestionPort: realIngestion(), script: [textResponse(`no target ${canary}`)] })
    await w.start("worker-a", { ...runInput({ enableClaimExtraction: true, claimExtractionAttempts: 1 }), finding: { findingId: "finding-7", reportMarkdown: vague } })
    const finished = (await world.events("stage.finished")).find((event) => event.payload.stage === "claim_extraction")
    expect(JSON.stringify(finished?.payload)).not.toContain(canary)
    expect(JSON.stringify(finished?.payload)).toContain("no target")
  })

  describe("bare function name targets", () => {
    // Names only `withdraw()` (no contract), states a root cause and an impact.
    const bare = "## Payouts\nRoot cause: `withdraw()` pays out twice when a caller re-enters during the transfer.\nImpact: the vault loses funds.\n"
    const nothing = { target: null, rootCause: null, attackScenario: null, impact: null, state: null }
    const directions = [textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'), textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}')]
    const ingestionStage = async (world: World, stage: string) =>
      (await world.events("stage.finished")).find((event) => event.payload.stage === stage)?.payload

    test("first: the bare name decides before any extraction call", async () => {
      const world = createWorld()
      const w = world.worker({ ingestionPort: realIngestion(), script: [...directions] })
      await w.start("worker-a", { ...runInput({ enableClaimExtraction: true, bareNameTargets: "first" }), finding: { findingId: "finding-7", reportMarkdown: bare } })
      expect(await ingestionStage(world, "ingestion")).toMatchObject({ outcome: "ok", targetSource: "bare_name" })
      expect((await world.events("provider.attempted")).filter((event) => event.payload.purpose === "claim_extraction")).toHaveLength(0)
      expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ bareNameTargets: "first" })
    })

    test("fallback: the model is asked first and the bare name decides only after its last attempt", async () => {
      const world = createWorld()
      const w = world.worker({ ingestionPort: realIngestion(), script: [extraction(nothing), extraction(nothing), ...directions] })
      await w.start("worker-a", { ...runInput({ enableClaimExtraction: true, bareNameTargets: "fallback" }), finding: { findingId: "finding-7", reportMarkdown: bare } })
      expect(await ingestionStage(world, "ingestion")).toMatchObject({ outcome: "rejected", reasonCode: "CLAIM_INCOMPLETE" })
      expect(await ingestionStage(world, "claim_extraction")).toMatchObject({ outcome: "ok", targetSource: "bare_name" })
      expect((await world.events("provider.attempted")).filter((event) => event.payload.purpose === "claim_extraction")).toHaveLength(2)
    })

    test("fallback without claim extraction: the bare name decides at once", async () => {
      const world = createWorld()
      const w = world.worker({ ingestionPort: realIngestion(), script: [...directions] })
      await w.start("worker-a", { ...runInput({ bareNameTargets: "fallback" }), finding: { findingId: "finding-7", reportMarkdown: bare } })
      expect(await ingestionStage(world, "ingestion")).toMatchObject({ outcome: "ok", targetSource: "bare_name" })
    })

    test("off: a bare name never becomes the target", async () => {
      const world = createWorld()
      const w = world.worker({ ingestionPort: realIngestion() })
      const result = await w.start("worker-a", { ...runInput({ bareNameTargets: "off" }), finding: { findingId: "finding-7", reportMarkdown: bare } })
      expect(result).toMatchObject({ kind: "committed", verdict: { validity: "unverified", reasonCode: "UNRESOLVED" } })
      expect(w.gateway.callCount).toBe(0)
    })
  })

  test("on: claimExtractionAttempts 1 keeps the single call of older runs", async () => {
    const world = createWorld()
    const w = world.worker({ ingestionPort: realIngestion(), script: [textResponse("I cannot find a target.")] })
    await w.start("worker-a", { ...runInput({ enableClaimExtraction: true, claimExtractionAttempts: 1 }), finding: { findingId: "finding-7", reportMarkdown: vague } })
    expect(w.gateway.callCount).toBe(1)
    expect((await world.events("run.started"))[0].payload.snapshot).toMatchObject({ claimExtractionAttempts: 1 })
  })

  test("on: a reply cut off before its JSON is asked again and the second reply is used", async () => {
    const world = createWorld()
    const cut = { ...textResponse('{"target": "Vault.withd', { usage: usageOf(40, 2000, 0.004) }), finishReason: "length" as const }
    const w = world.worker({
      ingestionPort: realIngestion(),
      script: [
        cut,
        extraction({ target: "Vault.withdraw", rootCause: "the vault pays out twice when a caller re-enters during the transfer", attackScenario: null, impact: "Withdrawals are broken", state: null }),
        textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'),
        textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'),
      ],
    })
    await w.start("worker-a", { ...runInput({ enableClaimExtraction: true }), finding: { findingId: "finding-7", reportMarkdown: vague } })
    expect(await stages(world)).toEqual([["ingestion", "rejected", "CLAIM_INCOMPLETE"], ["claim_extraction", "ok", undefined]])
    const finished = (await world.events("stage.finished")).find((event) => event.payload.stage === "claim_extraction")
    expect(finished?.payload.extractionReplies).toMatchObject([{ attempt: 1, finishReason: "length" }, { attempt: 2, finishReason: "stop" }])
    expect(w.gateway.calls[0].maxOutputTokens).toBeLessThanOrEqual(8_192)
  })

  test("on: a provider failure fails the run instead of judging the finding", async () => {
    const world = createWorld()
    const w = world.worker({
      ingestionPort: realIngestion(),
      script: [errorResponse({ isRetryable: false, category: "authentication", message: "invalid key", statusCode: 401 })],
    })
    const result = await w.start("worker-a", { ...runInput({ enableClaimExtraction: true }), finding: { findingId: "finding-7", reportMarkdown: vague } })
    expect(result).toMatchObject({ kind: "committed", state: "failed" })
    expect(await world.events("run.completed")).toHaveLength(0)
  })
})

describe("JudgeRunner: recovery by hydration", () => {
  test("a direct report is redacted before the provider, trajectory and takeover", async () => {
    const world = createWorld({ leaseMs: 1_000 })
    const canary = "sk-synthetic-resume-canary-0123456789"
    const reportMarkdown = "Candidate report\n```text\n" + canary + "\n```"
    const input = { ...runInput({ enablePocExecution: false }), finding: { ...finding, reportMarkdown } }
    const worker = world.worker({ script: [readVault("call-1", 1, 5)] })
    world.store.failWhen((event) => event.type === "context.allocated" && event.payload.stepIndex === 2, { sticky: true })
    expect((await worker.start("worker-a", input)).kind).toBe("error")
    world.store.heal()
    world.clock.advance(2_000)
    const replacement = world.worker({ script: [verdictText] })
    expect(await replacement.start("worker-b", input)).toMatchObject({ kind: "committed", state: "completed" })
    for (const calls of [worker.gateway.calls, replacement.gateway.calls]) {
      expect(calls[0]?.items.find((item) => item.type === "candidate_finding")?.content)
        .toBe(reportMarkdown.replace(canary, "<redacted>"))
    }
    expect(JSON.stringify(await world.events())).not.toContain(canary)
  })

  /** Worker A completes steps 1 and 2; the store becomes unreachable when step 3 records its allocation. */
  const crashAtStepThree = async () => {
    const world = createWorld({ leaseMs: 1_000 })
    const a = world.worker({ script: [readVault("call-1", 1, 5), readVault("call-2", 10, 20), verdictText] })
    world.store.failWhen((event) => event.type === "context.allocated" && event.payload.stepIndex === 3, {
      sticky: true,
    })
    const crashed = await a.start("worker-a")
    expect(crashed.kind).toBe("error")
    expect(await world.state()).toBe("running")
    world.store.heal()
    world.clock.advance(2_000)
    return { world, a }
  }

  test("worker killed at step 2: worker B starts at step 3 with A's items and repeats no step", async () => {
    const { world, a } = await crashAtStepThree()
    const b = world.worker({ script: [verdictText] })
    const result = await b.start("worker-b")

    expect(result).toMatchObject({ kind: "committed", state: "completed", lastStepIndex: 3 })
    expect(b.gateway.calls.map((call) => call.stepIndex)).toEqual([3])
    // B's first prepare re-verifies step 2; its second prepares step 3 from the same items A had prepared.
    expect(b.engine.prepareCalls[1].items).toEqual(a.engine.prepareCalls.at(-1)?.items ?? [])
    expect((await world.events("step.started")).map((event) => event.payload.stepIndex)).toEqual([1, 2, 3])
    expect(b.ingestion.calls).toHaveLength(0)
    await expectContiguous(world)
  })

  test.each([true, false])("Tier 2 takeover with available policy %s", async (policyAvailable) => {
    const world = createWorld({ leaseMs: 1_000 })
    const claim = { targetContracts: ["Vault"], targetFunctions: ["withdraw"], rootCause: "bad auth", attackScenario: "attacker calls", callerAssumptions: [], claimedImpact: "totalSupply changes", claimedState: "totalSupply" }
    const stages = {
      ingestion: { kind: "ok" as const, pocCode: "contract Test {}", claim },
      sanitizerResult: { kind: "ok" as const, stitchedTestFile: "contract Test {}", hasSubmitterAssertions: false, antiCheatReport: { rulesChecked: [], findings: [] } },
      stateProbe: { outcome: "passed" as const, exitCode: 0, trace: "probe completed", stateDeltas: [{ variable: "totalSupply", before: "1", after: "2" }] },
    }
    const input = runInput({ enablePocExecution: true, enableBidirectionalVerification: false, maxProbeRuns: 1 })
    const a = world.worker({ ...stages, script: [readVault("call-1", 1, 5), verdictText] })
    world.store.failWhen((event) => event.type === "context.allocated" && event.payload.stepIndex === 2, { sticky: true })
    expect((await a.start("worker-a", input)).kind).toBe("error")
    world.store.heal()
    world.clock.advance(2_000)

    const b = world.worker({
      ...stages,
      ...(policyAvailable ? {} : { sanitizerResult: { kind: "unavailable", findings: [{ ruleId: "policy_unverified", message: "Policy no longer available" }] } }),
      script: [toolCallResponse([{ id: "probe-1", name: "run_state_probe", arguments: { stateVariables: ["totalSupply"] } }]), verdictText],
    })
    const result = await b.start("worker-b", input)
    expect(result).toMatchObject({ kind: "committed", state: "completed" })
    expect(b.verification.stateProbeCalls).toHaveLength(policyAvailable ? 1 : 0)
    if (!policyAvailable) {
      expect(result).toMatchObject({ verdict: { validity: "unverified", verificationStatus: "UNVERIFIED" } })
      expect(b.gateway.callCount).toBe(0)
    }
  })

  test("partial initial context (no trace, no allocation): failed with persistence_failure and no model call", async () => {
    const world = createWorld({ leaseMs: 1_000 })
    const a = world.worker({ script: [verdictText] })
    world.store.failWhen(
      (event) =>
        event.type === "context.item_added" &&
        EventPayloadSchemas["context.item_added"].parse(event.payload).item.type === "candidate_finding",
      { sticky: true },
    )
    expect((await a.start("worker-a")).kind).toBe("error")
    world.store.heal()
    world.clock.advance(2_000)

    const b = world.worker({ script: [verdictText] })
    const result = await b.start("worker-b")
    expect(result).toMatchObject({ kind: "committed", state: "failed", terminalReason: "persistence_failure" })
    expect(a.gateway.callCount + b.gateway.callCount).toBe(0)
    expect(b.ingestion.calls).toHaveLength(0)
    expect(await world.events("run.failed")).toHaveLength(1)
  })

  test("hydration mismatch: failed with persistence_failure and no model call", async () => {
    const { world } = await crashAtStepThree()
    const b = world.worker({ engine: new ScriptedContextEngine([{ status: "ready", preparedItems: [] }]) })
    const result = await b.start("worker-b")

    expect(result).toMatchObject({ kind: "committed", state: "failed", terminalReason: "persistence_failure" })
    expect(b.gateway.callCount).toBe(0)
    const [failed] = await world.events("run.failed")
    expect(failed.payload.reason).toBe("persistence_failure")
  })
})

describe("JudgeRunner: cooperative cancellation", () => {
  test("a durable cancellation request is observed before the next provider boundary", async () => {
    const world = createWorld()
    const w = world.worker({ script: [verdictText] })
    const result = await w.start()
    expect(result).toMatchObject({ kind: "committed", state: "completed" })

    const cancelledWorld = createWorld()
    const cancellation = cancelledWorld.cancellation
    const original = cancellation.isRequested.bind(cancellation)
    let polls = 0
    cancellation.isRequested = async (runId, signal) => {
      polls++
      return polls >= 4 || await original(runId, signal)
    }
    const cancelledWorker = cancelledWorld.worker({ script: [verdictText] })
    const cancelled = await cancelledWorker.start()
    expect(cancelled).toMatchObject({ kind: "committed", state: "cancelled" })
    expect(cancelledWorker.gateway.callCount).toBe(0)
    expect(await cancelledWorld.events("run.cancelled")).toHaveLength(1)
  })

  // Polls: 1 before ingestion, 2 before the verification, 3 before step 1's prepare, 4 after it, 5 before its tools,
  // 6 before step 2's prepare.
  test("cancel before the provider call of step 2: no attempt for step 2, cancelled, earlier events kept", async () => {
    const world = createWorld()
    world.cancellation.requestOnPoll(6)
    const w = world.worker({ script: [readVault("call-1", 1, 5), verdictText] })
    const result = await w.start()

    expect(result).toMatchObject({ kind: "committed", state: "cancelled", terminalReason: "cancelled_by_user" })
    expect(w.gateway.callCount).toBe(1)
    expect(await world.events("tool.completed")).toHaveLength(1)
    const [cancelled] = await world.events("run.cancelled")
    expect(cancelled.payload).toEqual({ reason: "cancelled_by_user", boundary: "before_provider_call" })
    await expectContiguous(world)
  })

  test("cancel before tool dispatch: the tool never runs", async () => {
    const world = createWorld()
    world.cancellation.requestOnPoll(5)
    const w = world.worker({ script: [readVault("call-1", 1, 5), verdictText] })
    const result = await w.start()

    expect(result).toMatchObject({ kind: "committed", state: "cancelled" })
    expect(w.registry.calls).toHaveLength(0)
    expect(await world.events("tool.requested")).toHaveLength(0)
    const [cancelled] = await world.events("run.cancelled")
    expect(cancelled.payload.boundary).toBe("before_tool_dispatch")
  })

  test("cancel requested while the engine prepares: no provider attempt for that step", async () => {
    const world = createWorld()
    // The poll before prepare has already passed when the request arrives.
    const engine = new ScriptedContextEngine([
      (input) => {
        world.cancellation.request(RunId)
        return { status: "ready", preparedItems: input.items }
      },
    ])
    const w = world.worker({ engine, script: [verdictText] })
    const result = await w.start()

    expect(result).toMatchObject({ kind: "committed", state: "cancelled" })
    expect(w.gateway.callCount).toBe(0)
    expect(await world.events("step.started")).toHaveLength(0)
    const [cancelled] = await world.events("run.cancelled")
    expect(cancelled.payload.boundary).toBe("before_provider_call")
  })
})

describe("JudgeRunner: never crashes the worker", () => {
  test("a stage port rejected by the wall-clock abort ends budget_exhausted(wall_clock), not failed", async () => {
    const world = createWorld()
    const deadlines: Array<() => void> = []
    const w = world.worker({
      setTimer: (_ms, fire) => {
        deadlines.push(fire)
        return () => {}
      },
      // The deadline passes while the verification runs; the scripted verification then rejects on the aborted signal.
      wrapVerification: (verification) => ({
        runSingleShot: (input, signal) => {
          deadlines.forEach((fire) => fire())
          return verification.runSingleShot(input, signal)
        },
        runStateProbe: (input, signal) => verification.runStateProbe(input, signal),
      }),
    })
    const result = await w.start()

    expect(result).toMatchObject({ kind: "committed", state: "budget_exhausted", terminalReason: "wall_clock" })
    expect(await world.events("run.failed")).toHaveLength(0)
  })

  test("a gateway that rejects on its second attempt: the first attempt stays persisted and charged", async () => {
    const world = createWorld()
    const rateLimited = errorResponse(
      { isRetryable: true, category: "rate_limit", message: "HTTP 429", statusCode: 429 },
      { usage: usageOf(30, 0, 0.003) },
    )
    const w = world.worker({
      script: [rateLimited],
      wrapGateway: (gateway) => ({
        executeAttempt: (request, signal) =>
          request.attemptIndex === 1
            ? gateway.executeAttempt(request, signal)
            : Promise.reject(new Error("gateway adapter crashed")),
      }),
    })
    const result = await w.start()

    expect(result).toMatchObject({ kind: "committed", state: "failed", terminalReason: "worker_interrupted" })
    const attempts = await world.events("provider.attempted")
    expect(attempts.map((event) => event.payload.retryDecision)).toEqual(["retry"])
    expect(result.usage.totalTokens).toBe(30)
  })

  test("a tool registry exception becomes a fixed model-visible error and the run completes", async () => {
    const world = createWorld()
    const w = world.worker({ script: [readVault("call-1", 1, 5), verdictText] })
    w.registry.throwOn("read_file", "adapter exploded")
    const result = await w.start()

    expect(result).toMatchObject({ kind: "committed", state: "completed" })
    const toolResult = w.gateway.calls[1].items.find((item) => item.type === "tool_result")
    expect(toolResult?.toolMeta?.isError).toBe(true)
    expect(toolResult?.content).toContain("Tool execution failed (internal error). Retry or use a different path.")
  })

  test("a malformed claim makes construction fail: run resolves with an error result instead of throwing", async () => {
    const world = createWorld()
    const w = world.worker()
    const malformed = null as unknown as RunClaim
    const result = await w.runner.run(malformed, runInput())
    expect(result).toMatchObject({ kind: "error", runId: "unknown", lastStepIndex: 0 })
    expect(await world.state()).toBe("queued")
  })

  test("a store that throws on the terminal write: the runner resolves with a failure result", async () => {
    const world = createWorld()
    world.store.inner.failNextEvent((event) => event.type === "run.completed")
    const w = world.worker({ script: [verdictText] })
    const result = await w.start()

    expect(result).toMatchObject({ kind: "committed", state: "failed", terminalReason: "persistence_failure" })
    expect(await world.events("run.completed")).toHaveLength(0)
    expect(await world.state()).toBe("failed")
  })

  test("uses atomic terminal store operation when available", async () => {
    const world = createWorld()
    const commits: unknown[] = []
    world.store.commitTerminal = async (input) => {
      commits.push(input)
      return { kind: "transitioned", stateVersion: input.expectedStateVersion + 1 }
    }
    const w = world.worker({ script: [verdictText] })
    const result = await w.start()
    expect(result).toMatchObject({ kind: "committed", state: "completed" })
    expect(commits).toHaveLength(1)
    expect(commits[0]).toMatchObject({ nextState: "completed", event: { type: "run.completed" } })
    expect(await world.events("run.completed")).toHaveLength(0)
  })
})

describe("JudgeRunner: agent-visible inputs exclude ground truth", () => {
  test("no field of the run input or a context item is named for a label, adjudication or score", () => {
    // `satisfies Record<keyof T, true>` fails to compile when a field is added to or removed from these types.
    const inputFields = { finding: true, snapshotId: true, config: true } satisfies Record<keyof JudgeRunInput, true>
    const findingFields = { findingId: true, reportMarkdown: true } satisfies Record<keyof CandidateFinding, true>
    const configFields = {
      flags: true,
      policy: true,
      retry: true,
      limits: true,
      maxProbeRuns: true,
      enablePocExecution: true,
      enableBidirectionalVerification: true,
      enableStructuredOutput: true,
      enableClaimExtraction: true,
      continueAfterPocFailure: true,
      claimExtractionAttempts: true,
      bareNameTargets: true,
      trustCheck: true,
      impactCheck: true,
      trustUnclearBlocksValid: true,
      intentCheck: true,
      missingFunctionClaims: true,
      noProgressForcesAnswer: true,
      intentSourceNamesTarget: true,
      directionRepairHint: true,
      intentDocsOnly: true,
      verificationStepBudget: true,
      evidenceSaturationReads: true,
      reasoningEffort: true,
      modelLimits: true,
      profileId: true,
      runtime: true,
    } satisfies Record<keyof JudgeRunConfig, true>
    const itemFields = {
      id: true,
      turn: true,
      type: true,
      isPinned: true,
      content: true,
      toolMeta: true,
    } satisfies Record<keyof ContextItem, true>
    const names = [inputFields, findingFields, configFields, itemFields].flatMap((fields) => Object.keys(fields))
    expect(names.filter((name) => /label|truth|adjudicat|score/i.test(name))).toEqual([])
  })
})
