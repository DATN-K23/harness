import { describe, expect, test } from "bun:test"
import type { EventPayload } from "@harness/protocol"
import { hydrateHistory } from "../../src/runner/history-hydrator"
import { observedPromptOf, withObservedPrompt } from "../../src/runner/observed-prompts"

const attempt = (overrides: Partial<EventPayload<"provider.attempted">> = {}): EventPayload<"provider.attempted"> => ({
  stepIndex: 2, purpose: "reasoning", attemptIndex: 1, profileId: "model",
  usage: { promptTokens: 1_500, completionTokens: 40, totalTokens: 1_540 },
  costUsd: null, latencyMs: 10, retryDecision: "none", backoffMs: 0,
  ...overrides,
})

describe("observed prompt counts", () => {
  test("only a successful reasoning attempt with usage counts, and a later one of the same step replaces it", () => {
    expect(observedPromptOf(attempt())).toEqual({ stepIndex: 2, promptTokens: 1_500 })
    expect(observedPromptOf(attempt({ purpose: "compaction" }))).toBeUndefined()
    expect(observedPromptOf(attempt({ errorCategory: "rate_limit" }))).toBeUndefined()
    expect(observedPromptOf(attempt({ usage: null }))).toBeUndefined()
    const list = withObservedPrompt(withObservedPrompt([], attempt()), attempt({ stepIndex: 3, usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } }))
    expect(withObservedPrompt(list, attempt({ usage: { promptTokens: 1_700, completionTokens: 1, totalTokens: 1_701 } })))
      .toEqual([{ stepIndex: 2, promptTokens: 1_700 }])
  })

  test("hydration rebuilds the same list from the persisted attempts", () => {
    const events = [attempt({ stepIndex: 1, usage: { promptTokens: 900, completionTokens: 1, totalTokens: 901 } }), attempt({ errorCategory: "transport", usage: null }), attempt()]
      .map((payload, index) => ({
        runId: "run", sequence: index + 1, type: "provider.attempted", schemaVersion: 1, payload,
        occurredAt: "2026-11-30T00:00:00.000Z", eventId: `e${index + 1}`, payloadDigest: `sha256:${"0".repeat(64)}`,
      }))
    const hydrated = hydrateHistory(events as never)
    if (hydrated.kind !== "hydrated") throw new Error(`expected hydrated, got ${hydrated.kind}: ${"message" in hydrated ? hydrated.message : ""}`)
    expect(hydrated.history.observedPrompts).toEqual([{ stepIndex: 1, promptTokens: 900 }, { stepIndex: 2, promptTokens: 1_500 }])
  })
})
