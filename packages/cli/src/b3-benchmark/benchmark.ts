/**
 * Simulated B3 benchmark over a fixed synthetic code-comprehension dataset.
 * No network call: every model is a deterministic scripted profile over the same ten tasks and prompts.
 */
import { digestOf, FindingRepairInstruction, FindingRunTokens, FindingStageTokens, buildAuditFindings, buildFindingPrompt } from "@harness/core"
import {
  BundlesFileSchema, CardsFileSchema, GoalsFileSchema,
  type BundlesFile, type CardsFile, type GoalsFile, type ModelUsage,
} from "@harness/protocol"
import type { MultiTurnRunInput, MultiTurnRunResult } from "@harness/core"

export type InputTier = "short" | "medium" | "long"

export interface BenchmarkTask {
  id: string
  goalId: string
  tier: InputTier
  filePath: string
  contract: string
  fn: string
  code: string
  lines: number
  evidenceLine: number
  question: string
  keyword: string
  expectedSymbol: string
}

interface TaskSeed {
  fn: string
  question: string
  keyword: string
  evidence: string
  code: string
}

const seeds: TaskSeed[] = [
  {
    fn: "setOwner", question: "Does setOwner change privileged ownership without an access check?",
    keyword: "access", evidence: "owner = next",
    code: "function setOwner(address next) external {\n  owner = next;\n}",
  },
  {
    fn: "withdraw", question: "Does withdraw call the recipient before clearing its balance?",
    keyword: "reentran", evidence: ".call{value",
    code: "function withdraw() external {\n  uint256 amount = balances[msg.sender];\n  (bool ok, ) = msg.sender.call{value: amount}(\"\");\n  require(ok, \"send failed\");\n  balances[msg.sender] = 0;\n}",
  },
  {
    fn: "pull", question: "Does pull ignore the return value of transferFrom?",
    keyword: "unchecked", evidence: "transferFrom",
    code: "function pull(address token, address from, uint256 amount) external {\n  IERC20(token).transferFrom(from, address(this), amount);\n}",
  },
  {
    fn: "bid", question: "Can a bid be accepted at the exact auction end time?",
    keyword: "auction", evidence: "block.timestamp > auctionEndTime",
    code: "function bid(uint256 auctionEndTime) external payable {\n  require(block.timestamp > auctionEndTime, \"ended\");\n  highestBid = msg.value;\n}",
  },
  {
    fn: "reward", question: "Does reward divide before multiplying and lose precision?",
    keyword: "round", evidence: "amount / shares",
    code: "function reward(uint256 amount, uint256 shares) external pure returns (uint256) {\n  return amount / shares;\n}",
  },
  {
    fn: "initialize", question: "Can initialize be called by anyone to set the owner?",
    keyword: "initial", evidence: "owner = next",
    code: "function initialize(address next) external {\n  owner = next;\n}",
  },
  {
    fn: "execute", question: "Does execute forward arbitrary calldata through delegatecall?",
    keyword: "delegatecall", evidence: "target.delegatecall",
    code: "function execute(address target, bytes calldata data) external {\n  (bool ok, ) = target.delegatecall(data);\n  require(ok, \"call failed\");\n}",
  },
  {
    fn: "batchTransfer", question: "Does batchTransfer trust the length of the amounts array?",
    keyword: "length", evidence: "to.length",
    code: "function batchTransfer(address[] calldata to, uint256[] calldata amounts) external {\n  for (uint256 i = 0; i < to.length; i++) {\n    balances[to[i]] += amounts[i];\n  }\n}",
  },
  {
    fn: "setFee", question: "Does setFee allow an unbounded fee value?",
    keyword: "fee", evidence: "feeBps = next",
    code: "function setFee(uint256 next) external onlyOwner {\n  feeBps = next;\n}",
  },
  {
    fn: "claim", question: "Does claim rely on exact equality with block.timestamp?",
    keyword: "deadline", evidence: "block.timestamp == deadline",
    code: "function claim(uint256 deadline) external {\n  require(block.timestamp == deadline, \"not claim time\");\n  claimed[msg.sender] = true;\n}",
  },
]

const pad2 = (value: number) => String(value).padStart(2, "0")
const tierOf = (index: number): InputTier => index < 3 ? "short" : index < 6 ? "medium" : "long"
const filler = (tier: InputTier, index: number) => {
  const count = tier === "short" ? 0 : tier === "medium" ? 18 : 140
  return Array.from({ length: count }, (_, i) =>
    `function helper${pad2(index + 1)}_${i}(uint256 value) external pure returns (uint256) {\n  return value + ${i + 1};\n}`).join("\n")
}

