import type { ContextItem } from "@harness/protocol"
import { loadPrompt } from "../prompts/index"
import { textDigest } from "../util/digest"
import { parseJsonObject } from "../util/json-object"

export type TrustedMisuse = "yes" | "no" | "unclear"
export type ActualImpact = "as_claimed" | "lower" | "none" | "unclear"
export type ActualSeverity = "HIGH" | "MEDIUM" | "LOW" | "NONE"
export type IntendedBehavior = "yes" | "no" | "unclear"
/** The v4 fields both directions give: whether documentation in the snapshot states the behavior is intended, and where. */
type IntentFields = { intendedBehavior?: IntendedBehavior; intendedBehaviorSource?: string }
export type ForwardResult = { reachability: "reachable" | "blocked" | "incomplete"; trustedMisuse?: TrustedMisuse } & IntentFields
export type BackwardResult = IntentFields & {
  reconstruction: "reconstructed" | "blocked" | "incomplete"
  trustedMisuse?: TrustedMisuse
  actualImpact?: ActualImpact
  actualSeverity?: ActualSeverity
}
/** The trust and impact checks of the run configuration (Rule R1); absent means both off. */
export type VerificationChecks = {
  trustCheck: "off" | "on"
  impactCheck: "off" | "on"
  trustUnclearBlocksValid?: "off" | "on"
  intentCheck?: "off" | "on"
  /** A direction's `intendedBehavior: yes` counts only when its cited lines name a claim target; otherwise `unclear`. */
  intentSourceNamesTarget?: "off" | "on"
  /** A direction reply that fails to parse gets a repair message with the exact JSON shape, not a verdict. */
  directionRepairHint?: "off" | "on"
  /** A direction's `intendedBehavior: yes` counts only when every cited span is a documentation file. */
  intentDocsOnly?: "off" | "on"
}
export type ConsensusDecision = "agreed-valid" | "agreed-invalid" | "disputed" | "inconclusive"
export type VerificationDirection = "forward" | "backward"

export type ParsedResult<T> = { kind: "ok"; result: T } | { kind: "invalid" }

export const verificationChecksOf = (config: Partial<Record<keyof VerificationChecks, "off" | "on">>): VerificationChecks => ({
  trustCheck: config.trustCheck ?? "off",
  impactCheck: config.impactCheck ?? "off",
  trustUnclearBlocksValid: config.trustUnclearBlocksValid ?? "off",
  intentCheck: config.intentCheck ?? "off",
  intentSourceNamesTarget: config.intentSourceNamesTarget ?? "off",
  directionRepairHint: config.directionRepairHint ?? "off",
  intentDocsOnly: config.intentDocsOnly ?? "off",
})

/** The checks of judge-intent-and-context-checks ask for the v4 direction results (v3 plus intent, clearer wording). */
export const usesV4 = (checks?: VerificationChecks) => checks?.trustUnclearBlocksValid === "on" || checks?.intentCheck === "on"

/** Any check on asks for at least the v3 direction results; with all off the run is exactly as before. */
export const usesV3 = (checks?: VerificationChecks) => checks?.trustCheck === "on" || checks?.impactCheck === "on" || usesV4(checks)

const pick = (value: unknown, values: readonly string[], fallback: string) =>
  typeof value === "string" && values.includes(value) ? value : fallback

/**
 * One direction's result: its own field and a non-empty explanation. Other keys (the other direction's field, which a
 * model may fill as well) are ignored, so a stated result is never lost to an extra field. With `v3` the trust (and,
 * backward, impact) fields are read too; a missing or unknown one is `unclear`, never a failed reply.
 */
