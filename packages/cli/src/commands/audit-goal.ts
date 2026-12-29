import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { CardsFileSchema, GoalsFileSchema, GraphsFileSchema, type ModelGatewayPort } from "@harness/protocol"
import { DefaultGoalConfig, parseGoalEvalCases, planGoalStage, resolveGoalConfig, runGoalStage, scoreGoals, type GoalConfig } from "@harness/core"
import { RealModelGateway } from "@harness/llm"
import { RuntimeConfigSchema } from "../config"
import { redactSecrets } from "../redaction"

/**
 * B1 Goal (Audit giai đoạn 1). Không dùng DB: chỉ đọc/ghi JSON trong `runs/<id>/`.
 *   audit-goal --run <dir> [--dry-run] [--set key=value]...
 *   audit-goal-score --run <dir> --cases <cases.json>
 * `audit-goal` không có tham số nào trỏ tới dataset (R2). Mọi tuỳ chọn đổi kết quả đi qua `--set` và được ghi vào
 * goals.json producer.flags (R1).
 */
export const AuditGoalHelp = `
Usage:
  bun run packages/cli/src/index.ts audit-goal --run <runs/id> [--dry-run] [--set key=value]...
  bun run packages/cli/src/index.ts audit-goal-score --run <runs/id> --cases <cases.json>

audit-goal reads <run>/cards.json (+ graphs.json if present) and writes <run>/goals.json and <run>/trace/goal/.
--dry-run prints the chosen functions, flows and a token estimate without calling the model.
--set keys (defaults): ${Object.entries(DefaultGoalConfig).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(",") : v}`).join(" ")}
audit-goal-score writes <run>/eval/goal-eval.json. Only the scorer reads cases.json.
`.trim()

type Io = { stdout: (m: string) => void; stderr: (m: string) => void }
export interface AuditGoalDeps extends Io {
  env: Record<string, string | undefined>
  gatewayFactory?: (model: string) => ModelGatewayPort
  signal?: AbortSignal
}

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"))

const writeJsonAtomic = (path: string, value: unknown) => {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp-${process.pid}`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`)
  renameSync(tmp, path)
}

/** `--set key=value`: kiểu lấy theo giá trị mặc định của khoá. */
export const parseGoalSets = (sets: readonly string[]): Partial<GoalConfig> => {
  const out: Record<string, unknown> = {}
  for (const item of sets) {
    const eq = item.indexOf("=")
    const key = item.slice(0, eq)
    const raw = item.slice(eq + 1)
    if (eq <= 0 || !(key in DefaultGoalConfig)) throw new Error(`--set ${item}: unknown key (see --help)`)
    const def = (DefaultGoalConfig as unknown as Record<string, unknown>)[key]
    if (Array.isArray(def)) out[key] = raw.split(",").map((s) => s.trim()).filter(Boolean)
    else if (typeof def === "number") {
      const n = Number(raw)
      if (raw === "" || Number.isNaN(n)) throw new Error(`--set ${key}: expected a number`)
      out[key] = n
    } else if (typeof def === "boolean") {
      if (raw !== "true" && raw !== "false") throw new Error(`--set ${key}: expected true or false`)
      out[key] = raw === "true"
    } else out[key] = raw
  }
  return out as Partial<GoalConfig>
}

/** Gateway thật từ biến MODEL_* (không cần DATABASE_URL; giá trị giả chỉ để dùng chung bộ kiểm cấu hình). */
const realGateway = (env: Record<string, string | undefined>, secrets: string[]) => {
  const c = RuntimeConfigSchema.parse({
    databaseUrl: "unused-by-audit-goal",
    providerName: env.PROVIDER_NAME ?? "openai-compatible",
    modelName: env.MODEL_NAME,
    modelApiKey: env.MODEL_API_KEY,
    modelBaseUrl: env.MODEL_BASE_URL ?? env.OPENAI_BASE_URL,
    modelTimeoutMs: env.MODEL_TIMEOUT_MS,
    modelOutputTokensField: env.MODEL_OUTPUT_TOKENS_FIELD,
    modelReasoningEffort: env.MODEL_REASONING_EFFORT,
    modelInputCostPerMTok: env.MODEL_INPUT_COST_PER_MTOK,
    modelOutputCostPerMTok: env.MODEL_OUTPUT_COST_PER_MTOK,
    snapshotDir: "unused-by-audit-goal",
  })
  const gateway = new RealModelGateway({
    apiKey: c.modelApiKey,
    model: c.modelName,
    outputTokensField: c.modelOutputTokensField,
    reasoningEffort: c.modelReasoningEffort,
    inputCostPerMTok: c.modelInputCostPerMTok,
    outputCostPerMTok: c.modelOutputCostPerMTok,
    baseURL: c.modelBaseUrl,
    timeoutMs: c.modelTimeoutMs,
    secrets,
  })
  return { gateway, model: c.modelName }
}

const loadInputs = (runDir: string) => {
  const cardsPath = join(runDir, "cards.json")
  if (!existsSync(cardsPath)) throw new Error(`missing ${cardsPath}`)
  const cards = CardsFileSchema.parse(readJson(cardsPath))
  const graphsPath = join(runDir, "graphs.json")
  const graphs = existsSync(graphsPath) ? GraphsFileSchema.parse(readJson(graphsPath)) : undefined
  return { cards, graphs }
}

export async function runAuditGoalCommand(argv: string[], deps: AuditGoalDeps): Promise<number> {
  const secrets = deps.env.MODEL_API_KEY ? [deps.env.MODEL_API_KEY] : []
  const controller = new AbortController()
  const cancel = () => controller.abort()
  process.once("SIGINT", cancel)
  deps.signal?.addEventListener("abort", cancel)
  try {
    const { values } = parseArgs({
      args: argv,
      options: { run: { type: "string" }, "dry-run": { type: "boolean" }, set: { type: "string", multiple: true }, help: { type: "boolean", short: "h" } },
    })
    if (values.help) return void deps.stdout(AuditGoalHelp), 0
    if (!values.run) throw new Error("audit-goal requires --run <dir>")
    const runDir = resolve(values.run)
    const config = resolveGoalConfig(parseGoalSets(values.set ?? []))
    const { cards, graphs } = loadInputs(runDir)
    const input = { cards, ...(graphs !== undefined ? { graphs } : {}), config }

    if (values["dry-run"]) {
      const plan = planGoalStage(input)
      deps.stdout(
        JSON.stringify(
          {
            selected: plan.selection.selected.map((e) => ({ cardId: e.cardId, weight: e.weight, reasons: e.reasons })),
            overflow: plan.selection.overflow.map((e) => e.cardId),
            uncoveredContracts: plan.selection.uncoveredContracts,
            flows: plan.flows.map((f) => ({ id: f.id, kind: f.kind, cardIds: f.cardIds })),
            targets: plan.targets.length,
            estimate: plan.estimate,
          },
          null,
          2,
        ),
      )
      return 0
    }

    const { gateway, model } = deps.gatewayFactory
      ? { gateway: deps.gatewayFactory(deps.env.MODEL_NAME ?? "fake"), model: deps.env.MODEL_NAME ?? "fake" }
      : realGateway(deps.env, secrets)
    const { goals, trace } = await runGoalStage(input, { gateway, model, secrets, signal: controller.signal })
    const { calls, ...rest } = trace
    writeJsonAtomic(join(runDir, "trace", "goal", "trace.json"), rest)
    writeJsonAtomic(join(runDir, "trace", "goal", "calls.json"), calls)
    writeJsonAtomic(join(runDir, "goals.json"), goals)
    deps.stdout(
      JSON.stringify({ goals: goals.goals.length, targetsSkipped: goals.producer.flags.targetsSkipped, modelCalls: trace.totals.modelCalls, totalTokens: trace.totals.totalTokens, truncated: trace.totals.truncated }),
    )
    return 0
  } catch (error) {
    deps.stderr(`Error: ${redactSecrets(error instanceof Error ? error.message : String(error), secrets)}`)
    return controller.signal.aborted ? 130 : 1
  } finally {
    process.off("SIGINT", cancel)
    deps.signal?.removeEventListener("abort", cancel)
  }
}

export function runAuditGoalScoreCommand(argv: string[], io: Io): number {
  try {
    const { values } = parseArgs({ args: argv, options: { run: { type: "string" }, cases: { type: "string" }, help: { type: "boolean", short: "h" } } })
    if (values.help) return void io.stdout(AuditGoalHelp), 0
    if (!values.run || !values.cases) throw new Error("audit-goal-score requires --run <dir> and --cases <cases.json>")
    const runDir = resolve(values.run)
    const { cards } = loadInputs(runDir)
    const goals = GoalsFileSchema.parse(readJson(join(runDir, "goals.json")))
    const tracePath = join(runDir, "trace", "goal", "trace.json")
    let selectedSymbols: string[] | undefined
    if (existsSync(tracePath)) {
      const t = readJson(tracePath) as { selection?: { selected?: { cardId: string }[] }; flows?: { cardIds: string[] }[] }
      const symbol = new Map(cards.cards.map((c) => [c.id, c.symbol]))
      const ids = [...(t.selection?.selected ?? []).map((e) => e.cardId), ...(t.flows ?? []).map((f) => f.cardIds[0]!)]
      selectedSymbols = ids.map((id) => symbol.get(id)).filter((s): s is string => s !== undefined)
    }
    const report = scoreGoals({ cards, goals, cases: parseGoalEvalCases(readJson(resolve(values.cases))), ...(selectedSymbols ? { selectedSymbols } : {}) })
    writeJsonAtomic(join(runDir, "eval", "goal-eval.json"), report)
    io.stdout(JSON.stringify(report.metrics))
    return 0
  } catch (error) {
    io.stderr(`Error: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}