export const benchmarkTasks = (): BenchmarkTask[] => seeds.map((seed, index) => {
  const tier = tierOf(index)
  const contract = `Bench${pad2(index + 1)}`
  const filePath = `src/${contract}.sol`
  const body = filler(tier, index)
  const code = body === "" ? seed.code : `${seed.code}\n${body}`
  const lines = code.split("\n")
  const evidenceLine = lines.findIndex((line) => line.includes(seed.evidence)) + 1
  if (evidenceLine < 1) throw new Error(`benchmark task ${index + 1} has no evidence line`)
  return {
    id: `T-${pad2(index + 1)}`, goalId: `G-${pad2(index + 1)}`, tier, filePath, contract, fn: seed.fn,
    code, lines: lines.length, evidenceLine, question: seed.question, keyword: seed.keyword,
    expectedSymbol: `${contract}.${seed.fn}`,
  }
})

export interface BenchmarkInputs {
  tasks: BenchmarkTask[]
  cards: CardsFile
  goals: GoalsFile
  bundles: BundlesFile
  prompts: string[]
  promptDigests: string[]
  datasetDigest: string
}

export const buildBenchmarkInputs = (): BenchmarkInputs => {
  const tasks = benchmarkTasks()
  const cards: CardsFile = CardsFileSchema.parse({
    schemaVersion: 1, runId: "b3-benchmark", snapshotId: "b3-benchmark-snapshot", repo: "b3-benchmark",
    producer: { stage: "card" }, method: "slither",
    cards: tasks.map((task) => ({
      id: `${task.filePath}:${task.contract}.${task.fn}()`, kind: "function", symbol: task.expectedSymbol,
      contract: task.contract, file: task.filePath, startLine: 1, endLine: task.lines, code: task.code,
      visibility: "external", mutability: "nonpayable", tokenEstimate: Math.ceil(task.code.length / 4),
    })),
  })
  const goals: GoalsFile = GoalsFileSchema.parse({
    schemaVersion: 1, runId: cards.runId, snapshotId: cards.snapshotId, repo: cards.repo,
    producer: { stage: "goal" },
    goals: tasks.map((task) => ({
      id: task.goalId, entryCardId: `${task.filePath}:${task.contract}.${task.fn}()`,
      steps: [{ n: 1, startLine: task.evidenceLine, endLine: task.evidenceLine, action: `Inspect ${task.fn}`, kind: "Other" as const }],
      question: task.question, targetSteps: [1], focusCardIds: [`${task.filePath}:${task.contract}.${task.fn}()`],
    })),
  })
  const bundles: BundlesFile = BundlesFileSchema.parse({
    schemaVersion: 1, runId: cards.runId, snapshotId: cards.snapshotId, repo: cards.repo,
    producer: { stage: "gather" },
    bundles: tasks.map((task) => {
      const id = `${task.filePath}:${task.contract}.${task.fn}()`
      const estimate = cards.cards.find((card) => card.id === id)!.tokenEstimate
      return { goalId: task.goalId, cards: [{ id, why: [{ source: "focus" as const }] }], tokenEstimate: estimate, tokenBudget: Math.max(8192, estimate) }
    }),
  })
  const prompts = tasks.map((_, index) => buildFindingPrompt(cards, goals.goals[index]!, bundles.bundles[index]!))
  return {
    tasks, cards, goals, bundles, prompts,
    promptDigests: prompts.map((prompt) => digestOf(prompt)),
    datasetDigest: digestOf({ tasks: tasks.map((task) => ({ id: task.id, tier: task.tier, code: task.code, question: task.question })) }),
  }
}

export interface ProfileBehaviors {
  wrongTasks?: readonly string[]
  invalidFirstTasks?: readonly string[]
  longReplyTasks?: readonly string[]
  cancelledTasks?: readonly string[]
  failedTasks?: readonly string[]
  exhaustedTasks?: readonly string[]
}

export interface SimulatedProfile {
  id: string
  description: string
  inputCostPerMTok: number
  outputCostPerMTok: number
  behaviors: ProfileBehaviors
}

