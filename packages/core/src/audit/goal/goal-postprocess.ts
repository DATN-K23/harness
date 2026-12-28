import type { Goal } from "@harness/protocol"
import type { GoalConfig } from "./goal-config"
import type { GoalDraft } from "./goal-synthesis"
import type { ExecutionStep } from "./step-decomposition"
import type { GoalTarget } from "./targets"

/** Ngưỡng bỏ trùng (plan mục 7). */
export const FocusOverlap = 0.8
export const QuestionOverlap = 0.6

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu) ?? [])

export const jaccard = <T>(a: Set<T>, b: Set<T>): number => {
  if (a.size === 0 && b.size === 0) return 1
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return inter / (a.size + b.size - inter)
}

const sameSteps = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i])

export interface DroppedGoal {
  targetId: string
  question: string
  reason: "duplicate_in_target" | "duplicate_across_targets" | "over_cap"
  keptTargetId?: string
}

/**
 * Bỏ trùng trong 1 mục tiêu (cùng bước + focus giống + câu hỏi giống) và giữa các mục tiêu (focus trừ hàm đầu giống +
 * câu hỏi giống). Goal đứng trước thắng: mục tiêu xếp hạng cao hơn, rồi `priority` cao hơn.
 */
export const dedupeGoals = (drafts: readonly GoalDraft[], targets: readonly GoalTarget[]): { kept: GoalDraft[]; dropped: DroppedGoal[] } => {
  const rank = new Map(targets.map((t) => [t.id, t.rank]))
  const ordered = [...drafts].sort((a, b) => (rank.get(a.targetId) ?? 0) - (rank.get(b.targetId) ?? 0) || b.priority - a.priority)
  const kept: GoalDraft[] = []
  const dropped: DroppedGoal[] = []
  for (const goal of ordered) {
    const q = words(goal.question)
    const twin = kept.find((other) => {
      if (jaccard(q, words(other.question)) < QuestionOverlap) return false
      if (other.targetId === goal.targetId) {
        return sameSteps(other.targetSteps, goal.targetSteps) && jaccard(new Set(other.focusCardIds), new Set(goal.focusCardIds)) >= FocusOverlap
      }
      const a = new Set(goal.focusCardIds.filter((id) => id !== goal.entryCardId))
      const b = new Set(other.focusCardIds.filter((id) => id !== other.entryCardId))
      return a.size > 0 && b.size > 0 && jaccard(a, b) >= FocusOverlap
    })
    if (twin === undefined) kept.push(goal)
    else
      dropped.push({
        targetId: goal.targetId,
        question: goal.question,
        reason: twin.targetId === goal.targetId ? "duplicate_in_target" : "duplicate_across_targets",
        keptTargetId: twin.targetId,
      })
  }
  return { kept, dropped }
}

/**
 * Chia trần theo vòng (plan 7.3 + Coverage-Driven 4.4): vòng 1 mỗi mục tiêu lấy 1 goal (contract chưa có goal được
 * trước), rồi vòng 2… Goal theo luồng chiếm tối đa `flowGoalShare × maxGoalsTotal` chỗ; chỗ luồng không dùng trả lại.
 */
export const allocateGoals = (
  drafts: readonly GoalDraft[],
  targets: readonly GoalTarget[],
  config: GoalConfig,
): { chosen: GoalDraft[]; dropped: DroppedGoal[] } => {
  const byTarget = new Map<string, GoalDraft[]>()
  for (const d of drafts) byTarget.set(d.targetId, [...(byTarget.get(d.targetId) ?? []), d])
  for (const list of byTarget.values()) list.sort((a, b) => b.priority - a.priority)
  const ordered = [...targets].sort((a, b) => a.rank - b.rank)

  const roundRobin = (group: GoalTarget[], coverageFirst: boolean): GoalDraft[] => {
    const out: GoalDraft[] = []
    const maxRounds = Math.max(0, ...group.map((t) => byTarget.get(t.id)?.length ?? 0))
    for (let r = 0; r < maxRounds; r++) {
      let order = group
      if (r === 0 && coverageFirst) {
        const seen = new Set<string>()
        const first: GoalTarget[] = []
        const rest: GoalTarget[] = []
        for (const t of group) {
          if ((byTarget.get(t.id)?.length ?? 0) > 0 && !seen.has(t.contract)) {
            seen.add(t.contract)
            first.push(t)
          } else rest.push(t)
        }
        order = [...first, ...rest]
      }
      for (const t of order) {
        const g = byTarget.get(t.id)?.[r]
        if (g !== undefined) out.push(g)
      }
    }
    return out
  }

  const entryQueue = roundRobin(ordered.filter((t) => t.kind === "entry"), config.targeting.includes("coverage"))
  const flowQueue = roundRobin(ordered.filter((t) => t.kind === "flow"), false)
  const flowSlots = Math.min(flowQueue.length, Math.floor(config.flowGoalShare * config.maxGoalsTotal))
  const entryTake = Math.min(entryQueue.length, config.maxGoalsTotal - flowSlots)
  const flowTake = Math.min(flowQueue.length, config.maxGoalsTotal - entryTake)
  const chosen = [...entryQueue.slice(0, entryTake), ...flowQueue.slice(0, flowTake)]
  const dropped = [...entryQueue.slice(entryTake), ...flowQueue.slice(flowTake)].map(
    (d): DroppedGoal => ({ targetId: d.targetId, question: d.question, reason: "over_cap" }),
  )
  return { chosen, dropped }
}

/** Đánh số G-01… theo thứ tự cuối và gắn các bước của mục tiêu vào từng goal. */
export const numberGoals = (chosen: readonly GoalDraft[], stepsByTarget: ReadonlyMap<string, ExecutionStep[]>): Goal[] =>
  chosen.map((d, i) => ({
    id: `G-${String(i + 1).padStart(2, "0")}`,
    entryCardId: d.entryCardId,
    steps: stepsByTarget.get(d.targetId)!,
    question: d.question,
    targetSteps: d.targetSteps,
    focusCardIds: d.focusCardIds,
    graphNames: d.graphNames,
    priors: [],
  }))
