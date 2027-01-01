/**
 * Runs Audit Mode phase 1 from end to end: Card, Graph, B1, B2, B3, Judge. Calls a paid model.
 *
 *   bun run audit:run -- --dir runs/<run-id> --store <snapshot-dir> [--snapshot <id> --repo <contest>] [--max-tokens <n>] [--max-run-tokens <n>] [--repair-attempts <n>] [--max-steps <n>] [--max-tool-calls <n>]
 *
 * A step whose file is already in the run folder is reused, never paid for again; move the file away to redo the step.
 * --snapshot and --repo are needed only when cards.json has to be built. --max-tokens caps B3.
 * run.json tells what happened. The record of an earlier session in the same folder is kept as run-<session-id>.json.
 */
import { existsSync } from "node:fs"
import { copyFile, mkdir, readFile, rename, rm } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import {
  BundlesFileSchema, CardsFileSchema, FindingsFileSchema, GoalsFileSchema, GraphsFileSchema, checkAuditArtifactLinks,
  type AuditArtifacts, type ModelGatewayPort,
} from "@harness/protocol"
import { DiskSourceSnapshot, FindingRunTokens, FindingStageTokens, buildAuditBundles, buildCards, cardToolchainDir, loadCardConfig } from "@harness/core"
import { runArchitectureExport } from "./architecture/export"
import { architectureEnv, createModelGateway } from "./architecture/io"
import { ArchitectureExecutionError } from "./architecture/telemetry"
import { graphFailure, type GraphFailure } from "./graph-failure"
import { runArchitectureBuild } from "./architecture/main"
import { modelFrom, runAuditFindings } from "./audit-findings"
import { abortable, writeWhole } from "./audit-io"
import { runAuditJudge } from "./audit-judge"
import { runAuditGoalCommand } from "./commands/audit-goal"
import { ensureRootEnvLoaded, loadRuntimeConfig } from "./config"
import { redactSecrets } from "./redaction"

/** B2's default of 4,096 cannot hold the cross-contract goals of Fjord (docs/audit/b2-handover/README.md). */
const BundleTokenBudget = 8_192
/** The longest the settings allow: a reasoning model often needs more than the usual 30 seconds. */
const AttemptTimeoutMs = 300_000

type Env = Record<string, string | undefined>
export type AuditStepName = "card" | "graph" | "goal" | "gather" | "hypo" | "judge"

export interface AuditStepRecord {
  status: "pending" | "running" | "done" | "partial" | "failed" | "cancelled" | "not_applicable"
  /** The file was already there, so nothing was run or paid. */
  reused?: boolean
  startedAt?: string
  endedAt?: string
  /** null: not measured. */
  tokens?: number | null
  /** What was counted: `total` = `ok` + `failed`. */
  counts?: Record<string, number>
  error?: string
  failure?: GraphFailure
}

export interface AuditRunRecord {
  sessionId: string
  /** Still `running` with an old `updatedAt`: the session was killed. */
  status: "running" | "completed" | "partial" | "failed" | "cancelled"
  startedAt: string
  updatedAt: string
  endedAt?: string
  runId: string
  snapshotId?: string
  repo?: string
  settings: Record<string, string | number | null>
  steps: Record<AuditStepName, AuditStepRecord>
}

export interface AuditRunOptions {
  dir: string
  store: string
  snapshotId?: string
  repo?: string
  maxTokens?: number
  maxRunTokens?: number
  searchRepairAttempts?: number
  maxSteps?: number
  maxToolCalls?: number
}

interface StepInput extends AuditRunOptions {
  env: Env
  signal: AbortSignal
  print: (line: string) => void
  sessionId: string
}

/** Runs one step, which writes its own file into the run folder. Returns the tokens it used, null when unknown. */
type Step = (input: StepInput) => Promise<number | null>

const readJson = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, "utf8"))

/** Stops the calls of a cancelled run and adds up what the others cost. */
const metered = (gateway: ModelGatewayPort, signal: AbortSignal) => {
  const inner = abortable(gateway, signal)
  const meter = {
    tokens: 0,
    gateway: {
      executeAttempt: async (request, own) => {
        const response = await inner.executeAttempt(request, own)
        meter.tokens += response.usage.totalTokens
        return response
      },
    } satisfies ModelGatewayPort,
  }
  return meter
}

