import type { BudgetLimits, ContextItem } from "@harness/protocol"
import type { VerificationDirection } from "./bidirectional-verifier"

/**
 * No practical step limit: a run config must record a finite number (its canonical JSON cannot hold Infinity), so the
 * step count is set far beyond any run. Runs end on the phase budgets, the verdict, or these limits instead.
 */
export const UnlimitedSteps = 10_000

/**
 * Judge run limits, chosen for quality over cost: neither steps nor tokens constrain a run in practice. A direction ends
 * its reading once it stops finding new evidence (`isEvidenceSaturated`); the token and wall-clock limits are a safety
 * net only, and even at the token limit a direction is forced to answer (`mustAnswerNow`), so a run reaches its verdict.
 * Traces of 2026-10-23: 3-10k tokens per step, about 600 more each step; Gemini answers in 2-25 s per step.
 */
export const JudgeDefaultLimits: BudgetLimits = {
  maxSteps: UnlimitedSteps,
  totalTokenBudget: 5_000_000,
  wallClockTimeoutMs: 3_600_000,
  noProgressMaxRepeats: 3,
}

/**
 * Steps one verification direction may take, its answer included: none in practice. The model reads as long as the run
 * can afford it; a direction is forced to answer only when the remaining tokens just cover finishing the run
 * (`mustAnswerNow`). Set `verificationStepBudget` to cap a direction by steps instead (R1-recorded either way).
 */
export const DefaultVerificationStepBudget = UnlimitedSteps

/** The phase a run is in: a verification direction, or the verdict after an agreed consensus. */
export type ReadingPhase = VerificationDirection | "verdict"

/** Steps a run must keep after the current one to finish: the backward answer (if forward is pending), the verdict, one repair. */
export const stepsStillNeeded = (phase: ReadingPhase) => (phase === "forward" ? 3 : phase === "backward" ? 2 : 1)

/**
 * Whether a pending direction must answer in this step because the tokens left only cover finishing the run: this
 * step and every step still needed, each estimated at this step's prepared input plus the output allowance, with the
 * policy's safety margin. Measured on Gemini 3.8 Flash (2026-10-23), the model never ends its reading on its own, so
 * without this a run with unlimited steps reads until its token budget is gone and never reaches a verdict.
 */
export const mustAnswerNow = (input: {
  pending: ReadingPhase
  estimatedInputTokens: number
  maxOutputTokens: number
  safetyMarginFactor: number
  totalTokensUsed: number
  totalTokenBudget: number
}) => {
  const perStep = Math.ceil((input.estimatedInputTokens + input.maxOutputTokens) * input.safetyMarginFactor)
  return input.totalTokenBudget - input.totalTokensUsed < perStep * (1 + stepsStillNeeded(input.pending))
}

/** Consecutive tool results without new evidence after which a direction must answer. */
export const DefaultEvidenceSaturationReads = 3

/**
 * Whether the current phase (a verification direction, or the verdict) stopped finding evidence: its last `reads` tool
 * results all added nothing. A file read is new when it covers a line of that file no earlier result covered; a search
 * result when it names such a line; any other result (glob, list) when its text differs from every earlier result; an
 * error is never new. The model is free to read as long as reading
 * still turns up something (Gemini re-reads the same ranges once it has what it needs: traces of 2026-10-23).
 */
export const isEvidenceSaturated = (
  items: readonly ContextItem[],
  phaseSince: number,
  reads: number,
  /**
   * Tool results the request just sent hides (context reduction). The model no longer sees them, so they neither make
   * a later read of the same lines look old nor count as reads of this phase: re-reading hidden code is new evidence.
   */
  hidden: ReadonlySet<string> = new Set(),
) => {
  const novelty = createEvidenceTracker()
  const fresh: boolean[] = []
  for (const item of items) {
    if (item.type !== "tool_result" || hidden.has(item.id)) continue
    const added = novelty(item)
    if (item.turn > phaseSince) fresh.push(added.kind === "lines" ? added.newLines > 0 : added.isNew)
  }
  return fresh.length >= reads && fresh.slice(-reads).every((isNew) => !isNew)
}

/** What one tool result adds: for a file read or a search, the lines it covers that no earlier result covered. */
export type EvidenceNovelty = { kind: "lines"; newLines: number } | { kind: "text"; isNew: boolean }

/**
 * Tracks the evidence tool results add, in order; `isEvidenceSaturated` and the CLI live trace share it, so the trace
 * shows exactly what the saturation rule counts. An error result adds nothing.
 */
export const createEvidenceTracker = () => {
  const seenLines = new Map<string, Set<number>>()
  const seenTexts = new Set<string>()
  const cover = (filePath: string, line: number) => {
    const lines = seenLines.get(filePath) ?? new Set<number>()
    seenLines.set(filePath, lines)
    if (lines.has(line)) return 0
    lines.add(line)
    return 1
  }
  return (item: ContextItem): EvidenceNovelty => {
    if (item.toolMeta?.isError === true) return { kind: "text", isNew: false }
    const { filePath, lineRange } = item.toolMeta ?? {}
    if (filePath !== undefined && lineRange !== undefined) {
      let newLines = 0
      for (let line = lineRange[0]; line <= lineRange[1]; line++) newLines += cover(filePath, line)
      return { kind: "lines", newLines }
    }
    // Search output lists `path:line: text`: new only if it names a line not seen before, so repeating or
    // rephrasing a search that finds the same code adds nothing. Other output is new when its text is.
    const hits = [...item.content.matchAll(/^(.+?):(\d+):/gm)]
    if (hits.length > 0) return { kind: "lines", newLines: hits.reduce((sum, [, path, line]) => sum + cover(path!, Number(line)), 0) }
    const isNew = !seenTexts.has(item.content)
    seenTexts.add(item.content)
    return { kind: "text", isNew }
  }
}

