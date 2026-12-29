import {
  AuditSchemaVersion,
  CardsFileSchema,
  checkAuditArtifactLinks,
  GoalsFileSchema,
  GraphsFileSchema,
  type CardsFile,
  type GoalsFile,
  type GraphsFile,
  type ModelGatewayPort,
} from "@harness/protocol"
import { loadPrompt } from "../../prompts/index"
import { buildCardIndex, cardTokens, type CardIndex } from "./card-index"
import { buildFlows, type Flow } from "./flow-builder"
import { goalConfigFlags, resolveGoalConfig, type GoalConfig } from "./goal-config"
import { allocateGoals, dedupeGoals, numberGoals, type DroppedGoal } from "./goal-postprocess"
import { checkGoals, synthesisItems, type GoalDraft } from "./goal-synthesis"
import { callJson, TokenBudget, type ModelCallTrace } from "./model-call"
import { checkSteps, stepItems, type ExecutionStep } from "./step-decomposition"
import { selectEntries, type EntrySelection } from "./entry-selection"
import { allowedFocusCards, buildTargets, type GoalTarget } from "./targets"

/**
 * B1 Goal (Audit giai đoạn 1): cards.json (+ graphs.json) -> goals.json. Không đọc/ghi đĩa: CLI lo phần đó.
 * Plan: project files `plans/b1-goal-plan-chi-tiet.md`. R2: hàm chỉ nhận card/graph, không có đường nào tới dataset.
 */
export const GoalStageProfileId = "audit-goal"

/** Đường dẫn không được xuất hiện trong snapshot code-only (R2, phòng hờ nếu Card lọt). */
const LeakPath = /(^|\/)(finding|findings|report|reports)\/|(^|\/)(cases\.json|CASES_LOG\.md|meta\.json)$/i

export const assertCodeOnlyCards = (cards: CardsFile) => {
  const leak = cards.cards.find((c) => LeakPath.test(c.file))
  if (leak !== undefined) throw new Error(`R2: cards.json chứa file ngoài snapshot code-only: ${leak.file}`)
}

export interface GoalStageInput {
  cards: CardsFile
  graphs?: GraphsFile
  config?: Partial<GoalConfig>
}

export interface GoalStageDeps {
  gateway: ModelGatewayPort
  /** Tên model ghi vào `producer.model` (R1). */
  model?: string
  secrets?: readonly string[]
  signal?: AbortSignal
}

export interface TargetTrace {
  targetId: string
  kind: GoalTarget["kind"]
  entryCardId: string
  codeCardIds: string[]
  status: "ok" | "skipped"
  reason?: string
  steps?: ExecutionStep[]
  drafts?: GoalDraft[]
  warnings: string[]
}

export interface GoalStageTrace {
  config: GoalConfig
  selection: EntrySelection
  flows: Flow[]
  targets: TargetTrace[]
  dropped: DroppedGoal[]
  calls: ModelCallTrace[]
  totals: { modelCalls: number; promptTokens: number; completionTokens: number; totalTokens: number; costUsd: number; truncated: boolean }
}

export interface GoalStagePlan {
  config: GoalConfig
  selection: EntrySelection
  flows: Flow[]
  targets: GoalTarget[]
  /** Ước tính thô (ký tự/4) cho 2 lượt gọi mỗi mục tiêu, chưa tính hỏi lại. */
  estimate: { modelCalls: number; promptTokens: number; completionTokens: number; totalTokens: number }
}

const StepsOutputGuess = 1_500
const SynthesisOutputGuess = 2_500

const prompts = () => ({ steps: loadPrompt("goal-steps.v1"), synthesis: loadPrompt("goal-synthesis.v1") })

const parseInputs = (input: GoalStageInput) => {
  const cards = CardsFileSchema.parse(input.cards)
  const graphs = input.graphs === undefined ? undefined : GraphsFileSchema.parse(input.graphs)
  assertCodeOnlyCards(cards)
  return { cards, graphs }
}

const prepare = (cards: CardsFile, config: GoalConfig) => {
  const index = buildCardIndex(cards)
  const selection = selectEntries(index, config)
  const flows = buildFlows(index, [...selection.selected, ...selection.overflow], selection.selected, config)
  const targets = buildTargets(index, selection.selected, flows, config)
  return { index, selection, flows, targets }
}