export const simulatedProfiles: readonly SimulatedProfile[] = [
  { id: "sim-accurate", description: "trả lời đúng cả 10 tác vụ", inputCostPerMTok: 0.2, outputCostPerMTok: 0.8, behaviors: {} },
  {
    id: "sim-verbose", description: "trả lời dài bất thường ở T-09 và bỏ sót T-04",
    inputCostPerMTok: 0.5, outputCostPerMTok: 1.5, behaviors: { wrongTasks: ["T-04"], longReplyTasks: ["T-09"] },
  },
  {
    id: "sim-repair", description: "sai định dạng lần đầu ở T-02 và T-07 rồi sửa đúng",
    inputCostPerMTok: 0.2, outputCostPerMTok: 0.8, behaviors: { invalidFirstTasks: ["T-02", "T-07"] },
  },
  {
    id: "sim-unreliable", description: "hủy T-08, lỗi dịch vụ T-09, hết ngân sách T-10",
    inputCostPerMTok: 0.3, outputCostPerMTok: 1.0,
    behaviors: { cancelledTasks: ["T-08"], failedTasks: ["T-09"], exhaustedTasks: ["T-10"] },
  },
]

export interface BenchmarkOptions {
  runs?: number
  models?: readonly string[]
  maxRunTokens?: number
  maxStageTokens?: number
  maxSearchRepairs?: number
  git?: { commit: string; dirty?: boolean | null }
}

export interface Summary {
  mean: number
  median: number
  stddev: number
}

/** Descriptive statistics across measurement runs; population standard deviation, n = 0 gives zeroes. */
export const summarize = (values: readonly number[]): Summary => {
  const n = values.length
  if (n === 0) return { mean: 0, median: 0, stddev: 0 }
  if (values.every((value) => value === values[0])) return { mean: values[0]!, median: values[0]!, stddev: 0 }
  const sorted = [...values].sort((a, b) => a - b)
  const mean = values.reduce((sum, value) => sum + value, 0) / n
  const median = n % 2 === 1 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2
  const stddev = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / n)
  return { mean, median, stddev }
}

interface TaskUsage { tokens: number; costUsd: number; calls: number }

class SimulatedRunner {
  readonly usageByTask = new Map<string, TaskUsage>()
  readonly prompts: string[] = []
  constructor(
    private readonly profile: SimulatedProfile,
    private readonly input: BenchmarkInputs,
    private readonly runIndex = 1,
  ) {}

  private record(task: BenchmarkTask, usage: ModelUsage) {
    const current = this.usageByTask.get(task.id) ?? { tokens: 0, costUsd: 0, calls: 0 }
    this.usageByTask.set(task.id, {
      tokens: current.tokens + usage.totalTokens, costUsd: current.costUsd + usage.costUsd, calls: current.calls + 1,
    })
  }

  private usage(prompt: string, content: string): ModelUsage {
    const promptTokens = Math.max(1, Math.ceil(prompt.length / 4))
    // Deterministic per-run output variation lets repeated measurements exercise mean/median/stddev.
    const outputScale = 1 + (this.runIndex - 1) * 0.07
    const completionTokens = Math.max(1, Math.ceil((content.length / 4) * outputScale))
    const costUsd = (promptTokens / 1_000_000) * this.profile.inputCostPerMTok +
      (completionTokens / 1_000_000) * this.profile.outputCostPerMTok
    return { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens, costUsd, pricing: "priced" }
  }

  private claim(task: BenchmarkTask, oversized = false) {
    const attack = oversized ? "A".repeat(70_000) : "An attacker calls the entry point with crafted arguments."
    return {
      title: `Synthetic ${task.keyword} flaw in ${task.fn}`, severity: "HIGH", confidence: "HIGH",
      targetSymbols: [task.expectedSymbol],
      rootCause: `The ${task.keyword} check in ${task.fn} is unsafe.`,
      attack, impact: "Funds or privileged state can be corrupted.",
      citesEvidence: [{ filePath: task.filePath, startLine: task.evidenceLine, endLine: task.evidenceLine, explanation: "synthetic vulnerable line" }],
    }
  }

