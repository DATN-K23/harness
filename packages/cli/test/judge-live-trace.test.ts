import { describe, expect, test } from "bun:test"
import type { TrajectoryEvent } from "@harness/protocol"
import { createJudgeLiveTrace } from "../src/judge-live-trace"

let sequence = 0
const event = (type: string, payload: Record<string, unknown>) =>
  ({ runId: "run-1", sequence: ++sequence, type, payload, occurredAt: "2026-10-23T00:00:00.000Z", eventId: `e${sequence}`, payloadDigest: "sha256:x" }) as unknown as TrajectoryEvent
const result = (filePath: string, lineRange: [number, number]) =>
  event("context.item_added", { item: { id: "r", turn: 2, type: "tool_result", isPinned: false, content: "code", toolMeta: { callId: "c", toolName: "read_file", filePath, lineRange } } })
const verification = { outcome: "passed", permissionDecision: "allowed", outputBytes: 4, preparationMs: 1, processMs: 2, cleanupMs: 1, totalMs: 4 }
const runtimeEvidence = {
  version: 1, source: "reviewed_foundry", fixtureId: "reviewed-value", claimId: "value-is-seven",
  snapshotId: "snapshot-7", profileDigest: `sha256:${"1".repeat(64)}`,
  suite: "ReviewedTest", test: "testValue", outcome: "passed",
}