/** Dry-run: chọn hàm, dựng luồng, ước tính token. Không gọi model. */
export const planGoalStage = (input: GoalStageInput): GoalStagePlan => {
  const config = resolveGoalConfig(input.config)
  const { cards } = parseInputs(input)
  const { index, selection, flows, targets } = prepare(cards, config)
  const p = prompts()
  const sys = Math.ceil(p.steps.text.length / 4) + Math.ceil(p.synthesis.text.length / 4)
  let promptTokens = 0
  for (const t of targets) {
    const code = t.codeCardIds.reduce((n, id) => n + cardTokens(index.byId.get(id)!), 0)
    promptTokens += sys + 2 * code + 400 + StepsOutputGuess + config.neighborCap * 30
  }
  const completionTokens = targets.length * (StepsOutputGuess + SynthesisOutputGuess)
  return {
    config,
    selection,
    flows,
    targets,
    estimate: { modelCalls: targets.length * 2, promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
  }
}

const runTarget = async (
  target: GoalTarget,
  ctx: {
    index: CardIndex
    graphs: GraphsFile | undefined
    config: GoalConfig
    deps: GoalStageDeps
    runId: string
    budget: TokenBudget
    calls: ModelCallTrace[]
    prompts: ReturnType<typeof prompts>
  },
): Promise<TargetTrace> => {
  const { index, graphs, config, deps } = ctx
  const trace: TargetTrace = {
    targetId: target.id,
    kind: target.kind,
    entryCardId: target.entryCardId,
    codeCardIds: target.codeCardIds,
    status: "skipped",
    warnings: [],
  }
  const base = {
    gateway: deps.gateway,
    runId: ctx.runId,
    // RealModelGateway uses profileId as the provider model name.
    profileId: deps.model ?? GoalStageProfileId,
    maxOutputTokens: config.maxOutputTokens,
    temperature: config.temperature,
    maxRepairAttempts: config.maxRepairAttempts,
    budget: ctx.budget,
    secrets: deps.secrets ?? [],
    ...(deps.signal !== undefined ? { signal: deps.signal } : {}),
    record: (call: ModelCallTrace) => ctx.calls.push(call),
  }
  let stepWarnings: string[] = []
  const stepsOutcome = await callJson(
    { ...base, stepIndex: target.rank * 2 },
    "steps",
    target.id,
    stepItems(index, target, config, ctx.prompts.steps.text),
    (reply) => {
      const checked = checkSteps(reply, index, target, config)
      stepWarnings = checked.warnings
      return checked
    },
  )
  trace.warnings.push(...stepWarnings)
  if (!stepsOutcome.ok) return { ...trace, reason: `steps: ${stepsOutcome.reason}: ${stepsOutcome.detail}` }
  trace.steps = stepsOutcome.value

  const allowed = allowedFocusCards(index, target, config)
  let goalWarnings: string[] = []
  const goalsOutcome = await callJson(
    { ...base, stepIndex: target.rank * 2 + 1 },
    "synthesis",
    target.id,
    synthesisItems(index, target, stepsOutcome.value, allowed, graphs, config, ctx.prompts.synthesis.text),
    (reply) => {
      const checked = checkGoals(reply, index, target, stepsOutcome.value, allowed, graphs, config)
      goalWarnings = checked.warnings
      return checked
    },
  )
  trace.warnings.push(...goalWarnings)
  if (!goalsOutcome.ok) return { ...trace, reason: `synthesis: ${goalsOutcome.reason}: ${goalsOutcome.detail}` }
  return { ...trace, status: "ok", drafts: goalsOutcome.value }
}

/** Chạy `tasks` với tối đa `limit` việc cùng lúc; kết quả giữ đúng thứ tự đầu vào. */
const pool = async <T>(tasks: Array<() => Promise<T>>, limit: number): Promise<T[]> => {
  const results = new Array<T>(tasks.length)
  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++
      results[i] = await tasks[i]!()
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker))
  return results
}

export const runGoalStage = async (input: GoalStageInput, deps: GoalStageDeps): Promise<{ goals: GoalsFile; trace: GoalStageTrace }> => {
  const config = resolveGoalConfig(input.config)
  const { cards, graphs } = parseInputs(input)
  const usedGraphs = config.useGraphs ? graphs : undefined
  const { index, selection, flows, targets } = prepare(cards, config)
  const budget = new TokenBudget(config.maxStageTokens)
  const calls: ModelCallTrace[] = []
  const p = prompts()
  const ctx = { index, graphs: usedGraphs, config, deps, runId: cards.runId, budget, calls, prompts: p }

  const targetTraces = await pool(targets.map((t) => () => runTarget(t, ctx)), config.concurrency)
  deps.signal?.throwIfAborted()
  calls.sort((a, b) => (a.callId < b.callId ? -1 : a.callId > b.callId ? 1 : 0))

  const drafts = targetTraces.flatMap((t) => t.drafts ?? [])
  const deduped = dedupeGoals(drafts, targets)
  const allocated = allocateGoals(deduped.kept, targets, config)
  const stepsByTarget = new Map(targetTraces.filter((t) => t.steps !== undefined).map((t) => [t.targetId, t.steps!]))
  const goalList = numberGoals(allocated.chosen, stepsByTarget)

  const totals = calls.reduce(
    (acc, c) => ({
      ...acc,
      modelCalls: acc.modelCalls + 1,
      promptTokens: acc.promptTokens + c.usage.promptTokens,
      completionTokens: acc.completionTokens + c.usage.completionTokens,
      totalTokens: acc.totalTokens + c.usage.totalTokens,
      costUsd: acc.costUsd + c.usage.costUsd,
    }),
    { modelCalls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, truncated: false },
  )
  totals.truncated = targetTraces.some((t) => /^(steps|synthesis): budget:/.test(t.reason ?? ""))

  const goals = GoalsFileSchema.parse({
    schemaVersion: AuditSchemaVersion,
    runId: cards.runId,
    snapshotId: cards.snapshotId,
    repo: cards.repo,
    producer: {
      stage: "goal",
      ...(deps.model !== undefined ? { model: deps.model } : {}),
      flags: {
        ...goalConfigFlags(config),
        stepsPromptDigest: p.steps.digest,
        synthesisPromptDigest: p.synthesis.digest,
        inputTextFallback: cards.method === "text",
        graphsProvided: graphs !== undefined,
        entriesConsidered: selection.selected.length + selection.overflow.length,
        entriesSelected: selection.selected.length,
        flowsSelected: flows.length,
        targetsSkipped: targetTraces.filter((t) => t.status === "skipped").length,
        modelCalls: totals.modelCalls,
        totalTokens: totals.totalTokens,
        truncated: totals.truncated,
      },
    },
    goals: goalList,
  })
  const issues = checkAuditArtifactLinks({ cards, ...(graphs !== undefined ? { graphs } : {}), goals })
  if (issues.length > 0) throw new Error(`goals.json lệch cards/graphs: ${issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`)
  return {
    goals,
    trace: {
      config,
      selection,
      flows,
      targets: targetTraces,
      dropped: [...deduped.dropped, ...allocated.dropped],
      calls,
      totals,
    },
  }
}