const parseResult = <T extends Record<string, unknown>>(
  text: string,
  field: string,
  values: readonly string[],
  v3: false | "forward" | "backward",
  v4 = false,
): ParsedResult<T> => {
  const reply = parseJsonObject(text)
  const value = reply?.[field]
  const explanation = reply?.explanation
  if (typeof value !== "string" || !values.includes(value) || typeof explanation !== "string" || explanation.trim() === "")
    return { kind: "invalid" }
  if (v3 === false) return { kind: "ok", result: { [field]: value, explanation } as unknown as T }
  const severity = pick(reply?.actualSeverity, ["HIGH", "MEDIUM", "LOW", "NONE"], "")
  const source = typeof reply?.intendedBehaviorSource === "string" ? reply.intendedBehaviorSource.trim() : ""
  return {
    kind: "ok",
    result: {
      [field]: value,
      trustedMisuse: pick(reply?.trustedMisuse, ["yes", "no", "unclear"], "unclear"),
      ...(v3 === "backward"
        ? { actualImpact: pick(reply?.actualImpact, ["as_claimed", "lower", "none"], "unclear"), ...(severity === "" ? {} : { actualSeverity: severity }) }
        : {}),
      ...(v4
        ? { intendedBehavior: pick(reply?.intendedBehavior, ["yes", "no", "unclear"], "unclear"), ...(source === "" ? {} : { intendedBehaviorSource: source }) }
        : {}),
      explanation,
    } as unknown as T,
  }
}

export const parseForwardResult = (text: string, checks?: VerificationChecks): ParsedResult<ForwardResult & { explanation: string }> =>
  parseResult(text, "reachability", ["reachable", "blocked", "incomplete"], usesV3(checks) && "forward", usesV4(checks))

export const parseBackwardResult = (text: string, checks?: VerificationChecks): ParsedResult<BackwardResult & { explanation: string }> =>
  parseResult(text, "reconstruction", ["reconstructed", "blocked", "incomplete"], usesV3(checks) && "backward", usesV4(checks))

/**
 * Only two agreeing, definite directions agree; any `incomplete` or a split is never read as a negative. Under
 * `trustCheck`, an agreement that only one direction says needs a trusted role misused is disputed, so it is never valid.
 */
export const decideConsensus = (forward: ForwardResult, backward: BackwardResult, checks?: VerificationChecks): ConsensusDecision => {
  if (forward.reachability === "blocked" && backward.reconstruction === "blocked") return "agreed-invalid"
  if (forward.reachability === "reachable" && backward.reconstruction === "reconstructed") {
    if (checks?.trustCheck !== "on") return "agreed-valid"
    if ((forward.trustedMisuse === "yes") !== (backward.trustedMisuse === "yes")) return "disputed"
    // trustUnclearBlocksValid: a direction that could not settle trusted misuse keeps the claim from being agreed.
    if (checks.trustUnclearBlocksValid === "on" && (forward.trustedMisuse === "unclear" || backward.trustedMisuse === "unclear"))
      return "disputed"
    return "agreed-valid"
  }
  if (forward.reachability === "incomplete" && backward.reconstruction === "incomplete") return "inconclusive"
  return "disputed"
}

// The verification state lives in the context as harness-authored, pinned `system_prompt` items: the model's own text
// (stored as `assistant_reasoning`) can never advance or forge it, and compaction never drops it.
const DirectionPrefix = "Verification direction: "
const resultPrefix = (direction: VerificationDirection) => `Bidirectional ${direction} result: `
const ConsensusPrefix = "Bidirectional consensus: "

/**
 * v2 defines blocked strictly (a check read in the code, cited, that holds for every permitted caller) and rules out
 * costly or rare preconditions, unenforced trust and unread code as blockers, in neutral wording. With v1, both
 * directions answered blocked on a create2 address-collision finding that the contest judged a valid Medium
 * (Gemini 3.8 Flash, 2026-10-23); an invalid verdict now also needs a cited guard under the TV4 rules. v3 (any check
 * on) adds `trustedMisuse` and, backward, `actualImpact`/`actualSeverity`; blocked keeps its v2 meaning.
 */
const directionPromptVersion = (checks?: VerificationChecks) => (usesV4(checks) ? "v4" : usesV3(checks) ? "v3" : "v2")