const steps: Record<AuditStepName, Step> = {
  card: async ({ dir, store, snapshotId, repo, signal }) => {
    if (snapshotId === undefined || repo === undefined) throw new Error("cards.json is missing; building it needs --snapshot and --repo")
    // No text fallback: every later step is paid for, and cards cut without the compiler carry no reliable state data.
    const { artifact } = await buildCards({
      storageDir: store, snapshotId, repo, runId: basename(dir), toolchainDir: cardToolchainDir(), config: loadCardConfig()[repo],
      textFallback: false, signal,
    })
    await writeWhole(join(dir, "cards.json"), artifact)
    return 0
  },
  graph: async ({ dir, env, signal }) => {
    const cards = join(dir, "cards.json")
    const { method } = CardsFileSchema.parse(await readJson(cards))
    const gateway = abortable(createModelGateway(loadRuntimeConfig(architectureEnv(env))), signal)
    const input = join(dir, "architecture")
    const { telemetry } = await runArchitectureBuild(
      ["--cards", cards, "--out", input, "--verify-evidence", ...(method === "slither" ? ["--slither"] : [])], { env, gateway, silent: true })
    // The exporter only writes whole new folders, so its files are moved in afterwards; graphs.json last, as it marks the step done.
    const out = join(dir, "architecture-export")
    await runArchitectureExport(["--cards", cards, "--input", input, "--out", out], { silent: true })
    if (!existsSync(join(dir, "config.json"))) await copyFile(join(out, "config.json"), join(dir, "config.json"))
    await copyFile(join(out, "coverage.json"), join(dir, "coverage.json"))
    await rename(join(out, "graphs.json"), join(dir, "graphs.json"))
    await rm(out, { recursive: true, force: true })
    return telemetry.currentUsage.totalTokens
  },
  goal: async ({ dir, env, signal }) => {
    const errors: string[] = []
    const meters: ReturnType<typeof metered>[] = []
    const code = await runAuditGoalCommand(["--run", dir], {
      env, signal, stdout: () => {}, stderr: (line) => errors.push(line),
      gatewayFactory: () => {
        const meter = metered(createModelGateway(loadRuntimeConfig(env)), signal)
        meters.push(meter)
        return meter.gateway
      },
    })
    if (code !== 0) throw new Error(errors.join("\n") || `audit-goal ended with exit code ${code}`)
    return meters.reduce((sum, meter) => sum + meter.tokens, 0)
  },
  gather: async ({ dir, env, signal }) => {
    const config = loadRuntimeConfig(env)
    const meter = metered(createModelGateway(config), signal)
    const [cards, graphs, goals] = await Promise.all(["cards", "graphs", "goals"].map((name) => readJson(join(dir, `${name}.json`))))
    await buildAuditBundles({ cards, graphs, goals }, {
      gateway: meter.gateway, model: config.modelName, profileId: config.modelName, runsDir: dirname(dir), options: { tokenBudget: BundleTokenBudget },
    }, signal)
    return meter.tokens
  },
  hypo: async ({ dir, store, maxTokens, maxRunTokens, searchRepairAttempts, maxSteps, maxToolCalls, env, signal, sessionId }) => {
    // Left by a stopped session: paid for, so kept, but it must not block this one.
    const trace = join(dir, "findings.trace.json")
    if (existsSync(trace)) await rename(trace, join(dir, `findings.trace-before-${sessionId}.json`))
    return (await runAuditFindings({ dir, store, maxTokens, maxRunTokens, searchRepairAttempts, maxSteps, maxToolCalls, signal }, env)).diagnostics.totalTokens
  },
  judge: async ({ dir, store, env, signal, print }) => (await runAuditJudge({ dir, store, signal }, env, print)).totalTokens,
}

const files = { card: "cards", graph: "graphs", goal: "goals", gather: "bundles", hypo: "findings" } as const

