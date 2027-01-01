import type { Bundle, CardsFile, Goal } from "@harness/protocol"
import type { MultiTurnRunInput, MultiTurnRunner, MultiTurnRunResult } from "../runner/multi-turn-runner"
import { parseJsonObject } from "../util/json-object"
import { buildFindingPrompt } from "./finding-prompt"

export interface FindingSearchResult {
  /** `run_failed`: the loop stopped without an answer. `invalid_reply`: the answer is not the JSON the prompt asks for. */
  status: "ok" | "run_failed" | "invalid_reply"
  /** The model's claims exactly as it replied; nothing in them has been checked yet. */
  findings: Record<string, unknown>[]
  run: MultiTurnRunResult
}

/** The prompt alone takes about 16,000 tokens on Fjord (8,192-token bundles); leave room for the tool reads the prompt asks for. */
export const FindingWindowTokens = 131_072
/** Appended to the original prompt when a search reply was not valid JSON. Rules out the wire-format traps (fences, DSML). */
export const FindingRepairInstruction = "Your previous reply was not the requested JSON object. Reply again with one corrected JSON object only: plain JSON, no markdown fences, no tool-call or DSML markup, no commentary."

const findingsFrom = (reply: string): Record<string, unknown>[] | undefined => {
  const findings = parseJsonObject(reply)?.findings
  if (!Array.isArray(findings)) return undefined
  return findings.every((entry) => entry !== null && typeof entry === "object" && !Array.isArray(entry)) ? findings : undefined
}

/** B3: asks the model one goal, with the snapshot tools of `runner`, and reads the vulnerabilities it claims. */
export const searchFindings = async (
  input: { cards: CardsFile; goal: Goal; bundle: Bundle },
  runner: Pick<MultiTurnRunner, "execute">,
  options: Omit<MultiTurnRunInput, "prompt" | "snapshotId"> & { prompt?: string } = {},
): Promise<FindingSearchResult> => {
  const { prompt, ...rest } = options
  const run = await runner.execute({
    windowLimitTokens: FindingWindowTokens,
    ...rest,
    prompt: prompt ?? buildFindingPrompt(input.cards, input.goal, input.bundle),
    snapshotId: input.cards.snapshotId,
  })
  if (run.state !== "completed" || run.output === undefined) return { status: "run_failed", findings: [], run }
  const findings = findingsFrom(run.output)
  return findings === undefined ? { status: "invalid_reply", findings: [], run } : { status: "ok", findings, run }
}