describe("judge live trace", () => {
  test("shows each result the context hides, and a re-read of hidden lines as new, as the saturation rule counts it", () => {
    const trace = createJudgeLiveTrace()
    const read = (id: string) =>
      event("context.item_added", { item: { id, turn: 2, type: "tool_result", isPinned: false, content: "code", toolMeta: { callId: `c-${id}`, toolName: "read_file", filePath: "src/A.sol", lineRange: [1, 50] } } })
    expect(trace(read("first"))).toEqual(["   ← read_file src/A.sol:1-50 (50 new lines)"])
    expect(trace(event("context.transformed", { action: "masked", targetItemId: "first", tokensBefore: 1200, tokensAfter: 30, replacementNote: "[earlier …]" })))
      .toEqual(["   context: hid read_file src/A.sol:1-50 (oldest, 1.2k → 30 tokens)"])
    expect(trace(read("again"))).toEqual(["   ← read_file src/A.sol:1-50 (50 new lines)"])
    expect(trace(read("third"))).toEqual(["   ← read_file src/A.sol:1-50 (nothing new)"])
  })

  test("displays historical sandbox and current verification stage names", () => {
    const trace = createJudgeLiveTrace()
    expect(trace(event("stage.finished", { stage: "sandbox", outcome: "ok", durationMs: 4 }))).toEqual(["[stage] sandbox ok"])
    expect(trace(event("stage.finished", { stage: "verification", outcome: "rejected", reasonCode: "EXECUTION_FAILED", durationMs: 4 })))
      .toEqual(["[stage] verification rejected (EXECUTION_FAILED)"])
  })

  test("shows a static decision separately from a reviewed runtime assertion", () => {
    const trace = createJudgeLiveTrace()
    const lines = [
      event("stage.finished", {
        stage: "verification", outcome: "ok", durationMs: 10,
        runtimeEvidence, verification,
      }),
      event("run.completed", {
        verdictBasis: "static",
        verdict: { validity: "valid", verificationStatus: "PASS", reasonCode: "EXPLOIT_CONFIRMED", summary: "The source reasoning supports the finding." },
      }),
    ].flatMap(trace)
    expect(lines).toContain("   runtime assertion passed · reviewed-value · ReviewedTest.testValue · value-is-seven")
    expect(lines).toContain("■ verdict [static] valid/PASS/EXPLOIT_CONFIRMED: The source reasoning supports the finding.")
  })

  test("does not render an assertion from an inconsistent legacy or damaged event", () => {
    const trace = createJudgeLiveTrace()
    const lines = trace(event("stage.finished", {
      stage: "verification", outcome: "rejected", durationMs: 10,
      runtimeEvidence, verification: { ...verification, outcome: "denied", permissionDecision: "denied" },
    }))
    expect(lines).toEqual(["[stage] verification rejected"])
  })

  test("shows each step: forced flag, model call, tool call, model words and the direction results", () => {
    const trace = createJudgeLiveTrace()
    const lines = [
      event("step.started", { stepIndex: 6, toolsDisabled: true }),
      event("provider.attempted", { stepIndex: 6, purpose: "reasoning", attemptIndex: 1, usage: { totalTokens: 7109 }, latencyMs: 3025, retryDecision: "none" }),
      event("model.responded", { stepIndex: 6, attemptIndex: 1, finishReason: "tool_calls", toolCallCount: 1 }),
      event("tool.requested", { callIndex: 0, callId: "c", toolName: "read_file", arguments: { path: "src/A.sol", startLine: 1, endLine: 40 } }),
      event("context.item_added", { item: { id: "m", turn: 6, type: "assistant_reasoning", isPinned: false, content: "The guard\n onlyOwner blocks it." } }),
      event("context.item_added", { item: { id: "d", turn: 6, type: "system_prompt", isPinned: true, content: 'Bidirectional forward result: {"reachability":"blocked","explanation":"onlyOwner"}' } }),
      event("run.completed", { verdict: { validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED", summary: "The blocking consensus has no source evidence." } }),
    ].flatMap(trace)
    expect(lines).toEqual([
      "── step 6 (forced: must answer now)",
      "   model call reasoning #1: 7.1k tokens, 3.0s",
      "   model → 1 tool call(s)",
      '   → read_file {"path":"src/A.sol","startLine":1,"endLine":40}',
      "   model says: The guard onlyOwner blocks it.",
      '   ★ Bidirectional forward result: {"reachability":"blocked","explanation":"onlyOwner"}',
      "■ verdict unverified/UNVERIFIED/UNRESOLVED: The blocking consensus has no source evidence.",
    ])
  })

  test("marks a read that adds no line not read before", () => {
    const trace = createJudgeLiveTrace()
    expect(trace(result("src/A.sol", [1, 40]))).toEqual(["   ← read_file src/A.sol:1-40 (40 new lines)"])
    expect(trace(result("src/A.sol", [30, 50]))).toEqual(["   ← read_file src/A.sol:30-50 (10 new lines)"])
    expect(trace(result("src/A.sol", [5, 20]))).toEqual(["   ← read_file src/A.sol:5-20 (nothing new)"])
  })

  test("marks a search whose hits name no line seen before, counting lines already read", () => {
    const trace = createJudgeLiveTrace()
    const search = (content: string) =>
      event("context.item_added", { item: { id: "g", turn: 3, type: "tool_result", isPinned: false, content, toolMeta: { callId: "g", toolName: "grep" } } })
    trace(result("src/A.sol", [1, 40]))
    expect(trace(search("src/A.sol:12: require(ok)\nsrc/B.sol:7: emit X()"))).toEqual(["   ← grep: 2 lines of output (1 new lines)"])
    expect(trace(search("src/B.sol:7: emit X()"))).toEqual(["   ← grep: 1 lines of output (nothing new)"])
    expect(trace(search("No matches found."))).toEqual(["   ← grep: 1 lines of output (new)"])
    expect(trace(search("No matches found."))).toEqual(["   ← grep: 1 lines of output (nothing new)"])
  })

  test("shows provider errors and silent events produce no line", () => {
    const trace = createJudgeLiveTrace()
    expect(trace(event("provider.attempted", { stepIndex: 2, purpose: "reasoning", attemptIndex: 2, usage: null, latencyMs: 35000, errorCategory: "invalid_request", retryDecision: "retry" }))).toEqual([
      "   model call reasoning #2: 0 tokens, 35.0s ERROR invalid_request (retry)",
    ])
    expect(
      trace(event("provider.attempted", { stepIndex: 3, purpose: "reasoning", attemptIndex: 1, usage: null, latencyMs: 26000, errorCategory: "invalid_request", errorClassification: "content_filter", errorMessage: "The provider filtered this response.", retryDecision: "retry" })),
    ).toEqual(["   model call reasoning #1: 0 tokens, 26.0s ERROR invalid_request/content_filter (retry): The provider filtered this response."])
    expect(trace(event("context.allocated", { stepIndex: 2 }))).toEqual([])
  })
})
