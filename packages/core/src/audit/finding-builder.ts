import {
  AuditSchemaVersion, BundlesFileSchema, CardsFileSchema, FindingsFileSchema, GoalsFileSchema, checkAuditArtifactLinks,
  type AuditFindingRecord, type FindingsFile,
} from "@harness/protocol"
import type { MultiTurnRunInput, MultiTurnRunner, MultiTurnRunResult } from "../runner/multi-turn-runner"
import { checkFindings, type RejectedFinding } from "./finding-check"
import { buildFindingPrompt } from "./finding-prompt"
import { refuteFindings } from "./finding-refute"
import { FindingRepairInstruction, FindingWindowTokens, searchFindings, type FindingSearchResult } from "./finding-search"

export interface FindingBuilderDeps {
  runner: Pick<MultiTurnRunner, "execute">
  model: string
  options?: Omit<MultiTurnRunInput, "prompt" | "snapshotId" | "runId">
  /** Token cap of the whole step, search and refutation together. */
  maxStageTokens?: number
  /** Bounded repair attempts when a search reply is not the requested JSON object. */
  maxSearchRepairs?: number
}

export interface FindingBuilderResult {
  artifact: FindingsFile
  diagnostics: {
    /** What became of every goal: whether the model answered, and each claim that was dropped with the reason. */
    goals: { goalId: string; status: FindingSearchResult["status"]; retries?: number; rejected: RejectedFinding[]; refuted: { title: string; reason: string }[] }[]
    merged: { kept: string; dropped: string }[]
    totalTokens: number
    costUsd: number
    /** The token cap stopped a run: the goals and claims it hit are unanswered or unsure, not clean. */
    truncated: boolean
  }
}

/** One goal took 129,441 tokens on Fjord (2026-12-26) and B1 writes at most 10; an estimate from that single run. */
export const FindingStageTokens = 1_500_000
/** Cap of one search or one refutation; the runner's own default, named here because the step cap lowers it. */
export const FindingRunTokens = 200_000

const levels = { HIGH: 2, MEDIUM: 1, LOW: 0 } as const
/** Share of root-cause words two claims must have in common to be one; not measured yet, so recorded in the artifact. */
const DuplicateWordOverlap = 0.5

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [])
const wordOverlap = (left: string, right: string) => {
  const a = wordsOf(left)
  const b = wordsOf(right)
  const shared = [...a].filter((word) => b.has(word)).length
  return shared / Math.max(1, a.size + b.size - shared)
}

/** Same functions, overlapping lines and a similar root cause. When in doubt both stay: a repeat costs less than a lost bug. */
const isDuplicate = (left: AuditFindingRecord, right: AuditFindingRecord) =>
  [...left.targetSymbols].sort().join() === [...right.targetSymbols].sort().join() &&
  left.citesEvidence.some((a) => right.citesEvidence.some((b) =>
    a.filePath === b.filePath && a.startLine <= b.endLine && b.startLine <= a.endLine)) &&
  wordOverlap(left.rootCause, right.rootCause) >= DuplicateWordOverlap

const mergeDuplicates = (findings: readonly AuditFindingRecord[]) => {
  // Strongest first, so the claim that stays is the most certain one.
  const ordered = [...findings].sort((a, b) =>
    levels[b.confidence] - levels[a.confidence] || levels[b.severity] - levels[a.severity])
  const kept: AuditFindingRecord[] = []
  const merged: { kept: string; dropped: string }[] = []
  for (const finding of ordered) {
    const index = kept.findIndex((other) => isDuplicate(other, finding))
    if (index === -1) {
      kept.push(finding)
      continue
    }
    const other = kept[index]!
    kept[index] = { ...other, goalIds: [...new Set([...other.goalIds, ...finding.goalIds])].sort() }
    merged.push({ kept: other.title, dropped: finding.title })
  }
  return { kept, merged }
}

