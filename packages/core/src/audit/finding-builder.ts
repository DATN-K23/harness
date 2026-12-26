import {
  AuditSchemaVersion, BundlesFileSchema, CardsFileSchema, FindingsFileSchema, GoalsFileSchema, checkAuditArtifactLinks,
  type AuditFindingRecord, type FindingsFile,
} from "@harness/protocol"
import type { MultiTurnRunInput, MultiTurnRunner, MultiTurnRunResult } from "../runner/multi-turn-runner"
import { checkFindings, type RejectedFinding } from "./finding-check"
import { refuteFindings } from "./finding-refute"
import { FindingWindowTokens, searchFindings, type FindingSearchResult } from "./finding-search"

export interface FindingBuilderDeps {
  runner: Pick<MultiTurnRunner, "execute">
  model: string
  options?: Omit<MultiTurnRunInput, "prompt" | "snapshotId" | "runId">
}

export interface FindingBuilderResult {
  artifact: FindingsFile
  diagnostics: {
    /** What became of every goal: whether the model answered, and each claim that was dropped with the reason. */
    goals: { goalId: string; status: FindingSearchResult["status"]; rejected: RejectedFinding[]; refuted: { title: string; reason: string }[] }[]
    merged: { kept: string; dropped: string }[]
    totalTokens: number
    costUsd: number
  }
}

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
  const diagnostics: FindingBuilderResult["diagnostics"] = { goals: [], merged: [], totalTokens: 0, costUsd: 0 }
  const count = (run: MultiTurnRunResult) => {
    diagnostics.totalTokens += run.usage.totalTokens
    diagnostics.costUsd += run.usage.costUsd
  }
  const survivors: AuditFindingRecord[] = []
  for (const { goal, bundle } of work) {
    options.signal?.throwIfAborted()
    const search = await searchFindings({ cards, goal, bundle }, deps.runner, options)
    count(search.run)
    const { accepted, rejected } = checkFindings({ cards, goal, bundle }, search.findings)
    const refutations = await refuteFindings({ cards, bundle }, accepted, deps.runner, options)
    for (const { run } of refutations) count(run)
    survivors.push(...refutations.filter(({ result }) => result !== "refuted").map(({ finding }) => finding))
    diagnostics.goals.push({
      goalId: goal.id, status: search.status, rejected,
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