  private result(run: MultiTurnRunInput, task: BenchmarkTask, state: MultiTurnRunResult["state"], fields: {
    output?: string; terminalReason?: MultiTurnRunResult["terminalReason"]; error?: string; usage: ModelUsage
    observedLimits?: MultiTurnRunResult["observedLimits"]
  }): MultiTurnRunResult {
    this.record(task, fields.usage)
    return {
      runId: run.runId ?? `sim-${task.id}`, state, stepsExecuted: 1, toolCallsExecuted: 0, latencyMs: 0,
      observedLimits: fields.observedLimits ?? [], usage: fields.usage,
      ...(fields.output === undefined ? {} : { output: fields.output }),
      ...(fields.terminalReason === undefined ? {} : { terminalReason: fields.terminalReason }),
      ...(fields.error === undefined ? {} : { error: fields.error }),
    }
  }

  async execute(run: MultiTurnRunInput): Promise<MultiTurnRunResult> {
    this.prompts.push(run.prompt)
    const task = this.input.tasks.find((entry) => run.prompt.includes(entry.filePath))
    if (task === undefined) throw new Error("simulated model received a prompt without a benchmark task")
    const review = run.prompt.includes("## Report to check")
    const repair = run.prompt.includes(FindingRepairInstruction)
    const zero: ModelUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, pricing: "priced" }
    const behaviors = this.profile.behaviors
    if (review) {
      const content = JSON.stringify({ result: "holds", reason: "The synthetic finding is supported by the code.", guard: null })
      return this.result(run, task, "completed", { output: content, usage: this.usage(run.prompt, content) })
    }
    if (behaviors.exhaustedTasks?.includes(task.id)) {
      return this.result(run, task, "budget_exhausted", { terminalReason: "total_tokens", observedLimits: ["total_tokens"], usage: zero })
    }
    const invalid = !repair && (behaviors.invalidFirstTasks?.includes(task.id) ?? false)
    const wrong = !invalid && (behaviors.wrongTasks?.includes(task.id) ?? false)
    const oversized = !invalid && !wrong && (behaviors.longReplyTasks?.includes(task.id) ?? false)
    const content = invalid
      ? "I read the function and will explain the concern in prose instead of the requested JSON object."
      : JSON.stringify({ findings: wrong ? [] : [this.claim(task, oversized)] })
    const planned = this.usage(run.prompt, content)
    const budget = run.limits?.totalTokenBudget
    if (budget !== undefined && planned.totalTokens > budget) {
      return this.result(run, task, "budget_exhausted", { terminalReason: "total_tokens", observedLimits: ["total_tokens"], usage: zero })
    }
    if (behaviors.cancelledTasks?.includes(task.id)) {
      const usage = this.usage(run.prompt, "partial")
      return this.result(run, task, "cancelled", { terminalReason: "cancelled_by_user", usage })
    }
    if (behaviors.failedTasks?.includes(task.id)) {
      const usage = this.usage(run.prompt, "failed")
      return this.result(run, task, "failed", { terminalReason: "provider_permanent", error: "synthetic provider failure", usage })
    }
    return this.result(run, task, "completed", { output: content, usage: planned })
  }
}

export interface TaskResult {
  id: string
  goalId: string
  tier: InputTier
  promptDigest: string
  inputChars: number
  status: string
  answered: boolean
  correct: boolean
  retries: number
  calls: number
  tokens: number
  costUsd: number
}

export interface RunResult {
  run: number
  answered: number
  correct: number
  total: number
  completionRate: number
  qualityOnAnswered: number
  totalTokens: number
  costUsd: number
  retries: number
  tasks: TaskResult[]
}

export interface ModelReport {
  id: string
  description: string
  inputCostPerMTok: number
  outputCostPerMTok: number
  runs: RunResult[]
  stats: {
    completionRate: Summary
    qualityOnAnswered: Summary
    totalTokens: Summary
    costUsd: Summary
    retries: Summary
  }
}

export interface BenchmarkReport {
  schemaVersion: 1
  dataset: {
    digest: string
    tasks: Array<{ id: string; goalId: string; tier: InputTier; inputChars: number; promptDigest: string }>
  }
  config: {
    runs: number
    maxRunTokens: number
    maxStageTokens: number
    maxSearchRepairs: number
    models: Array<Pick<SimulatedProfile, "id" | "description" | "inputCostPerMTok" | "outputCostPerMTok" | "behaviors">>
  }
  git: { commit: string; dirty: boolean | null }
  models: ModelReport[]
}

const positiveInt = (value: number, name: string) => {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be a positive whole number`)
}
const nonNegativeInt = (value: number, name: string) => {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a non-negative whole number`)
}