/** Every file of the run folder that exists, checked one by one and against each other. */
const readArtifacts = async (dir: string) => {
  const read = async <T>(name: string, schema: { parse(value: unknown): T }): Promise<T | undefined> => {
    if (!existsSync(join(dir, `${name}.json`))) return undefined
    try {
      return schema.parse(await readJson(join(dir, `${name}.json`)))
    } catch (error) {
      throw new Error(`${name}.json cannot be used: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const found = {
    cards: await read("cards", CardsFileSchema), graphs: await read("graphs", GraphsFileSchema), goals: await read("goals", GoalsFileSchema),
    bundles: await read("bundles", BundlesFileSchema), findings: await read("findings", FindingsFileSchema),
  }
  const { cards } = found
  if (cards === undefined) {
    const later = Object.entries(found).filter(([, value]) => value !== undefined).map(([name]) => `${name}.json`)
    if (later.length > 0) throw new Error(`cards.json is missing, but ${later.join(", ")} is there; a new cards.json may not fit it`)
    return found
  }
  if (cards.runId !== basename(dir)) throw new Error(`The run folder must be named ${cards.runId}, like the runId in cards.json`)
  const issues = checkAuditArtifactLinks({ ...found, cards } satisfies AuditArtifacts)
  if (issues.length > 0) throw new Error(`The files do not belong together: ${issues.slice(0, 5).map((issue) => `${issue.file}.${issue.path}: ${issue.message}`).join("; ")}`)
  return found
}
type Artifacts = Awaited<ReturnType<typeof readArtifacts>>

const flag = (flags: Record<string, unknown> | undefined, name: string) => (typeof flags?.[name] === "number" ? (flags[name] as number) : 0)

/** What a step achieved, read from its file alone, so a reused step is reported exactly like a fresh one. */
const countsOf = (name: AuditStepName, found: Artifacts): Record<string, number> => {
  const of = (total: number, failed: number, more: Record<string, number> = {}) => ({ total, ok: total - failed, failed, ...more })
  if (name === "card") return of(found.cards!.cards.length, 0)
  if (name === "graph") return of(found.graphs!.graphs.length, 0)
  if (name === "goal") {
    const { goals, producer: { flags } } = found.goals!
    const targets = flag(flags, "entriesSelected") + flag(flags, "flowsSelected")
    return of(targets === 0 ? goals.length : targets, flag(flags, "targetsSkipped"), { goals: goals.length })
  }
  // A failed ranking still gives a bundle, built from the goal's own cards.
  if (name === "gather") return of(found.bundles!.bundles.length, 0, { rankingFailures: flag(found.bundles!.producer.flags, "graphRankFailureCount") })
  const { findings, producer } = found.findings!
  if (name === "hypo") return of(found.goals!.goals.length, flag(producer.flags, "unansweredGoals"), { findings: findings.length })
  const labelled = (verdict: string) => findings.filter((finding) => finding.judge?.verdict === verdict).length
  return of(findings.length, findings.filter((finding) => finding.judge === undefined).length,
    { valid: labelled("valid"), invalid: labelled("invalid"), unverified: labelled("unverified") })
}

const statusOf = (counts: Record<string, number>): "done" | "partial" | "failed" => {
  if (counts.total! > 0 && counts.ok === 0) return "failed"
  // Without a goal no code is examined, so a run that finds nothing must not look clean.
  return counts.failed! > 0 || (counts.rankingFailures ?? 0) > 0 || counts.goals === 0 ? "partial" : "done"
}

/** Nothing for this step to work on, which is a result and not an error. */
const hasNoWork = (name: AuditStepName, found: Artifacts) =>
  name === "judge" ? (found.findings?.findings.length ?? 0) === 0 : (name === "gather" || name === "hypo") && found.goals!.goals.length === 0

// shortcut: two sessions in one folder at the same time are not kept apart, add a lock file when runs are started by a program.
export const runAudit = async (
  options: AuditRunOptions,
  env: Env,
  deps: { signal?: AbortSignal; print?: (line: string) => void; steps?: Partial<Record<AuditStepName, Step>> } = {},
): Promise<AuditRunRecord> => {
  const dir = resolve(options.dir)
  const store = resolve(options.store)
  const print = deps.print ?? (() => {})
  const signal = deps.signal ?? new AbortController().signal
  const runners = { ...steps, ...deps.steps }
  const secrets = [env.MODEL_API_KEY, env.OPENCODE_GO_API_KEY].filter((key): key is string => !!key)
  // run.json is meant to be shared: no key and no path of this machine.
  const clean = (error: unknown) =>
    [[dir, "<run>"], [store, "<store>"], [homedir(), "~"]].reduce(
      (text, [path, name]) => text!.replaceAll(path!, name!).replaceAll(path!.replaceAll("\\", "/"), name!),
      redactSecrets(error instanceof Error ? error.message : String(error), secrets))!

  // Everything that can be wrong before the first paid call, checked while nothing has been written yet.
  const model = modelFrom(env)
  loadRuntimeConfig(env)
  if (options.maxTokens !== undefined && (!Number.isSafeInteger(options.maxTokens) || options.maxTokens < 1))
    throw new Error("--max-tokens must be a positive whole number")
  if (options.maxRunTokens !== undefined && (!Number.isSafeInteger(options.maxRunTokens) || options.maxRunTokens < 1))
    throw new Error("--max-run-tokens must be a positive whole number")
  if (options.searchRepairAttempts !== undefined && (!Number.isInteger(options.searchRepairAttempts) || options.searchRepairAttempts < 0))
    throw new Error("--repair-attempts must be a non-negative whole number")
  if (options.maxSteps !== undefined && (!Number.isSafeInteger(options.maxSteps) || options.maxSteps < 1))
    throw new Error("--max-steps must be a positive whole number")
  if (options.maxToolCalls !== undefined && (!Number.isSafeInteger(options.maxToolCalls) || options.maxToolCalls < 1))
    throw new Error("--max-tool-calls must be a positive whole number")
  let found = await readArtifacts(dir)
  for (const [name, given, saved] of [["--snapshot", options.snapshotId, found.cards?.snapshotId], ["--repo", options.repo, found.cards?.repo]] as const)
    if (given !== undefined && saved !== undefined && given !== saved) throw new Error(`${name} is ${given}, but cards.json says ${saved}`)
  const snapshotId = found.cards?.snapshotId ?? options.snapshotId
  if (snapshotId === undefined || (found.cards === undefined && options.repo === undefined))
    throw new Error("cards.json is missing; building it needs --snapshot and --repo")
  try {
    await new DiskSourceSnapshot({ storageDir: store, snapshotId }).listFiles({ snapshotId })
  } catch (error) {
    throw new Error(`Snapshot ${snapshotId} cannot be opened in --store: ${clean(error)}`)
  }

  await mkdir(dir, { recursive: true })
  const file = join(dir, "run.json")
  if (existsSync(file)) {
    const { sessionId } = (await readJson(file)) as { sessionId?: unknown }
    await rename(file, join(dir, `run-${typeof sessionId === "string" && /^[\w-]+$/.test(sessionId) ? sessionId : crypto.randomUUID()}.json`))
  }
  const now = () => new Date().toISOString()
  const record: AuditRunRecord = {
    sessionId: crypto.randomUUID(), status: "running", startedAt: now(), updatedAt: now(),
    runId: basename(dir), snapshotId, repo: found.cards?.repo ?? options.repo,
    settings: {
      model: model.name, endpointHost: new URL(model.baseURL).host, reasoningEffort: model.reasoningEffort ?? null,
      attemptTimeoutMs: AttemptTimeoutMs, bundleTokenBudget: BundleTokenBudget, maxFindingTokens: options.maxTokens ?? FindingStageTokens,
      maxFindingRunTokens: options.maxRunTokens ?? FindingRunTokens,
      maxFindingSteps: options.maxSteps ?? 10,
      maxFindingToolCalls: options.maxToolCalls ?? 20,
      searchRepairAttempts: options.searchRepairAttempts ?? 1,
    },
    steps: {
      card: { status: "pending" }, graph: { status: "pending" }, goal: { status: "pending" },
      gather: { status: "pending" }, hypo: { status: "pending" }, judge: { status: "pending" },
    },
  }
  const save = async () => {
    record.updatedAt = now()
    await writeWhole(file, record)
  }
  await save()

  const input: StepInput = {
    ...options, dir, store, signal, print, sessionId: record.sessionId,
    env: { ...env, MODEL_TIMEOUT_MS: String(AttemptTimeoutMs), ARCHITECTURE_TIMEOUT_MS: String(AttemptTimeoutMs) },
  }
  for (const name of Object.keys(record.steps) as AuditStepName[]) {
    const step = record.steps[name]
    if (name !== "card" && hasNoWork(name, found)) {
      step.status = "not_applicable"
      await save()
      continue
    }
    const ready = name === "judge" ? found.findings!.findings.every((finding) => finding.judge !== undefined) : found[files[name]] !== undefined
    if (ready) step.reused = true
    else {
      Object.assign(step, { status: "running", startedAt: now() })
      await save()
      print(`== ${name}`)
    }
    try {
      signal.throwIfAborted()
      if (!ready) {
        step.tokens = await runners[name](input)
        signal.throwIfAborted()
        found = await readArtifacts(dir)
        if (name !== "judge" && found[files[name]] === undefined) throw new Error(`${files[name]}.json was not written`)
      }
      step.counts = countsOf(name, found)
      step.status = statusOf(step.counts)
    } catch (error) {
      step.status = signal.aborted ? "cancelled" : "failed"
      if (!signal.aborted) step.error = clean(error)
      if (name === "graph" && error instanceof ArchitectureExecutionError) {
        const failure = graphFailure(error.telemetry)
        if (failure) {
          step.failure = failure
          step.tokens = failure.unknownUsageCalls ? null : failure.knownUsage.totalTokens
        }
      }
    }
    if (!ready) step.endedAt = now()
    await save()
    print(`${name}: ${step.status}${step.reused ? " (reused)" : ""} ${JSON.stringify(step.counts ?? {})}${step.error ? ` ${step.error}` : ""}`)
    if (step.status === "cancelled" || step.status === "failed") break
  }

  const outcomes = Object.entries(record.steps)
  const has = (status: AuditStepRecord["status"]) => outcomes.some(([, step]) => step.status === status)
  // Findings without a label are still a result, so a failed Judge does not make the whole run fail.
  record.status = has("cancelled") ? "cancelled"
    : outcomes.some(([name, step]) => step.status === "failed" && name !== "judge") ? "failed"
      : has("partial") || has("failed") ? "partial" : "completed"
  record.endedAt = now()
  await save()
  return record
}

if (import.meta.main) {
  const controller = new AbortController()
  process.once("SIGINT", () => controller.abort())
  try {
    const { values } = parseArgs({ options: {
      dir: { type: "string" }, store: { type: "string" }, snapshot: { type: "string" }, repo: { type: "string" }, "max-tokens": { type: "string" },
      "max-run-tokens": { type: "string" }, "repair-attempts": { type: "string" }, "max-steps": { type: "string" },
      "max-tool-calls": { type: "string" },
    } })
    if (!values.dir || !values.store) throw new Error("audit:run needs --dir <run-folder> and --store <snapshot-dir>")
    ensureRootEnvLoaded()
    const { status } = await runAudit({
      dir: values.dir, store: values.store, snapshotId: values.snapshot, repo: values.repo,
      ...(values["max-tokens"] === undefined ? {} : { maxTokens: Number(values["max-tokens"]) }),
      ...(values["max-run-tokens"] === undefined ? {} : { maxRunTokens: Number(values["max-run-tokens"]) }),
      ...(values["repair-attempts"] === undefined ? {} : { searchRepairAttempts: Number(values["repair-attempts"]) }),
      ...(values["max-steps"] === undefined ? {} : { maxSteps: Number(values["max-steps"]) }),
      ...(values["max-tool-calls"] === undefined ? {} : { maxToolCalls: Number(values["max-tool-calls"]) }),
    }, process.env, { signal: controller.signal, print: console.log })
    console.log(`Run ${status}; details in ${join(values.dir, "run.json")}`)
    process.exitCode = status === "completed" ? 0 : status === "cancelled" ? 130 : 1
  } catch (error) {
    console.error(redactSecrets(error instanceof Error ? error.message : String(error), process.env.MODEL_API_KEY ? [process.env.MODEL_API_KEY] : []))
    process.exitCode = 1
  }
}
