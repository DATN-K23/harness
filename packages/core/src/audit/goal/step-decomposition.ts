import { StepKinds, type Card, type ContextItem, type Goal } from "@harness/protocol"
import type { GoalConfig } from "./goal-config"
import { type CardIndex, numberedCode } from "./card-index"
import { evaluativeTerms } from "./neutral-lint"
import type { GoalTarget } from "./targets"

export type ExecutionStep = Goal["steps"][number]

const languageLine = (config: GoalConfig) =>
  config.goalLanguage === "vi" ? "Write every \"action\" in Vietnamese." : "Write every \"action\" in English."

/** Phần khai báo biến state trong header, chỉ các dòng nhắc tới biến mà mục tiêu đọc/ghi. */
export const stateDeclarations = (index: CardIndex, target: GoalTarget): string[] => {
  const lines: string[] = []
  const vars = [...new Set([...target.reads, ...target.writes])]
  for (const v of vars) {
    const [contract, name] = v.split(".") as [string, string]
    const header = index.headerOf(contract)
    if (header === undefined) continue
    const pattern = new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`)
    header.code.split("\n").forEach((line, i) => {
      if (pattern.test(line) && !line.trim().startsWith("//")) lines.push(`${header.file}:${header.startLine + i}| ${line.trim()}`)
    })
  }
  return [...new Set(lines)]
}

const cardBlock = (card: Card) =>
  [`### ${card.id}${card.modifierNames.length > 0 ? `  [modifiers: ${card.modifierNames.join(", ")}]` : ""}`, numberedCode(card)].join("\n")

/** Request tách bước: prompt goal-steps.v1 là system, rồi 1 message chứa code có số dòng và metadata. */
export const stepItems = (index: CardIndex, target: GoalTarget, config: GoalConfig, systemPrompt: string): ContextItem[] => {
  const entry = index.byId.get(target.entryCardId)!
  const modifierCards = entry.modifiers.map((id) => index.byId.get(id)).filter((c): c is Card => c !== undefined)
  const decl = stateDeclarations(index, target)
  const content = [
    target.kind === "flow"
      ? `TARGET FLOW (${target.codeCardIds.length} functions in call/shared-state order; steps are anchored in the first one, lines ${entry.startLine}-${entry.endLine} of ${entry.file})`
      : `TARGET FUNCTION ${entry.id} (lines ${entry.startLine}-${entry.endLine} of ${entry.file})`,
    `Modifiers on the entry: ${entry.modifierNames.length > 0 ? entry.modifierNames.join(", ") : "none"}`,
    `State read (incl. internal helpers): ${target.reads.join(", ") || "none"}`,
    `State written (incl. internal helpers): ${target.writes.join(", ") || "none"}`,
    `Out-of-scope calls: ${target.externalCalls.join(", ") || "none"}`,
    `Card ids allowed in "calls": ${target.allowedCalls.join(", ") || "none"}`,
    "",
    "CODE",
    ...target.codeCardIds.map((id) => cardBlock(index.byId.get(id)!)),
    ...(modifierCards.length > 0 ? ["", "MODIFIERS", ...modifierCards.map(cardBlock)] : []),
    ...(decl.length > 0 ? ["", "STATE DECLARATIONS", ...decl] : []),
    "",
    languageLine(config),
  ].join("\n")
  return [
    { id: `${target.id}:steps:system`, turn: 0, type: "system_prompt", isPinned: true, content: systemPrompt },
    { id: `${target.id}:steps:input`, turn: 0, type: "candidate_finding", isPinned: true, content },
  ]
}

const asStrings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "").map((v) => v.trim()) : []

export interface StepCheck {
  value?: ExecutionStep[]
  problems: string[]
  warnings: string[]
}

/** Có bao nhiêu phần trăm dòng có code của thân hàm được các bước phủ. */
export const stepCoverage = (entry: Card, steps: readonly ExecutionStep[]): number => {
  const lines = entry.code.split("\n")
  const codeLines = lines
    .map((text, i) => ({ text: text.trim(), n: entry.startLine + i }))
    .filter(({ text }) => text !== "" && text !== "}" && text !== "{" && !text.startsWith("//") && !text.startsWith("*"))
  if (codeLines.length === 0) return 1
  const covered = codeLines.filter(({ n }) => steps.some((s) => n >= s.startLine && n <= s.endLine)).length
  return covered / codeLines.length
}

/**
 * Kiểm reply tách bước (plan 5.3). Lỗi cấu trúc -> `problems` (hỏi lại). Tên biến/lời gọi lạ -> bỏ, ghi `warnings`.
 */
export const checkSteps = (reply: Record<string, unknown>, index: CardIndex, target: GoalTarget, config: GoalConfig): StepCheck => {
  const entry = index.byId.get(target.entryCardId)!
  const problems: string[] = []
  const warnings: string[] = []
  const raw = reply.steps
  if (!Array.isArray(raw) || raw.length === 0) return { problems: ['"steps" must be a non-empty array'], warnings }
  if (raw.length > 10) problems.push(`at most 10 steps, got ${raw.length}`)
  const readSet = new Set(target.reads)
  const writeSet = new Set(target.writes)
  const callSet = new Set([...target.allowedCalls, ...target.externalCalls])
  const steps: ExecutionStep[] = []
  raw.slice(0, 10).forEach((item, i) => {
    const s = (item ?? {}) as Record<string, unknown>
    const n = i + 1
    const startLine = Number(s.startLine)
    const endLine = Number(s.endLine)
    if (s.n !== undefined && Number(s.n) !== n) problems.push(`step ${n}: "n" must be ${n} (steps numbered 1..m in order)`)
    if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || endLine < startLine) {
      problems.push(`step ${n}: startLine/endLine must be integers with endLine >= startLine`)
    } else if (startLine < entry.startLine || endLine > entry.endLine) {
      problems.push(`step ${n}: lines ${startLine}-${endLine} are outside the entry function (${entry.startLine}-${entry.endLine})`)
    }
    const action = typeof s.action === "string" ? s.action.trim() : ""
    if (action === "") problems.push(`step ${n}: "action" is empty`)
    const kind = s.kind
    if (typeof kind !== "string" || !(StepKinds as readonly string[]).includes(kind)) {
      problems.push(`step ${n}: "kind" must be one of ${StepKinds.join(", ")}`)
    }
    if (config.neutralLint) {
      const terms = evaluativeTerms(action)
      if (terms.length > 0) problems.push(`step ${n}: "action" must only describe what the code does; remove judgement words (${terms.join(", ")})`)
    }
    const keep = (values: string[], allowed: Set<string>, field: string) =>
      values.filter((v) => {
        if (allowed.has(v)) return true
        warnings.push(`step ${n}: bỏ ${field} lạ ${v}`)
        return false
      })
    steps.push({
      n,
      startLine,
      endLine,
      action,
      kind: kind as ExecutionStep["kind"],
      stateReads: keep(asStrings(s.stateReads), readSet, "stateReads"),
      stateWrites: keep(asStrings(s.stateWrites), writeSet, "stateWrites"),
      calls: keep(asStrings(s.calls), callSet, "calls"),
      guards: asStrings(s.guards),
    })
  })
  for (let i = 1; i < steps.length; i++) {
    if (steps[i]!.startLine < steps[i - 1]!.startLine) problems.push(`steps must be in line order (step ${i + 1} starts before step ${i})`)
  }
  if (problems.length > 0) return { problems, warnings }
  const coverage = stepCoverage(entry, steps)
  if (coverage < 0.7) warnings.push(`các bước chỉ phủ ${Math.round(coverage * 100)}% dòng code của hàm`)
  return { value: steps, problems, warnings }
}