export const runBenchmark = async (options: BenchmarkOptions = {}): Promise<BenchmarkReport> => {
  const runs = options.runs ?? 3
  const maxRunTokens = options.maxRunTokens ?? FindingRunTokens
  const maxStageTokens = options.maxStageTokens ?? FindingStageTokens
  const maxSearchRepairs = options.maxSearchRepairs ?? 1
  positiveInt(runs, "runs")
  positiveInt(maxRunTokens, "maxRunTokens")
  positiveInt(maxStageTokens, "maxStageTokens")
  nonNegativeInt(maxSearchRepairs, "maxSearchRepairs")
  const ids = options.models ?? simulatedProfiles.map((profile) => profile.id)
  if (ids.length === 0) throw new Error("benchmark needs at least one model")
  const profiles = ids.map((id) => {
    const profile = simulatedProfiles.find((entry) => entry.id === id)
    if (profile === undefined) throw new Error(`unknown simulated model: ${id}`)
    return profile
  })
  const input = buildBenchmarkInputs()
  const modelReports: ModelReport[] = []
  for (const profile of profiles) {
    const measured: RunResult[] = []
    for (let runIndex = 1; runIndex <= runs; runIndex++) {
      const simulator = new SimulatedRunner(profile, input, runIndex)
      const { artifact, diagnostics } = await buildAuditFindings(
        { cards: input.cards, goals: input.goals, bundles: input.bundles },
        {
          runner: { execute: (run) => simulator.execute(run) }, model: profile.id,
          maxStageTokens, maxSearchRepairs,
          options: { limits: { totalTokenBudget: maxRunTokens } },
        },
      )
      const tasks: TaskResult[] = input.tasks.map((task, index) => {
        const goal = diagnostics.goals[index]!
        const entry = simulator.usageByTask.get(task.id) ?? { tokens: 0, costUsd: 0, calls: 0 }
        const accepted = artifact.findings.filter((finding) => finding.goalIds.includes(task.goalId))
        const text = (finding: typeof accepted[number]) =>
          `${finding.title} ${finding.rootCause} ${finding.attack} ${finding.impact}`.toLowerCase()
        const correct = goal.status === "ok" && accepted.some((finding) =>
          finding.targetSymbols.includes(task.expectedSymbol) && text(finding).includes(task.keyword))
        return {
          id: task.id, goalId: task.goalId, tier: task.tier, promptDigest: input.promptDigests[index]!,
          inputChars: input.prompts[index]!.length, status: goal.status, answered: goal.status === "ok", correct,
          retries: goal.retries ?? 0, calls: entry.calls, tokens: entry.tokens, costUsd: entry.costUsd,
        }
      })
      const answered = tasks.filter((task) => task.answered).length
      const correct = tasks.filter((task) => task.correct).length
      measured.push({
        run: runIndex, answered, correct, total: tasks.length,
        completionRate: answered / tasks.length,
        qualityOnAnswered: answered === 0 ? 0 : correct / answered,
        totalTokens: diagnostics.totalTokens, costUsd: diagnostics.costUsd,
        retries: tasks.reduce((sum, task) => sum + task.retries, 0),
        tasks,
      })
    }
    modelReports.push({
      id: profile.id, description: profile.description,
      inputCostPerMTok: profile.inputCostPerMTok, outputCostPerMTok: profile.outputCostPerMTok,
      runs: measured,
      stats: {
        completionRate: summarize(measured.map((run) => run.completionRate)),
        qualityOnAnswered: summarize(measured.map((run) => run.qualityOnAnswered)),
        totalTokens: summarize(measured.map((run) => run.totalTokens)),
        costUsd: summarize(measured.map((run) => run.costUsd)),
        retries: summarize(measured.map((run) => run.retries)),
      },
    })
  }
  return {
    schemaVersion: 1,
    dataset: {
      digest: input.datasetDigest,
      tasks: input.tasks.map((task, index) => ({
        id: task.id, goalId: task.goalId, tier: task.tier,
        inputChars: input.prompts[index]!.length, promptDigest: input.promptDigests[index]!,
      })),
    },
    config: {
      runs, maxRunTokens, maxStageTokens, maxSearchRepairs,
      models: profiles.map((profile) => ({
        id: profile.id, description: profile.description,
        inputCostPerMTok: profile.inputCostPerMTok, outputCostPerMTok: profile.outputCostPerMTok,
        behaviors: profile.behaviors,
      })),
    },
    git: { commit: options.git?.commit ?? "unknown", dirty: options.git?.dirty ?? null },
    models: modelReports,
  }
}
