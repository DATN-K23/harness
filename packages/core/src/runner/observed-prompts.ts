import type { EventPayload, ObservedPrompt } from "@harness/protocol"

/**
 * The real prompt count a step's reasoning attempt reported, as the context engine anchors its estimates on it: only a
 * successful attempt with usage counts, and a later one of the same step replaces an earlier one. Live runs and
 * takeovers both derive the list from `provider.attempted` payloads, so they anchor on the same figures.
 */
export const observedPromptOf = (attempt: EventPayload<"provider.attempted">): ObservedPrompt | undefined =>
  attempt.purpose === "reasoning" && attempt.errorCategory === undefined && attempt.usage !== null && attempt.usage.promptTokens > 0
    ? { stepIndex: attempt.stepIndex, promptTokens: attempt.usage.promptTokens }
    : undefined

/** The list with this attempt's count, when it has one, replacing any earlier count of its step. */
export const withObservedPrompt = (
  list: readonly ObservedPrompt[],
  attempt: EventPayload<"provider.attempted">,
): ObservedPrompt[] => {
  const observed = observedPromptOf(attempt)
  return observed === undefined ? [...list] : [...list.filter((entry) => entry.stepIndex !== observed.stepIndex), observed]
}
