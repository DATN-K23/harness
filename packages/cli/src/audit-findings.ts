/**
 * Audit step B3: reads cards.json, goals.json and bundles.json of one run and writes findings.json. Calls a paid model.
 *
 *   bun run audit:findings -- --dir <run-folder> --store <snapshot-dir> [--max-tokens <n>]
 *
 * --max-tokens caps the whole step. Goals it leaves unanswered are counted in findings.json, and the exit code is 1.
 * The settings go under `hypo` in config.json before the first call; the entries of the other steps stay as they are.
 * The model comes from MODEL_BASE_URL, MODEL_NAME, MODEL_API_KEY and MODEL_REASONING_EFFORT.
 * findings.trace.json keeps every request, tool call and reply, also when the run stops halfway.
 */
import { existsSync } from "node:fs"
import { readFile, rename, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { CardsFileSchema, ReasoningEfforts, type ReasoningEffort } from "@harness/protocol"
import {
  DiskSourceSnapshot, FindingStageTokens, FindingWindowTokens, MultiTurnRunner, ProductionContextEngine, ToolRegistry,
  buildAuditFindings, createO200kTokenizer, loadPrompt, type FindingBuilderResult, type MultiTurnRunInput,
} from "@harness/core"
import { InMemoryRunStore } from "@harness/core/testing"
import { RealModelGateway } from "@harness/llm"
import { ConfigValidationError, ensureRootEnvLoaded } from "./config"

const AttemptTimeoutMs = 300_000
const RunTimeoutMs = 900_000

const modelFrom = (env: Record<string, string | undefined>) => {
  const read = (key: string) => env[key]?.trim() ?? ""
  const missing = ["MODEL_BASE_URL", "MODEL_NAME", "MODEL_API_KEY"].filter((key) => read(key) === "")
  if (missing.length > 0) throw new ConfigValidationError(`Missing in .env: ${missing.join(", ")}`, missing)
  const effort = read("MODEL_REASONING_EFFORT")
  if (effort !== "" && !(ReasoningEfforts as readonly string[]).includes(effort))
    throw new ConfigValidationError(`MODEL_REASONING_EFFORT must be one of ${ReasoningEfforts.join(", ")}`)
  return {
    baseURL: read("MODEL_BASE_URL"), name: read("MODEL_NAME"), apiKey: read("MODEL_API_KEY"),
    ...(effort === "" ? {} : { reasoningEffort: effort as ReasoningEffort }),
  }
}

type RunIds = { runId: string; snapshotId: string; repo: string }

/** Records the settings of this step in the config.json all steps of a run share (R1). */
const recordSettings = async (dir: string, { runId, snapshotId, repo }: RunIds, hypo: Record<string, unknown>) => {
  const file = join(dir, "config.json")
  const ids = { runId, snapshotId, repo }
  const saved: unknown = existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : ids
  if (saved === null || typeof saved !== "object" || Array.isArray(saved)) throw new Error("config.json must hold a JSON object")
  const config = saved as Record<string, unknown>
  for (const [key, value] of Object.entries(ids))
    if (config[key] !== value) throw new Error(`config.json belongs to another run: ${key} is ${String(config[key])}, cards.json says ${value}`)
  await writeFile(`${file}.tmp`, JSON.stringify({ ...config, hypo }, null, 2) + "\n")
  await rename(`${file}.tmp`, file)
}

export const runAuditFindings = async (
  options: { dir: string; store: string; maxTokens?: number },
  env: Record<string, string | undefined>,
): Promise<FindingBuilderResult> => {
  const model = modelFrom(env)
  const maxStageTokens = options.maxTokens ?? FindingStageTokens
  if (!Number.isSafeInteger(maxStageTokens) || maxStageTokens < 1) throw new Error("--max-tokens must be a positive whole number")
  const out = join(options.dir, "findings.json")
  const trace = join(options.dir, "findings.trace.json")
  // A paid result is never overwritten.
  for (const file of [out, trace]) if (existsSync(file)) throw new Error(`${file} already exists; move it away before running again`)
  const read = async (name: string): Promise<unknown> => JSON.parse(await readFile(join(options.dir, name), "utf8"))
  const [cards, goals, bundles] = await Promise.all([read("cards.json"), read("goals.json"), read("bundles.json")])
  const ids = CardsFileSchema.parse(cards)
  const { snapshotId } = ids
  await recordSettings(options.dir, ids, {
    model: model.name, endpointHost: new URL(model.baseURL).host, reasoningEffort: model.reasoningEffort ?? null,
    maxStageTokens, windowLimitTokens: FindingWindowTokens, attemptTimeoutMs: AttemptTimeoutMs, runTimeoutMs: RunTimeoutMs,
    promptDigests: { find: loadPrompt("audit-find.v1").digest, refute: loadPrompt("audit-refute.v1").digest },
  })

  const store = new InMemoryRunStore({ clock: { nowMs: Date.now } })
  const snapshot = new DiskSourceSnapshot({ storageDir: options.store, snapshotId })
  const inner = new MultiTurnRunner({
    store, snapshot, secrets: [model.apiKey],
    gateway: new RealModelGateway({
      apiKey: model.apiKey, model: model.name, baseURL: model.baseURL, timeoutMs: AttemptTimeoutMs,
      reasoningEffort: model.reasoningEffort,
    }),
    registry: new ToolRegistry({ snapshot, snapshotId, secrets: [model.apiKey] }),
    contextEngine: new ProductionContextEngine(createO200kTokenizer()),
  })
  const finished: { runId: string; output?: string }[] = []
  const runner = {
    execute: async (input: MultiTurnRunInput) => {
      const result = await inner.execute(input)
      finished.push({ runId: result.runId, output: result.output })
      return result
    },
  }
  try {
    const result = await buildAuditFindings({ cards, goals, bundles }, {
      runner, model: model.name, maxStageTokens,
      options: {
        profileId: model.name,
        providerProfile: {
          outputTokensField: "max_tokens", maxContextTokens: FindingWindowTokens,
          ...(model.reasoningEffort === undefined ? {} : { reasoningEffort: model.reasoningEffort }),
        },
        limits: { wallClockTimeoutMs: RunTimeoutMs },
      },
    })
    await writeFile(out, JSON.stringify(result.artifact, null, 2) + "\n")
    return result
  } finally {
    if (finished.length > 0) {
      const runs = await Promise.all(finished.map(async (run) => ({ ...run, events: await store.loadEvents({ runId: run.runId }) })))
      await writeFile(trace, JSON.stringify(runs, null, 2) + "\n")
    }
  }
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { dir: { type: "string" }, store: { type: "string" }, "max-tokens": { type: "string" } } })
    if (!values.dir || !values.store) throw new Error("audit:findings needs --dir <run-folder> and --store <snapshot-dir>")
    ensureRootEnvLoaded()
    const { artifact, diagnostics } = await runAuditFindings({
      dir: resolve(values.dir), store: resolve(values.store),
      ...(values["max-tokens"] === undefined ? {} : { maxTokens: Number(values["max-tokens"]) }),
    }, process.env)
    console.log(JSON.stringify({ findings: artifact.findings.map((finding) => finding.title), ...diagnostics }, null, 2))
    if (diagnostics.truncated || diagnostics.goals.some((goal) => goal.status !== "ok")) process.exitCode = 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
