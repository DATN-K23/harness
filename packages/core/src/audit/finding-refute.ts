import type { AuditFindingRecord, Bundle, CardsFile } from "@harness/protocol"
import type { MultiTurnRunInput, MultiTurnRunner, MultiTurnRunResult } from "../runner/multi-turn-runner"
import { parseJsonObject } from "../util/json-object"
import { cardsHolding } from "./finding-check"
import { buildRefutationPrompt } from "./finding-prompt"
import { FindingWindowTokens } from "./finding-search"

export interface RefutationResult {
  /** Drop the finding only on `refuted`; on `unsure` its confidence is already lowered to LOW. */
  result: "refuted" | "holds" | "unsure"
  finding: AuditFindingRecord
  reason: string
  run: MultiTurnRunResult
}

const spanFrom = (value: unknown) => {
  if (value === null || typeof value !== "object") return undefined
  const { filePath, startLine, endLine } = value as Record<string, unknown>
  return typeof filePath === "string" && Number.isInteger(startLine) && Number.isInteger(endLine) && (startLine as number) <= (endLine as number)
    ? { filePath, startLine: startLine as number, endLine: endLine as number }
    : undefined
}

const decide = (cards: CardsFile, run: MultiTurnRunResult): Pick<RefutationResult, "result" | "reason"> => {
  if (run.state !== "completed" || run.output === undefined)
    return { result: "unsure", reason: `the check did not finish: ${run.terminalReason ?? run.error ?? run.state}` }
  const reply = parseJsonObject(run.output)
  const reason = typeof reply?.reason === "string" ? reply.reason : ""
  if (reply?.result === "holds" || reply?.result === "unsure") return { result: reply.result, reason }
  if (reply?.result !== "refuted") return { result: "unsure", reason: "the check gave an unusable reply" }
  // A real bug must not be lost to a vague or invented objection.
  const guard = spanFrom(reply.guard)
  if (guard === undefined || cardsHolding(cards, guard).length === 0)
    return { result: "unsure", reason: `refuted without a real line of code: ${reason}` }
  return { result: "refuted", reason: `${guard.filePath}:${guard.startLine}-${guard.endLine} ${reason}`.trim() }
}

/** B3: asks the model to prove each claim wrong, one fresh run per claim that never sees how the claim was found. */
export const refuteFindings = async (
  input: { cards: CardsFile; bundle: Bundle },
  findings: readonly AuditFindingRecord[],
  runner: Pick<MultiTurnRunner, "execute">,
  options: Omit<MultiTurnRunInput, "prompt" | "snapshotId" | "runId"> = {},
): Promise<RefutationResult[]> => {
  const results: RefutationResult[] = []
  for (const finding of findings) {
    const run = await runner.execute({
      windowLimitTokens: FindingWindowTokens,
      ...options,
      prompt: buildRefutationPrompt(input.cards, input.bundle, finding),
      snapshotId: input.cards.snapshotId,
    })
    const decision = decide(input.cards, run)
    results.push({ ...decision, finding: decision.result === "unsure" ? { ...finding, confidence: "LOW" } : finding, run })
  }
  return results
}