export const directionPrompt = (direction: VerificationDirection, checks?: VerificationChecks) =>
  `${DirectionPrefix}${direction}\n${loadPrompt(`${direction}-verification.${directionPromptVersion(checks)}`).text}`

/** Sent instead of the step-limit prompt when a direction's step budget ends before it answered. */
export const directionLimitPrompt = (direction: VerificationDirection) =>
  loadPrompt("verification-limit.v1")
    .text.replaceAll("{direction}", direction)
    .replaceAll("{field}", direction === "forward" ? "reachability" : "reconstruction")

/** Sent when the verdict phase after an agreed consensus stops finding new evidence. */
export const verdictLimitPrompt = () => loadPrompt("verdict-limit.v1").text

/** Recorded in the run configuration (Rule R1): the direction prompts and their limit prompts shape every verdict. */
export const verificationPromptDigest = (checks?: VerificationChecks) =>
  textDigest(
    [
      loadPrompt(`forward-verification.${directionPromptVersion(checks)}`).digest,
      loadPrompt(`backward-verification.${directionPromptVersion(checks)}`).digest,
      loadPrompt("verification-limit.v1").digest,
      loadPrompt("verdict-limit.v1").digest,
    ].join("\n"),
  )

export const resultNote = (direction: VerificationDirection, result: ForwardResult | BackwardResult) =>
  `${resultPrefix(direction)}${JSON.stringify(result)}`

export const consensusNote = (decision: ConsensusDecision) => `${ConsensusPrefix}${decision}`

export const ConsensusVerdictInstruction =
  "Produce a normative JSON verdict only if source citations directly support the specific forward reachability and backward reconstruction/blocker claim. Cite exact snapshot lines: for a valid verdict the lines of the reachable path and of the state change; for an invalid verdict the lines of the check that blocks it (require, revert, assert or access modifier). Otherwise return validity unverified with reasonCode UNRESOLVED. Consensus by itself does not establish validity."

export interface VerificationState {
  /** The direction the model was last asked for; `undefined` when the run does not verify bidirectionally. */
  direction?: VerificationDirection
  /** The step whose results added the current direction (0 for the initial context): its steps are counted from here. */
  directionSince?: number
  forward?: ForwardResult & { explanation: string }
  backward?: BackwardResult & { explanation: string }
  consensus?: ConsensusDecision
  /** The step whose results added the consensus: the verdict phase's steps are counted from here. */
  consensusSince?: number
}

const consensusValues: readonly string[] = ["agreed-valid", "agreed-invalid", "disputed", "inconclusive"]

// A result note carries the v3 fields only when the run asked for them; a v2 note is read exactly as before.
const noteChecks = (content: string): VerificationChecks | undefined =>
  content.includes('"intendedBehavior"')
    ? { trustCheck: "on", impactCheck: "on", intentCheck: "on" }
    : content.includes('"trustedMisuse"') ? { trustCheck: "on", impactCheck: "on" } : undefined

export const readVerificationState = (items: readonly ContextItem[]): VerificationState => {
  const state: VerificationState = {}
  for (const item of items) {
    if (item.type !== "system_prompt") continue
    const { content } = item
    if (content.startsWith(DirectionPrefix)) {
      state.direction = content.startsWith(`${DirectionPrefix}forward\n`) ? "forward" : "backward"
      state.directionSince = item.turn
    }
    else if (content.startsWith(resultPrefix("forward"))) {
      const parsed = parseForwardResult(content.slice(resultPrefix("forward").length), noteChecks(content))
      if (parsed.kind === "ok") state.forward = parsed.result
    } else if (content.startsWith(resultPrefix("backward"))) {
      const parsed = parseBackwardResult(content.slice(resultPrefix("backward").length), noteChecks(content))
      if (parsed.kind === "ok") state.backward = parsed.result
    } else if (content.startsWith(ConsensusPrefix)) {
      const decision = content.slice(ConsensusPrefix.length)
      if (consensusValues.includes(decision)) {
        state.consensus = decision as ConsensusDecision
        state.consensusSince = item.turn
      }
    }
  }
  return state
}
