import type { Card, ContextItem, GraphsFile } from "@harness/protocol"
import type { GoalConfig } from "./goal-config"
import { type CardIndex, numberedCode } from "./card-index"
import type { ExecutionStep } from "./step-decomposition"
import type { GoalTarget } from "./targets"

export const GoalScopes = ["single_step", "cross_step", "cross_function"] as const
export type GoalScope = (typeof GoalScopes)[number]

/** Goal nháp của 1 mục tiêu, trước khi bỏ trùng/chia trần. `scope/priority/rationale` chỉ nằm ở trace. */
export interface GoalDraft {
  targetId: string
  entryCardId: string
  question: string
  targetSteps: number[]
  focusCardIds: string[]
  graphNames: string[]
  scope: GoalScope
  priority: number
  rationale: string
}

export const MaxQuestionChars = 600

const focusLine = (card: Card) => {
  const parts = [card.id, card.kind]
  if (card.visibility !== undefined) parts.push(card.visibility)
  if (card.writesState.length > 0) parts.push(`writes ${card.writesState.join(",")}`)
  return parts.join(" | ")
}

const priorsSection = (config: GoalConfig) =>
  config.knowledgeGrounding === "none" ? "none (no past-bug retrieval in this run: rely on the code itself)" : "none"

/** Request sinh goal theo bố cục 4 phần của proposal 3.4.5 (+ danh sách focus và bản đồ). */
export const synthesisItems = (
  index: CardIndex,
  target: GoalTarget,
  steps: readonly ExecutionStep[],
  allowed: readonly Card[],
  graphs: GraphsFile | undefined,
  config: GoalConfig,
  systemPrompt: string,
): ContextItem[] => {
  const entry = index.byId.get(target.entryCardId)!
  const views = config.useGraphs && graphs !== undefined ? graphs.graphs.map((g) => `${g.name}: ${g.focus}`) : []
  const content = [
    "1. TARGET",
    target.kind === "flow" ? `Flow starting at ${entry.id} through ${target.codeCardIds.length} functions` : `Function ${entry.id}`,
    `Modifiers: ${entry.modifierNames.join(", ") || "none"}`,
    `State written: ${target.writes.join(", ") || "none"}`,
    `Out-of-scope calls: ${target.externalCalls.join(", ") || "none"}`,
    ...target.codeCardIds.map((id) => {
      const card = index.byId.get(id)!
      return `### ${card.id}\n${numberedCode(card)}`
    }),
    "",
    "2. STEPS",
    ...steps.map((s) => `- Step ${s.n} (L${s.startLine}-L${s.endLine}, ${s.kind}): ${s.action}`),
    "",
    "3. PRIOR BUGS",
    priorsSection(config),
    "",
    "4. ALLOWED FOCUS CARDS",
    ...allowed.map(focusLine),
    "",
    "5. VIEWS",
    ...(views.length > 0 ? views : ["none"]),
    "",
    `Propose at most ${config.maxGoalsPerEntry} goals. Write every "question" and "rationale" in ${config.goalLanguage === "vi" ? "Vietnamese" : "English"}.`,
  ].join("\n")
  return [
    { id: `${target.id}:synthesis:system`, turn: 0, type: "system_prompt", isPinned: true, content: systemPrompt },
    { id: `${target.id}:synthesis:input`, turn: 0, type: "candidate_finding", isPinned: true, content },
  ]
}

export interface SynthesisCheck {
  value?: GoalDraft[]
  problems: string[]
  warnings: string[]
}

const ints = (value: unknown): number[] => (Array.isArray(value) ? value.map(Number).filter((n) => Number.isInteger(n)) : [])
const strs = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter((v) => v !== "") : []

/**
 * Kiểm reply sinh goal (plan 6.3). Mã card bịa, bước lạ, bản đồ lạ: bỏ phần tử, ghi `warnings`. Câu hỏi rỗng/quá dài
 * hoặc không còn goal nào dùng được: `problems` (hỏi lại).
 */
export const checkGoals = (
  reply: Record<string, unknown>,
  index: CardIndex,
  target: GoalTarget,
  steps: readonly ExecutionStep[],
  allowed: readonly Card[],
  graphs: GraphsFile | undefined,
  config: GoalConfig,
): SynthesisCheck => {
  const problems: string[] = []
  const warnings: string[] = []
  const raw = reply.goals
  if (!Array.isArray(raw)) return { problems: ['"goals" must be an array'], warnings }
  const stepNs = new Set(steps.map((s) => s.n))
  const allowedIds = new Set(allowed.map((c) => c.id))
  const graphNames = new Set(config.useGraphs && graphs !== undefined ? graphs.graphs.map((g) => g.name) : [])
  const drafts: GoalDraft[] = []
  raw.forEach((item, i) => {
    const g = (item ?? {}) as Record<string, unknown>
    const label = `goal ${i + 1}`
    const question = typeof g.question === "string" ? g.question.trim() : ""
    if (question === "") return void problems.push(`${label}: "question" is empty`)
    if (question.length > MaxQuestionChars) return void problems.push(`${label}: "question" is longer than ${MaxQuestionChars} characters`)
    const targetSteps = [...new Set(ints(g.targetSteps))].filter((n) => {
      if (stepNs.has(n)) return true
      warnings.push(`${label}: bỏ bước lạ ${n}`)
      return false
    })
    if (targetSteps.length === 0) return void warnings.push(`${label}: bỏ goal vì không còn targetSteps hợp lệ`)
    const focus = [...new Set(strs(g.focusCardIds))].filter((id) => {
      if (!index.byId.has(id)) {
        warnings.push(`${label}: bỏ mã card không có trong cards.json: ${id}`)
        return false
      }
      if (!allowedIds.has(id)) warnings.push(`${label}: mã card ${id} có thật nhưng ngoài danh sách được phép`)
      return true
    })
    const focusCardIds = [target.entryCardId, ...focus.filter((id) => id !== target.entryCardId)]
    const names = [...new Set(strs(g.graphNames))].filter((name) => {
      if (graphNames.has(name)) return true
      warnings.push(`${label}: bỏ bản đồ lạ ${name}`)
      return false
    })
    const scope = (GoalScopes as readonly string[]).includes(String(g.scope)) ? (g.scope as GoalScope) : target.kind === "flow" ? "cross_function" : "cross_step"
    const priority = Math.min(10, Math.max(1, Math.round(Number(g.priority)) || 5))
    drafts.push({
      targetId: target.id,
      entryCardId: target.entryCardId,
      question,
      targetSteps: targetSteps.sort((a, b) => a - b),
      focusCardIds,
      graphNames: names,
      scope,
      priority,
      rationale: typeof g.rationale === "string" ? g.rationale.trim() : "",
    })
  })
  if (problems.length > 0) return { problems, warnings }
  if (drafts.length === 0) return { problems: ["no usable goal: each goal needs a question, valid targetSteps and focus ids from the list"], warnings }
  const kept = drafts.sort((a, b) => b.priority - a.priority).slice(0, config.maxGoalsPerEntry)
  if (kept.length < drafts.length) warnings.push(`cắt ${drafts.length - kept.length} goal vượt maxGoalsPerEntry`)
  return { value: kept, problems, warnings }
}