/** B3: finds, checks, refutes and merges the vulnerabilities of every goal into the content of findings.json. */
export const buildAuditFindings = async (
  input: { cards: unknown; goals: unknown; bundles: unknown },
  deps: FindingBuilderDeps,
): Promise<FindingBuilderResult> => {
  const cards = CardsFileSchema.parse(input.cards)
  const goals = GoalsFileSchema.parse(input.goals)
  const bundles = BundlesFileSchema.parse(input.bundles)
  if (cards.repo !== goals.repo || cards.repo !== bundles.repo) throw new Error("B3 inputs refer to different repositories")
  const inputIssues = checkAuditArtifactLinks({ cards, goals, bundles })
  if (inputIssues.length > 0)
    throw new Error(`B3 input links are invalid: ${inputIssues.map((issue) => `${issue.file}.${issue.path}: ${issue.message}`).join("; ")}`)
  // Checked before the first paid call.
  const work = goals.goals.map((goal) => {
    const bundle = bundles.bundles.find((entry) => entry.goalId === goal.id)
    if (bundle === undefined) throw new Error(`B3 has no bundle for goal ${goal.id}`)
    return { goal, bundle }
  })

  const options = { windowLimitTokens: FindingWindowTokens, ...deps.options }
  const maxStageTokens = deps.maxStageTokens ?? FindingStageTokens
  if (!Number.isSafeInteger(maxStageTokens) || maxStageTokens < 1) throw new Error("B3 maxStageTokens must be a positive integer")
  const maxRunTokens = options.limits?.totalTokenBudget ?? FindingRunTokens
  const maxSearchRepairs = deps.maxSearchRepairs ?? 1
  if (!Number.isInteger(maxSearchRepairs) || maxSearchRepairs < 0) throw new Error("B3 maxSearchRepairs must be a non-negative integer")
  const diagnostics: FindingBuilderResult["diagnostics"] = { goals: [], merged: [], totalTokens: 0, costUsd: 0, truncated: false }
  const runner = {
    execute: async (run: MultiTurnRunInput): Promise<MultiTurnRunResult> => {
      const left = maxStageTokens - diagnostics.totalTokens
      // With too little left the runner stops before calling the provider, so a used-up cap costs nothing more.
      const totalTokenBudget = Math.max(1, Math.min(maxRunTokens, left))
      const result = await deps.runner.execute({ ...run, limits: { ...run.limits, totalTokenBudget } })
      diagnostics.totalTokens += result.usage.totalTokens
      diagnostics.costUsd += result.usage.costUsd
      // The runner reports a spent budget as `context_budget` too. A request that fits the window needs no more than
      // the window, so the cap is to blame only when less than that was left.
      const stopped = result.terminalReason === "total_tokens" || result.terminalReason === "context_budget"
      if (stopped && left < maxRunTokens && left - result.usage.totalTokens < options.windowLimitTokens) diagnostics.truncated = true
      return result
    },
  }
  const survivors: AuditFindingRecord[] = []
  for (const { goal, bundle } of work) {
    options.signal?.throwIfAborted()
    let search = await searchFindings({ cards, goal, bundle }, runner, options)
    let retries = 0
    while (search.status === "invalid_reply" && retries < maxSearchRepairs) {
      retries += 1
      options.signal?.throwIfAborted()
      const prompt = `${buildFindingPrompt(cards, goal, bundle)}\n\n${FindingRepairInstruction}`
      search = await searchFindings({ cards, goal, bundle }, runner, { ...options, prompt })
    }
    const { accepted, rejected } = checkFindings({ cards, goal, bundle }, search.findings)
    const refutations = await refuteFindings({ cards, bundle }, accepted, runner, options)
    survivors.push(...refutations.filter(({ result }) => result !== "refuted").map(({ finding }) => finding))
    diagnostics.goals.push({
      goalId: goal.id, status: search.status, ...(retries > 0 ? { retries } : {}), rejected,
      refuted: refutations.filter(({ result }) => result === "refuted").map(({ finding, reason }) => ({ title: finding.title, reason })),
    })
  }
  options.signal?.throwIfAborted()

  const { kept, merged } = mergeDuplicates(survivors)
  diagnostics.merged = merged
  const artifact = FindingsFileSchema.parse({
    schemaVersion: AuditSchemaVersion, runId: cards.runId, snapshotId: cards.snapshotId, repo: cards.repo,
    producer: {
      stage: "hypo", model: deps.model,
      flags: {
        windowLimitTokens: options.windowLimitTokens,
        maxStageTokens,
        maxRunTokens,
        searchRepairAttempts: maxSearchRepairs,
        truncated: diagnostics.truncated,
        duplicateWordOverlap: DuplicateWordOverlap,
        // An empty list means "no vulnerability" only when every goal got an answer.
        unansweredGoals: diagnostics.goals.filter((goal) => goal.status !== "ok").length,
      },
    },
    findings: kept.map((finding, index) => ({ ...finding, findingId: `F-${String(index + 1).padStart(2, "0")}` })),
  })
  const issues = checkAuditArtifactLinks({ cards, goals, bundles, findings: artifact })
  if (issues.length > 0)
    throw new Error(`B3 output links are invalid: ${issues.map((issue) => `${issue.file}.${issue.path}: ${issue.message}`).join("; ")}`)
  return { artifact, diagnostics }
}
