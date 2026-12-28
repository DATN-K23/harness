import type { CardsFile, GoalsFile } from "@harness/protocol"

/**
 * Scorer B1 (plan mục 9). CHỈ scorer đọc cases.json; B1 không bao giờ nhận dữ liệu này (R2).
 * Chấm theo trùng vùng code (symbol `Contract.hàm`), không so câu chữ với `goal` của dataset.
 * Chỉ chỉnh B1 trên split dev; val đo 1 lần; không đụng test (R3).
 */
export interface GoalEvalCase {
  id: string
  target_entrypoint: string
  required_functions: string[]
}

export interface GoalEvalCaseRow {
  caseId: string
  target: string
  inScope: boolean
  selected: boolean
  entryHit: boolean
  focusHit: boolean
  focusRequiredRecall: number
  multiContract: boolean
  flowHit: boolean
}

export interface GoalEvalReport {
  cases: GoalEvalCaseRow[]
  outOfScopeCases: string[]
  metrics: {
    inScopeCases: number
    selectionCeiling: number | null
    entryHit: number | null
    focusHit: number | null
    focusRequiredRecall: number | null
    contractCoverage: number | null
    flowHit: number | null
    onTargetRate: number | null
    goals: number
  }
}

const ratio = (num: number, den: number) => (den === 0 ? null : num / den)

/** Đọc mảng case tối thiểu từ cases.json (bỏ qua mọi trường khác, kể cả `assumptions`). */
export const parseGoalEvalCases = (raw: unknown): GoalEvalCase[] => {
  if (!Array.isArray(raw)) throw new Error("cases.json phải là một mảng")
  return raw.map((c, i) => {
    const r = (c ?? {}) as Record<string, unknown>
    if (typeof r.id !== "string" || typeof r.target_entrypoint !== "string" || !Array.isArray(r.required_functions)) {
      throw new Error(`case ${i} thiếu id/target_entrypoint/required_functions`)
    }
    return { id: r.id, target_entrypoint: r.target_entrypoint, required_functions: r.required_functions.filter((x): x is string => typeof x === "string") }
  })
}

export const scoreGoals = (input: {
  cards: CardsFile
  goals: GoalsFile
  cases: readonly GoalEvalCase[]
  /** Symbol các hàm khâu 1 chọn + hàm đầu các luồng (từ trace). Không có thì `selectionCeiling` = null. */
  selectedSymbols?: readonly string[]
}): GoalEvalReport => {
  const symbolOf = new Map(input.cards.cards.filter((c) => c.symbol !== undefined).map((c) => [c.id, c.symbol!]))
  const contractOfSymbol = (s: string) => s.slice(0, s.indexOf("."))
  const cardSymbols = new Set(symbolOf.values())
  const goalFocus = input.goals.goals.map((g) => new Set(g.focusCardIds.map((id) => symbolOf.get(id)).filter((s): s is string => s !== undefined)))
  const entrySymbols = new Set(input.goals.goals.map((g) => symbolOf.get(g.entryCardId)).filter((s): s is string => s !== undefined))
  const selected = input.selectedSymbols === undefined ? undefined : new Set(input.selectedSymbols)

  const rows: GoalEvalCaseRow[] = []
  const outOfScope: string[] = []
  for (const c of input.cases) {
    const inScope = cardSymbols.has(c.target_entrypoint)
    if (!inScope) outOfScope.push(c.id)
    const required = c.required_functions.filter((s) => cardSymbols.has(s))
    const requiredContracts = new Set(required.map(contractOfSymbol))
    const recall =
      required.length === 0 ? 0 : Math.max(0, ...goalFocus.map((f) => required.filter((s) => f.has(s)).length / required.length))
    const multiContract = requiredContracts.size >= 2
    const flowHit =
      multiContract &&
      goalFocus.some((f) => new Set([...f].map(contractOfSymbol).filter((ct) => requiredContracts.has(ct))).size >= 2)
    rows.push({
      caseId: c.id,
      target: c.target_entrypoint,
      inScope,
      selected: selected?.has(c.target_entrypoint) ?? false,
      entryHit: entrySymbols.has(c.target_entrypoint),
      focusHit: goalFocus.some((f) => f.has(c.target_entrypoint)),
      focusRequiredRecall: recall,
      multiContract,
      flowHit,
    })
  }
  const scoped = rows.filter((r) => r.inScope)
  const multi = scoped.filter((r) => r.multiContract)

  const eligibleContracts = new Set(
    input.cards.cards
      .filter((c) => c.kind === "function" && (c.visibility === "public" || c.visibility === "external") && c.mutability !== "view" && c.mutability !== "pure" && c.writesState.length > 0)
      .map((c) => c.contract),
  )
  const goalContracts = new Set(goalFocus.flatMap((f) => [...f].map(contractOfSymbol)))
  const allRequired = new Set(input.cases.flatMap((c) => c.required_functions))
  const onTarget = goalFocus.filter((f) => [...f].some((s) => allRequired.has(s))).length

  return {
    cases: rows,
    outOfScopeCases: outOfScope,
    metrics: {
      inScopeCases: scoped.length,
      selectionCeiling: selected === undefined ? null : ratio(scoped.filter((r) => r.selected).length, scoped.length),
      entryHit: ratio(scoped.filter((r) => r.entryHit).length, scoped.length),
      focusHit: ratio(scoped.filter((r) => r.focusHit).length, scoped.length),
      focusRequiredRecall: scoped.length === 0 ? null : scoped.reduce((n, r) => n + r.focusRequiredRecall, 0) / scoped.length,
      contractCoverage: ratio([...eligibleContracts].filter((c) => goalContracts.has(c)).length, eligibleContracts.size),
      flowHit: ratio(multi.filter((r) => r.flowHit).length, multi.length),
      onTargetRate: ratio(onTarget, input.goals.goals.length),
      goals: input.goals.goals.length,
    },
  }
}
