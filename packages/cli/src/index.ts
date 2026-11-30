import { unavailableVerification } from "@harness/core/verification"
import { parseArgs } from "node:util"
import { resolve } from "node:path"
import type { ModelGatewayPort, ReasoningEffort, RunStorePort } from "@harness/protocol"
import { DEFAULT_MAX_READ_LINES, DiskSourceSnapshot, EventBus, JudgeDefaultLimits, MultiTurnRunner, SharedContextWindowTokens, SnapshotIngestion, claimMarkdown, PassThroughContextEngine, ProductionContextEngine, ProductionSecurityFilter, createIdGenerator, systemIdSources, createO200kTokenizer, SnapshotManager, ToolRegistry } from "@harness/core"
import type { SnapshotManifest } from "@harness/core"
import { DefaultRetryConfig, ReasoningEfforts } from "@harness/protocol"
import { InMemoryRunStore, ScriptedModelGateway, textResponse, toolCallResponse } from "@harness/core/testing"
import { PostgresRunStore } from "@harness/schema"
import { priceUsage, RealModelGateway } from "@harness/llm"
import {
  ConfigValidationError,
  ensureRootEnvLoaded,
  findRepositoryRoot,
  loadRuntimeConfig,
  type RuntimeConfig,
} from "./config"
import { executeRepoAddCommand } from "./commands/repo"
import { executeRunCommand } from "./commands/run"
import { executeSnapshotListCommand } from "./commands/snapshot"
import { executeViewCommand } from "./commands/view"
import { createJudgeLiveTrace } from "./judge-live-trace"
import { redactSecrets } from "./redaction"
import { createProductionHealthHandler, localAuthorization, startProductionJudgeHandler, startProductionLocalServer } from "@harness/server"
import { waitForServerShutdown } from "./server-lifecycle"
import { judgeViaServer } from "./commands/judge"
import { runJudgeFixture } from "./commands/judge-fixture"
import { ensureSharedServer, findSharedServer, runSharedDaemon, type ServerContextFlags } from "./shared-server"
import { runSharedCommand, serveSharedCommand } from "./shared-commands"

export * from "./config"
export * from "./redaction"
export * from "./commands/run"
export * from "./commands/view"
export * from "./commands/repo"
export * from "./commands/snapshot"

/** The output allowance below which a reasoning effort is likely to run out mid-answer (D7). */
const ReasoningOutputTokens = 8_192

export const HelpMessage = `
Harness CLI - Smart-contract Judge Agent Loop

Usage:
  bun run cli:repo -- add <path> [--include-root <dir>]... [--snapshot-id <id>]
  bun run cli:snapshot -- list
  bun run cli:run -- --prompt "<text>" [--model <name>] [--timeout <ms>]
  bun run cli:run -- --snapshot <id> --prompt "<text>" [run limits]
  bun run cli:run -- --snapshot <id> --finding <path> [run limits]
  bun run cli:view -- --id <runId> [--json]
  bun run cli:serve [status|stop]
  bun run cli:judge -- --snapshot <id> --finding <path> [--server <loopback-url>]
  bun run packages/cli/src/index.ts judge-fixture --fixture reviewed-value [--poc] [--probe recorded-value]

Commands:
  repo add       Ingest a repository into an immutable source snapshot
  snapshot list  List registered source snapshots
  run            Execute a single-turn or snapshot-backed multi-turn run
  view           Inspect a historical run and its trajectory
  serve          Start or reuse the shared local HTTP server (status/stop to manage it)
  judge          Submit a finding through a local server and wait for the result
  judge-fixture  Record an internal run for a bundled regression fixture

Options:
  --prompt <text>             Prompt text to evaluate (required for run unless --finding is used)
  --finding <path>            Candidate finding markdown file to judge (requires --snapshot)
  --snapshot <id>             Use a registered source snapshot for tool calling
  --model <name>              Model name to invoke (optional, defaults to config)
  --timeout <ms>              Execution timeout in milliseconds
  --max-steps <count>         Maximum model steps for a snapshot run
  --max-tool-calls <count>    Maximum tool calls for a snapshot run
  --max-output-tokens <count> Maximum output tokens per provider attempt
  --max-total-tokens <count>  Maximum total tokens for the run
  --context-window <tokens>   Judge: the shared context window decisions are made in (default 200000; a smaller one,
                              e.g. 48000, makes the context reductions run; recorded in the run config)
  --reasoning-effort <level>  Send reasoning_effort (none|minimal|low|medium|high|xhigh|max) on every attempt of a
                              snapshot run; overrides MODEL_REASONING_EFFORT (recorded in the run config)
  --structured-output         Judge: submit verdicts through schema-typed tools (recorded in the run config)
  --no-bidirectional          Judge: skip forward/backward verification of the claim (recorded in the run config)
  --include-root <dir>        Include only this repository-relative path (repeatable)
  --snapshot-id <id>          Set an explicit ID when registering a repository
  --id <runId>                Run identifier to inspect (required for view)
  --json                      Print a multi-turn run summary as JSON
  --mock                      Use an in-memory store and scripted provider
  --no-claim-extraction       Judge: skip the model call that locates missing claim fields (recorded in the run config)
  --no-live                   Judge: do not print each step (model calls, tools, reads, answers) while the run goes
  --server <url>              Judge: connect to an explicitly selected loopback server
  --poc                       Judge-fixture: opt in to the pinned isolated worker
  --probe <id>                Judge-fixture: select a reviewed state measurement by ID
  --foreground                Serve: run an explicit foreground listener with configured credentials
  --no-obs-masking            run --finding and serve: never hide tool results. By default, only once a request passes 80%
                              of the context window, superseded, empty and then the oldest tool results are hidden behind
                              one-line notes until it is back at 60% (recorded)
  --llm-compaction            run --finding and serve: past 80% of the context window after hiding, have the model
                              summarize older items (recorded)
  -h, --help                  Show this help message
`

export interface CliParsedArgs {
  command?: string
  subcommand?: string
  positionals: string[]
  prompt?: string
  finding?: string
  fixture?: string
  poc?: boolean
  probe?: string
  server?: string
  managed?: boolean
  foreground?: boolean
  model?: string
  timeout?: string
  snapshot?: string
  id?: string
  mock?: boolean
  noClaimExtraction?: boolean
  noLive?: boolean
  obsMasking?: boolean
  llmCompaction?: boolean
  json?: boolean
  help?: boolean
  snapshotId?: string
  includeRoots: string[]
  maxSteps?: string
  maxToolCalls?: string
  maxOutputTokens?: string
  maxTotalTokens?: string
  contextWindow?: string
  reasoningEffort?: string
  structuredOutput?: boolean
  noBidirectional?: boolean
}

export type CliWriter = (text: string) => void
export type CliStore = RunStorePort & { close?: () => Promise<void> | void }

export interface RunCliDependencies {
  gatewayFactory?: (config: RuntimeConfig) => ModelGatewayPort
  storeFactory?: (config: RuntimeConfig) => CliStore
  env?: Record<string, string | undefined>
  stdout?: CliWriter
  stderr?: CliWriter
  snapshotDir?: string
  cwd?: string
  useSharedServer?: boolean
  processSignals?: { on(event: "SIGINT", listener: () => void): unknown; off(event: "SIGINT", listener: () => void): unknown }
}

export function parseCliArgs(args: string[]): CliParsedArgs {
  if (args.includes("--max-cost-usd")) throw new Error("Unknown option '--max-cost-usd'. See --help.")
  if (args[0] === "judge-fixture") {
    const { values } = parseArgs({ args: args.slice(1), options: {
      fixture: { type: "string" }, poc: { type: "boolean" }, probe: { type: "string" },
      help: { type: "boolean", short: "h" },
    } })
    return { command: "judge-fixture", fixture: values.fixture, poc: values.poc, probe: values.probe, help: values.help,
      positionals: [], includeRoots: [] }
  }
  if (args.some((arg) => /^--(?:poc|probe)(?:=|$)/.test(arg)))
    throw new Error("--poc and --probe are only available with judge-fixture")
  if (args[0] === "judge") {
    const { values } = parseArgs({ args: args.slice(1), options: {
      snapshot: { type: "string" }, finding: { type: "string" }, server: { type: "string" },
      help: { type: "boolean", short: "h" },
    } })
    return { command: "judge", snapshot: values.snapshot, finding: values.finding, server: values.server,
      help: values.help, positionals: [], includeRoots: [] }
  }
  const { values, positionals } = parseArgs({
    args,
    options: {
      prompt: { type: "string" },
      finding: { type: "string" },
      managed: { type: "boolean" },
      foreground: { type: "boolean" },
      model: { type: "string" },
      timeout: { type: "string" },
      snapshot: { type: "string" },
      id: { type: "string" },
      mock: { type: "boolean" },
      "no-claim-extraction": { type: "boolean" },
      "no-live": { type: "boolean" },
      "no-obs-masking": { type: "boolean" },
      "llm-compaction": { type: "boolean" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      "snapshot-id": { type: "string" },
      "include-root": { type: "string", multiple: true },
      "max-steps": { type: "string" },
      "max-tool-calls": { type: "string" },
      "max-output-tokens": { type: "string" },
      "max-total-tokens": { type: "string" },
      "context-window": { type: "string" },
      "reasoning-effort": { type: "string" },
      "structured-output": { type: "boolean" },
      "no-bidirectional": { type: "boolean" },
    },
    allowPositionals: true,
    strict: false,
  })
  const includeRoot = values["include-root"]
  const knownCommand = ["run", "view", "repo", "snapshot", "serve"].includes(positionals[0] ?? "")
  return {
    command: knownCommand || (values.prompt === undefined && values.finding === undefined) ? positionals[0] : "run",
    subcommand: positionals[1],
    positionals: positionals.slice(knownCommand ? 2 : 1),
    prompt: asString(values.prompt),
    finding: asString(values.finding),
    managed: Boolean(values.managed),
    foreground: Boolean(values.foreground),
    model: asString(values.model),
    timeout: asString(values.timeout),
    snapshot: asString(values.snapshot),
    id: asString(values.id),
    mock: Boolean(values.mock),
    noClaimExtraction: Boolean(values["no-claim-extraction"]),
    noLive: Boolean(values["no-live"]),
    obsMasking: !values["no-obs-masking"],
    llmCompaction: Boolean(values["llm-compaction"]),
    json: Boolean(values.json),
    help: Boolean(values.help),
    snapshotId: asString(values["snapshot-id"]),
    includeRoots: Array.isArray(includeRoot)
      ? includeRoot.filter((root): root is string => typeof root === "string")
      : typeof includeRoot === "string"
        ? [includeRoot]
        : [],
    maxSteps: asString(values["max-steps"]),
    maxToolCalls: asString(values["max-tool-calls"]),
    maxOutputTokens: asString(values["max-output-tokens"]),
    maxTotalTokens: asString(values["max-total-tokens"]),
    contextWindow: asString(values["context-window"]),
    reasoningEffort: asString(values["reasoning-effort"]),
    structuredOutput: Boolean(values["structured-output"]),
    noBidirectional: Boolean(values["no-bidirectional"]),
  }
}

export async function runCli(
  argv: string[] = process.argv.slice(2),
  deps: RunCliDependencies = {},
): Promise<number> {
  const stdout = deps.stdout ?? ((message: string) => console.log(message))
  const stderr = deps.stderr ?? ((message: string) => console.error(message))
  let parsed: CliParsedArgs
  try {
    parsed = parseCliArgs(argv)
  } catch (error) {
    stderr(`Error: ${safeError(error, [])}`)
    return 1
  }
  if (parsed.help || (!parsed.command && argv.length === 0)) {
    stdout(HelpMessage.trim())
    return 0
  }

  if (parsed.command === "judge-fixture") {
    const controller = new AbortController()
    const cancel = () => controller.abort()
    process.once("SIGINT", cancel)
    process.once("SIGTERM", cancel)
    try {
      if (!parsed.fixture) throw new Error("judge-fixture requires --fixture")
      const result = await runJudgeFixture(parsed.fixture, parsed.poc === true, controller.signal, parsed.probe)
      stdout(JSON.stringify(result.report))
      return result.code
    } catch (error) {
      stderr(`Error: ${safeError(error, [])}`)
      return controller.signal.aborted ? 130 : 1
    } finally {
      process.off("SIGINT", cancel)
      process.off("SIGTERM", cancel)
    }
  }

  if (deps.env === undefined) ensureRootEnvLoaded()
  const env = deps.env ?? process.env
  const snapshotDir = resolveSnapshotStorageDir(env, deps.snapshotDir)
  const secrets = env.MODEL_API_KEY ? [env.MODEL_API_KEY] : []
  const cwd = deps.cwd ?? process.cwd()

  if (deps.useSharedServer && isSharedCommand(parsed)) {
    const controller = new AbortController()
    const cancel = () => controller.abort()
    process.once("SIGINT", cancel)
    process.once("SIGTERM", cancel)
    try {
      const server = await ensureSharedServer({ ...env, HARNESS_SNAPSHOT_DIR: resolve(snapshotDir) }, controller.signal)
      return await runSharedCommand(server, argv, cwd, { stdout, stderr }, controller.signal)
    } catch (error) {
      if (controller.signal.aborted) return 130
      stderr(`Error: ${safeError(error, secrets)}`)
      return 1
    } finally {
      process.off("SIGINT", cancel)
      process.off("SIGTERM", cancel)
    }
  }

  if (parsed.command === "repo" && parsed.subcommand === "add") {
    const result = await executeRepoAddCommand({
      sourceDir: parsed.positionals[0]?.trim() ? resolve(cwd, parsed.positionals[0]) : undefined,
      storageDir: snapshotDir,
      ...(parsed.includeRoots.length > 0 ? { includeRoots: parsed.includeRoots } : {}),
      snapshotId: parsed.snapshotId,
      secrets,
    })
    const write = result.exitCode === 0 ? stdout : stderr
    write(redactSecrets(result.output, secrets))
    return result.exitCode
  }

  if (parsed.command === "snapshot" && parsed.subcommand === "list") {
    const result = await executeSnapshotListCommand({ storageDir: snapshotDir, secrets })
    const write = result.exitCode === 0 ? stdout : stderr
    write(redactSecrets(result.output, secrets))
    return result.exitCode
  }

  if (parsed.command === "run") {
    return runCommand(parsed, deps, env, snapshotDir, stdout, stderr, secrets)
  }

  if (parsed.command === "view") {
    return viewCommand(parsed, deps, env, stdout, stderr, secrets)
  }

  if (parsed.command === "judge") {
    const controller = new AbortController()
    const cancel = () => controller.abort()
    process.once("SIGINT", cancel)
    process.once("SIGTERM", cancel)
    try {
      const result = await judgeViaServer(parsed, { ...env, HARNESS_SNAPSHOT_DIR: resolve(snapshotDir) }, stdout, controller.signal)
      stdout(JSON.stringify(result))
      return result.state === "completed" ? 0 : 1
    } catch (error) {
      if (controller.signal.aborted) return 130
      stderr(`Error: ${safeError(error, env.HARNESS_SERVER_PASSWORD ? [...secrets, env.HARNESS_SERVER_PASSWORD] : secrets)}`)
      return 1
    } finally {
      process.off("SIGINT", cancel)
      process.off("SIGTERM", cancel)
    }
  }

  if (parsed.command === "serve") {
    const serverPassword = env.HARNESS_SERVER_PASSWORD
    const contextFlags = { enableObsMasking: parsed.obsMasking !== false, enableLlmCompaction: Boolean(parsed.llmCompaction) }
    try {
      if (parsed.managed) {
        await serveManagedRuntime(env, resolve(snapshotDir), contextFlags)
        return 0
      }
      if (parsed.foreground) {
        const server = await startProductionLocalServer(productionOptions(loadCliConfig(env, deps.snapshotDir), {
          hostname: env.HARNESS_HOST ?? "127.0.0.1", port: Number(env.HARNESS_PORT ?? 4318), password: serverPassword ?? "",
        }, contextFlags))
        stdout(`Harness local Judge API listening on ${server.server.hostname}:${server.server.port}`)
        await waitForServerShutdown(process, () => server.stop())
        return 0
      }
      return await manageSharedServer(parsed.subcommand, { ...env, HARNESS_SNAPSHOT_DIR: resolve(snapshotDir) }, stdout, contextFlags)
    } catch (error) {
      stderr(`Error: ${safeError(error, serverPassword ? [...secrets, serverPassword] : secrets)}`)
      return 1
    }
  }

  stderr(`Error: Unknown command '${parsed.command ?? ""}'. See --help.`)
  return 1
}

const isSharedCommand = (parsed: CliParsedArgs) => !parsed.mock && !parsed.help && (
  parsed.command === "run" || parsed.command === "view" ||
  (parsed.command === "repo" && parsed.subcommand === "add") ||
  (parsed.command === "snapshot" && parsed.subcommand === "list")
)

const productionOptions = (config: RuntimeConfig, endpoint: { hostname: string; port: number; password: string }, contextFlags: ServerContextFlags) => ({
  ...contextFlags,
  databaseUrl: config.databaseUrl, modelApiKey: config.modelApiKey, modelName: config.modelName, providerName: config.providerName,
  modelBaseUrl: config.modelBaseUrl, modelTimeoutMs: config.modelTimeoutMs, modelMaxOutputTokens: config.modelMaxOutputTokens,
  modelMaxContextTokens: config.modelMaxContextTokens,
  modelInputCostPerMTok: config.modelInputCostPerMTok, modelOutputCostPerMTok: config.modelOutputCostPerMTok,
  snapshotDir: config.snapshotDir, hostname: endpoint.hostname, port: endpoint.port, serverPassword: endpoint.password,
})

const serveManagedRuntime = async (env: Record<string, string | undefined>, snapshotDir: string, contextFlags: ServerContextFlags) => {
  const { HARNESS_SERVER_PASSWORD: _foregroundPassword, ...commandEnv } = env
  let judge: Promise<Awaited<ReturnType<typeof startProductionJudgeHandler>>> | undefined
  await runSharedDaemon({
    contextFlags,
    async fetch(request, password) {
      const { pathname } = new URL(request.url)
      if (request.method === "POST" && pathname === "/_local/command")
        return serveSharedCommand(request, async ({ argv, cwd }, writers) => {
          if (!isSharedCommand(parseCliArgs(argv))) {
            writers.stderr("Error: Command is unavailable over the shared API")
            return 1
          }
          return runCli(argv, { ...writers, env: commandEnv, snapshotDir, cwd })
        })
      if (request.method === "GET" && pathname === "/v1/health") return createProductionHealthHandler(password)(request)
      if (!pathname.startsWith("/v1/judge/runs")) return new Response(null, { status: 404 })
      try {
        judge ??= Promise.resolve().then(() => startProductionJudgeHandler(productionOptions(loadCliConfig(commandEnv, snapshotDir), {
          hostname: "127.0.0.1", port: 0, password,
        }, contextFlags))).catch((error: unknown) => { judge = undefined; throw error })
        const runtime = await judge
        return await runtime.fetch(request)
      } catch {
        return Response.json({ error: { code: "unavailable", message: "Check database, provider and snapshot configuration" } }, { status: 503 })
      }
    },
    async stop() { await (await judge?.catch(() => undefined))?.stop() },
  })
}

const manageSharedServer = async (action: string | undefined, env: Record<string, string | undefined>, stdout: CliWriter, contextFlags: ServerContextFlags) => {
  const signal = AbortSignal.timeout(16_000)
  if (action === undefined) {
    // Only flags off their defaults are checked against a running daemon.
    const requested = !contextFlags.enableObsMasking || contextFlags.enableLlmCompaction ? contextFlags : undefined
    const server = await ensureSharedServer(env, signal, requested)
    stdout(`Harness shared server listening on ${server.origin}`)
    return 0
  }
  if (action !== "status" && action !== "stop") throw new Error("Usage: cli:serve [status|stop]")
  const server = await findSharedServer(signal)
  if (!server) {
    stdout("Harness shared server is not running")
    return 0
  }
  if (action === "status") {
    stdout(`Harness shared server listening on ${server.origin}`)
    return 0
  }
  const response = await fetch(server.origin + "/_local/stop", {
    method: "POST", redirect: "error", signal, headers: { authorization: localAuthorization(server.password) },
  })
  if (response.status !== 202) throw new Error("Shared server rejected shutdown")
  while ((await findSharedServer(signal))?.password === server.password) await Bun.sleep(100)
  stdout("Harness shared server stopped")
  return 0
}

async function runCommand(
  parsed: CliParsedArgs,
  deps: RunCliDependencies,
  env: Record<string, string | undefined>,
  snapshotDir: string,
  stdout: CliWriter,
  stderr: CliWriter,
  secrets: string[],
): Promise<number> {
  let config: RuntimeConfig | undefined
  let store: CliStore | undefined
  try {
    if (!parsed.mock && parsed.snapshot === undefined) config = loadCliConfig(env, deps.snapshotDir)

    let snapshot: DiskSourceSnapshot | undefined
    let snapshotFiles: string[] = []
    if (parsed.snapshot !== undefined) {
      let manifest: SnapshotManifest
      try {
        manifest = await SnapshotManager.loadSnapshotManifest(snapshotDir, parsed.snapshot)
      } catch {
        stderr(redactSecrets(`Error: Snapshot ${parsed.snapshot} not found`, secrets))
        return 1
      }
      snapshot = new DiskSourceSnapshot({ storageDir: snapshotDir, snapshotId: parsed.snapshot, manifest })
      snapshotFiles = await snapshot.listFiles({ snapshotId: parsed.snapshot })
    }

    if (!parsed.mock && parsed.snapshot !== undefined) config = loadCliConfig(env, deps.snapshotDir)

    if (parsed.finding !== undefined && parsed.snapshot === undefined) {
      stderr("Error: --snapshot <id> is required when --finding is provided.")
      return 1
    }

    let findingMarkdown = ""
    if (parsed.finding !== undefined) {
      try {
        const filePath = resolve(deps.cwd ?? findRepositoryRoot(), parsed.finding)
        const file = Bun.file(filePath)
        if (!(await file.exists())) {
          stderr(redactSecrets(`Error: Finding file '${parsed.finding}' could not be read.`, secrets))
          return 1
        }
        findingMarkdown = await file.text()
        if (!findingMarkdown.trim()) {
          stderr(`Error: Finding file '${parsed.finding}' is empty.`)
          return 1
        }
      } catch {
        stderr(redactSecrets(`Error: Finding file '${parsed.finding}' could not be read.`, secrets))
        return 1
      }
    }

    const prompt = parsed.prompt?.trim()
    if (!prompt && parsed.finding === undefined) {
      stderr("Error: --prompt is required and cannot be empty.")
      return 1
    }

    const timeoutOverride = parseLimit(parsed.timeout, "--timeout", "positiveInteger")
    const maxOutputTokensOverride = parseLimit(parsed.maxOutputTokens, "--max-output-tokens", "positiveInteger")
    const contextWindowOverride = parseLimit(parsed.contextWindow, "--context-window", "positiveInteger")
    if (timeoutOverride.error || maxOutputTokensOverride.error || contextWindowOverride.error) {
      stderr(`Error: ${timeoutOverride.error ?? maxOutputTokensOverride.error ?? contextWindowOverride.error}`)
      return 1
    }
    // The shared window every provider is judged with (D1); a smaller one runs the TV2 ablation arm (D2), recorded.
    const contextWindow = contextWindowOverride.value ?? SharedContextWindowTokens
    if (parsed.reasoningEffort !== undefined && !(ReasoningEfforts as readonly string[]).includes(parsed.reasoningEffort)) {
      stderr(`Error: --reasoning-effort must be one of ${ReasoningEfforts.join(", ")}.`)
      return 1
    }
    const reasoningEffort = (parsed.reasoningEffort as ReasoningEffort | undefined) ?? config?.modelReasoningEffort
    // The single-turn baseline records no run configuration, so an effort it sent would leave no trace (Rule R1).
    if (reasoningEffort !== undefined && parsed.snapshot === undefined && !parsed.mock) {
      stderr("Error: a reasoning effort applies to snapshot runs only, which record it; unset --reasoning-effort and MODEL_REASONING_EFFORT for a prompt-only run.")
      return 1
    }

    if (parsed.snapshot !== undefined && snapshot) {
      const effectiveConfig = config
      const profileId = parsed.model ?? effectiveConfig?.modelName ?? "mock-model"
      const timeoutMs = timeoutOverride.value ?? effectiveConfig?.modelTimeoutMs ?? 30_000
      const maxOutputTokens = maxOutputTokensOverride.value ?? effectiveConfig?.modelMaxOutputTokens ?? 4_096
      // A reasoning model spends its thinking from the output allowance (docs/tv2-context-research-and-plan.md, D7).
      if (reasoningEffort !== undefined && !parsed.mock && maxOutputTokens < ReasoningOutputTokens)
        stderr(`Note: --reasoning-effort ${reasoningEffort} with ${maxOutputTokens} output tokens per attempt; reasoning models usually need ${ReasoningOutputTokens}-16384 (--max-output-tokens or MODEL_MAX_OUTPUT_TOKENS).`)
      const maxSteps = resolveLimit(
        parsed.maxSteps,
        effectiveConfig?.runLimits.maxSteps,
        10,
        "--max-steps",
        "positiveInteger",
      )
      const maxToolCalls = resolveLimit(
        parsed.maxToolCalls,
        effectiveConfig?.runLimits.maxToolCalls,
        20,
        "--max-tool-calls",
        "positiveInteger",
      )
      const maxTotalTokens = resolveLimit(
        parsed.maxTotalTokens,
        effectiveConfig?.runLimits.totalTokenBudget,
        200_000,
        "--max-total-tokens",
        "positiveInteger",
      )
      const limits = {
        wallClockTimeoutMs: timeoutMs,
        maxSteps: maxSteps.value,
        maxToolCalls: maxToolCalls.value,
        totalTokenBudget: maxTotalTokens.value,
      }
      const validation = [
        parseLimit(parsed.maxSteps, "--max-steps", "positiveInteger"),
        parseLimit(parsed.maxToolCalls, "--max-tool-calls", "positiveInteger"),
        parseLimit(parsed.maxTotalTokens, "--max-total-tokens", "positiveInteger"),
      ].find((item) => item.error)
      if (validation?.error) {
        stderr(`Error: ${validation.error}`)
        return 1
      }
      const inputPrice = effectiveConfig?.modelInputCostPerMTok
      const outputPrice = effectiveConfig?.modelOutputCostPerMTok
      const priceOverride = inputPrice !== undefined && outputPrice !== undefined
        ? { inputCostPerMTok: inputPrice, outputCostPerMTok: outputPrice }
        : undefined
      const profilePricing = parsed.mock
        ? "priced"
        : priceUsage(profileId, { promptTokens: 0, completionTokens: 0 }, priceOverride).pricing

      if (parsed.mock) {
        store = new InMemoryRunStore({ clock: { nowMs: () => Date.now() } })
      } else if (effectiveConfig) {
        store = deps.storeFactory
          ? deps.storeFactory(effectiveConfig)
          : new PostgresRunStore({ url: effectiveConfig.databaseUrl })
      }
      if (!store) throw new ConfigValidationError("Invalid runtime configuration:\n  DATABASE_URL: required")

      const registry = new ToolRegistry({ snapshot, snapshotId: parsed.snapshot, secrets })
      let gateway: ModelGatewayPort
      if (parsed.mock) {
        const firstFile = snapshotFiles[0]
        if (!firstFile) {
          stderr(`Error: Snapshot ${parsed.snapshot} contains no readable files.`)
          return 1
        }
        gateway = new ScriptedModelGateway([
          toolCallResponse([{ id: "mock-read-file-1", name: "read_file", arguments: { path: firstFile } }]),
          textResponse("Mock run read a file from the registered snapshot and completed.", {
            usage: { promptTokens: 15, completionTokens: 25, totalTokens: 40, costUsd: 0.0001 },
          }),
        ])
      } else if (effectiveConfig) {
        const gatewayConfig = { ...effectiveConfig, modelName: profileId, modelTimeoutMs: timeoutMs, modelReasoningEffort: reasoningEffort }
        gateway = deps.gatewayFactory ? deps.gatewayFactory(gatewayConfig) : createRealGateway(gatewayConfig, secrets)
      } else {
        throw new ConfigValidationError("Invalid runtime configuration:\n  MODEL_API_KEY: required", ["MODEL_API_KEY"])
      }

      if (parsed.finding !== undefined) {
        const { JudgeRunner, sanitizeJudgeReport } = await import("@harness/core")
        const findingId = `finding-${Date.now()}`
        const runId = `run-${Date.now()}`
        // A JSON finding keeps only its claim fields, so adjudication metadata never reaches the run (R2).
        const claim = claimMarkdown(findingMarkdown)
        if (claim === undefined) {
          stderr(`Error: Finding file '${parsed.finding}' is JSON but not one finding object with claim fields (title, description …).`)
          return 1
        }
        const reportMarkdown = sanitizeJudgeReport(claim, secrets)
        if (reportMarkdown === undefined) {
          stderr("Error: Finding report contains unsafe or malformed metadata.")
          return 1
        }
        const judgeInput: import("@harness/core").JudgeRunInput = {
          finding: { findingId, reportMarkdown },
          snapshotId: parsed.snapshot,
          config: {
            // Context flags record what ProductionContextEngine really does: it caps a single tool result at a quarter
            // of the window; past 80% of the window it hides superseded, empty and then the oldest tool results (unless
            // --no-obs-masking), and with --llm-compaction summarizes older items.
            flags: {
              enableToolTruncation: true,
              enableObsMasking: parsed.obsMasking !== false,
              enableSupersedeReads: parsed.obsMasking !== false,
              enableDropEmpty: parsed.obsMasking !== false,
              enableLlmCompaction: Boolean(parsed.llmCompaction),
              enableSessionNote: false,
              enableSchemaRepair: true,
              enableMaxStepsForcing: true,
              enableNoProgressDetection: true,
              enableInfraRetry: true,
              enableParallelToolDispatch: true,
            },
            policy: {
              // v2: estimates start from the provider's real prompt count of the previous step. v3: the server's
              // engine counts with the o200k tokenizer (not characters / 4) and enforces toolOutputMaxTokens. v4
              // (docs/tv2-context-research-and-plan.md, D1-D6): a 200k window shared by every provider; tool results
              // enter whole, capped only at a quarter of the window (read_file's own 2,000 lines bound the lines);
              // reductions run only past 80% and bring the request back to 60%.
              policyVersion: "cli-judge-v4",
              windowLimitTokens: contextWindow,
              outputReserveTokens: maxOutputTokens,
              compactionThreshold: 0.8,
              reductionTarget: 0.6,
              safetyMarginFactor: 1.2,
              recentWindowTokens: 10_000,
              toolOutputMaxTokens: Math.floor(contextWindow / 4),
              toolOutputMaxLines: DEFAULT_MAX_READ_LINES,
              maxCompactions: 2,
              tokenEstimate: "calibrated",
              flags: {
                enableToolTruncation: true,
                enableObsMasking: parsed.obsMasking !== false,
                enableSupersedeReads: parsed.obsMasking !== false,
                enableDropEmpty: parsed.obsMasking !== false,
                enableLlmCompaction: Boolean(parsed.llmCompaction),
                enableSessionNote: false,
              },
            },
            retry: { ...DefaultRetryConfig, retryableStatuses: [...DefaultRetryConfig.retryableStatuses] },
            // Judge-sized defaults (bidirectional verification needs more steps than a multi-turn run); an explicit flag
            // or environment value still wins. The run's wall clock is its own limit, not the per-call model timeout.
            limits: {
              wallClockTimeoutMs: JudgeDefaultLimits.wallClockTimeoutMs,
              totalTokenBudget:
                (parsed.maxTotalTokens ?? effectiveConfig?.runLimits.totalTokenBudget) !== undefined
                  ? maxTotalTokens.value
                  : JudgeDefaultLimits.totalTokenBudget,
              maxSteps:
                (parsed.maxSteps ?? effectiveConfig?.runLimits.maxSteps) !== undefined ? maxSteps.value : JudgeDefaultLimits.maxSteps,
              noProgressMaxRepeats: 3,
            },
            maxProbeRuns: 0,
            enablePocExecution: false,
            enableBidirectionalVerification: !parsed.noBidirectional,
            enableStructuredOutput: Boolean(parsed.structuredOutput),
            // The scripted --mock provider has no answer for an extraction call.
            enableClaimExtraction: !parsed.mock && !parsed.noClaimExtraction,
            ...(reasoningEffort === undefined || parsed.mock ? {} : { reasoningEffort }),
            // The model's real limit (MODEL_MAX_CONTEXT_TOKENS) is only a safety check; decisions use the shared window.
            modelLimits: {
              maxContextTokens: effectiveConfig?.modelMaxContextTokens ?? SharedContextWindowTokens,
              maxOutputTokens,
              safetyMarginFactor: 1.2,
            },
            profileId,
          },
        }

        const clock = { nowMs: () => Date.now() }
        const random = { next: () => Math.random() }
        const sleep = { sleep: (ms: number) => Bun.sleep(ms) }
        const ids = createIdGenerator(systemIdSources)
        const cancellation: import("@harness/protocol").CancellationPort = {
          isRequested: async () => false,
          request: async () => ({ kind: "requested" as const }),
        }
        const security = new ProductionSecurityFilter()
        const ingestion = new SnapshotIngestion({ source: snapshot })
        const sanitizer: import("@harness/protocol").SanitizerPort = {
          sanitize: async () => ({ kind: "ok" as const, stitchedTestFile: "", hasSubmitterAssertions: false, antiCheatReport: { rulesChecked: [], findings: [] } }),
          injectStateProbes: async () => ({ probedTestFile: "" }),
        }

        let judgeGateway = gateway
        if (parsed.mock) {
          const validVerdictJson = JSON.stringify({
            runId,
            findingId,
            validity: "unverified",
            verificationStatus: "UNVERIFIED",
            confidence: "MEDIUM",
            reasonCode: "UNRESOLVED",
            summary: "Evaluated finding via mock Judge runner.",
            reasoning: "The finding narrative was parsed and evaluated; the mock provider gives no evidence, so status remains UNVERIFIED.",
            citesEvidence: [{ filePath: snapshotFiles[0] ?? "README.md", startLine: 1, endLine: 5, explanation: "Cited reference" }],
          })
          judgeGateway = new ScriptedModelGateway([
            textResponse("acknowledged"),
            textResponse('{"reachability":"incomplete","explanation":"insufficient evidence"}'),
            textResponse('{"reconstruction":"incomplete","explanation":"insufficient evidence"}'),
            textResponse(validVerdictJson, { usage: { promptTokens: 30, completionTokens: 40, totalTokens: 70, costUsd: 0.0002 } }),
          ])
        }

        // Each persisted event is printed as it happens, so a person can see whether the model handles the case well.
        const bus = new EventBus()
        if (!parsed.noLive) {
          const trace = createJudgeLiveTrace()
          bus.subscribe((event) => trace(event).forEach((line) => stdout(line)), { runId })
        }
        const runner = new JudgeRunner({
          bus,
          store,
          gateway: judgeGateway,
          tools: registry,
          snapshot,
          // The same engine as the server, so CLI and server runs count and reduce context alike.
          contextEngine: new ProductionContextEngine(createO200kTokenizer()),
          security,
          ingestion,
          sanitizer,
          secrets,
          verification: unavailableVerification,
          cancellation,
          clock,
          random,
          sleep,
          ids,
        })

        if ("admit" in store && typeof store.admit === "function") {
          await store.admit({
            runId,
            findingId,
            reportMarkdown,
            snapshotId: parsed.snapshot,
            config: judgeInput.config as unknown as Record<string, unknown>,
            idempotencyKey: `cli-judge-${runId}`,
            requestDigest: `sha256:${runId}`,
          })
        } else if ("seedRun" in store && typeof store.seedRun === "function") {
          await store.seedRun(runId, "queued", reportMarkdown)
        }

        const claimRes = await store.claim({ runId, workerId: "cli-judge-worker" })
        if (claimRes.kind !== "claimed") {
          stderr(`Error: Failed to claim Judge run (${claimRes.kind}).`)
          return 1
        }

        const judgeResult = await runner.run(claimRes.claim, judgeInput)
        const verdict = judgeResult.kind === "committed" && judgeResult.state === "completed" ? judgeResult.verdict : undefined
        const judgeState = judgeResult.kind === "committed" ? judgeResult.state : "failed"

        const output = [
          "========================================",
          "Judge Run Summary",
          "========================================",
          `Run ID:       ${runId}`,
          `Finding ID:   ${findingId}`,
          `Snapshot ID:  ${parsed.snapshot}`,
          `State:        ${judgeState}`,
          ...(judgeResult.kind === "committed" && judgeResult.terminalReason ? [`Terminal:     ${judgeResult.terminalReason}`] : []),
          ...(verdict
            ? [
                "----------------------------------------",
                "Judge Verdict:",
                `  Validity:          ${verdict.validity}`,
                `  Status:            ${verdict.verificationStatus}`,
                `  Confidence:        ${verdict.confidence}`,
                `  Reason Code:       ${verdict.reasonCode}`,
                `  Summary:           ${verdict.summary}`,
                `  Reasoning:         ${verdict.reasoning}`,
                "  Cites Evidence:",
                ...(verdict.citesEvidence.length === 0
                  ? ["    (none)"]
                  : verdict.citesEvidence.map((c) => `    - ${c.filePath}:${c.startLine}-${c.endLine}${c.contentDigest ? ` (digest: ${c.contentDigest})` : ""}`)),
              ]
            : []),
          "========================================",
        ].join("\n")
        stdout(redactSecrets(output, secrets))
        return judgeState === "completed" ? 0 : 1
      }

      const promptText = prompt ?? ""
      const controller = new AbortController()
      const signals = deps.processSignals ?? process
      const onSigint = () => controller.abort("SIGINT")
      signals.on("SIGINT", onSigint)
      const wasInterrupted = () => controller.signal.aborted
      let result: Awaited<ReturnType<MultiTurnRunner["execute"]>>
      try {
        result = await new MultiTurnRunner({
          store,
          gateway,
          registry,
          snapshot,
          contextEngine: parsed.mock
            ? new PassThroughContextEngine()
            : new ProductionContextEngine(createO200kTokenizer()),
          secrets,
        }).execute({
          prompt: promptText,
          snapshotId: parsed.snapshot,
          profileId,
          pricing: profilePricing,
          providerProfile: {
            outputTokensField: effectiveConfig?.modelOutputTokensField ?? "max_tokens",
            ...(reasoningEffort === undefined || parsed.mock ? {} : { reasoningEffort }),
            ...(effectiveConfig?.modelMaxContextTokens !== undefined ? { maxContextTokens: effectiveConfig.modelMaxContextTokens } : {}),
            maxOutputTokens: effectiveConfig?.modelMaxOutputTokens ?? maxOutputTokens,
            ...(inputPrice !== undefined ? { inputCostPerMTok: inputPrice } : {}),
            ...(outputPrice !== undefined ? { outputCostPerMTok: outputPrice } : {}),
          },
          limits,
          maxOutputTokens,
          secrets,
          signal: controller.signal,
        })
      } finally {
        signals.off("SIGINT", onSigint)
      }
      if (wasInterrupted()) stderr("Run cancelled by Ctrl+C.")
      const usagePricing = result.usage.pricing ?? profilePricing
      const output = [
        "========================================",
        "Multi-turn Run Summary",
        "========================================",
        `Run ID:       ${result.runId}`,
        `State:        ${result.state}`,
        `Terminal:     ${result.terminalReason ?? "-"}`,
        `Snapshot ID:  ${parsed.snapshot}`,
        `Steps:        ${result.stepsExecuted}`,
        `Tool calls:   ${result.toolCallsExecuted}`,
        `Tokens:       ${result.usage.totalTokens} (prompt ${result.usage.promptTokens}, ` +
          `completion ${result.usage.completionTokens})`,
        `Cost:         ${usagePricing === "unpriced" ? "unknown" : `$${result.usage.costUsd.toFixed(6)} USD`}`,
        `Observed:     ${JSON.stringify(result.observedLimits)}`,
        ...(result.outputTruncated ? ["Output truncated: true"] : []),
        "----------------------------------------",
        "Model Output:",
        redactSecrets(result.output ?? result.error ?? "", secrets),
        "========================================",
      ].join("\n")
      stdout(redactSecrets(output, secrets))
      return result.state === "completed" ? 0 : 1
    }

    if (parsed.mock) {
      store = new InMemoryRunStore({ clock: { nowMs: () => Date.now() } })
      const result = await executeRunCommand(
        { prompt, model: parsed.model, timeout: parsed.timeout, maxOutputTokens: maxOutputTokensOverride.value },
        {
          store,
          gateway: new ScriptedModelGateway([textResponse("Hello from Harness CLI mock runner.", {
            usage: { promptTokens: 15, completionTokens: 25, totalTokens: 40, costUsd: 0.0001 },
          })]),
        },
      )
      const write = result.exitCode === 0 ? stdout : stderr
      write(redactSecrets(result.output, secrets))
      return result.exitCode
    }

    if (!config) throw new ConfigValidationError("Invalid runtime configuration:\n  MODEL_API_KEY: required")
    store = deps.storeFactory ? deps.storeFactory(config) : new PostgresRunStore({ url: config.databaseUrl })
    const modelConfig = {
      ...config,
      modelName: parsed.model ?? config.modelName,
      modelTimeoutMs: timeoutOverride.value ?? config.modelTimeoutMs,
    }
    const gateway = deps.gatewayFactory ? deps.gatewayFactory(modelConfig) : createRealGateway(modelConfig, secrets)
    const pricing = priceUsage(
      modelConfig.modelName,
      { promptTokens: 0, completionTokens: 0 },
      pricingOverrideFor(modelConfig),
    ).pricing
    if (pricing === "unpriced") {
      stdout(redactSecrets(`Warning: cost is unknown for model ${modelConfig.modelName}.`, secrets))
    }
    const result = await executeRunCommand(
      {
        prompt,
        model: modelConfig.modelName,
        timeout: String(modelConfig.modelTimeoutMs),
        maxOutputTokens: maxOutputTokensOverride.value,
      },
      { config: modelConfig, store, gateway, secrets, pricing },
    )
    const write = result.exitCode === 0 ? stdout : stderr
    write(redactSecrets(result.output, secrets))
    return result.exitCode
  } catch (error) {
    stderr(`Error: ${safeError(error, secrets)}`)
    return 1
  } finally {
    await closeStore(store)
  }
}

async function viewCommand(
  parsed: CliParsedArgs,
  deps: RunCliDependencies,
  env: Record<string, string | undefined>,
  stdout: CliWriter,
  stderr: CliWriter,
  secrets: string[],
): Promise<number> {
  let store: CliStore | undefined
  try {
    if (parsed.mock) {
      store = new InMemoryRunStore({ clock: { nowMs: () => Date.now() } })
    } else if (deps.storeFactory) {
      const config = loadCliConfig(env, deps.snapshotDir)
      store = deps.storeFactory(config)
    } else {
      if (!env.DATABASE_URL) {
        stderr("Error: DATABASE_URL is required to inspect persistent runs. Use --mock for in-memory testing.")
        return 1
      }
      store = new PostgresRunStore({ url: env.DATABASE_URL })
    }
    const result = await executeViewCommand({ id: parsed.id, json: parsed.json }, { store, secrets })
    const write = result.exitCode === 0 ? stdout : stderr
    write(redactSecrets(result.output, secrets))
    return result.exitCode
  } catch (error) {
    stderr(`Error: ${safeError(error, secrets)}`)
    return 1
  } finally {
    await closeStore(store)
  }
}

async function closeStore(store: CliStore | undefined): Promise<void> {
  if (typeof store?.close !== "function") return
  try {
    await Promise.resolve(store.close())
  } catch {
    // Preserve the command result if cleanup itself fails.
  }
}

function loadCliConfig(env: Record<string, string | undefined>, snapshotDir?: string): RuntimeConfig {
  const configuredSnapshotDir = snapshotDir ?? env.HARNESS_SNAPSHOT_DIR
  const configEnv = configuredSnapshotDir ? { ...env, HARNESS_SNAPSHOT_DIR: configuredSnapshotDir } : env
  return loadRuntimeConfig(configEnv)
}

function resolveSnapshotStorageDir(env: Record<string, string | undefined>, override?: string): string {
  const configured = override ?? env.HARNESS_SNAPSHOT_DIR?.trim()
  return configured || resolve(findRepositoryRoot(), "data", "snapshots")
}

function createRealGateway(config: RuntimeConfig, secrets: string[]): RealModelGateway {
  return new RealModelGateway({
    apiKey: config.modelApiKey,
    model: config.modelName,
    outputTokensField: config.modelOutputTokensField,
    reasoningEffort: config.modelReasoningEffort,
    inputCostPerMTok: config.modelInputCostPerMTok,
    outputCostPerMTok: config.modelOutputCostPerMTok,
    baseURL: config.modelBaseUrl,
    timeoutMs: config.modelTimeoutMs,
    secrets,
  })
}

function pricingOverrideFor(config: RuntimeConfig) {
  return config.modelInputCostPerMTok !== undefined && config.modelOutputCostPerMTok !== undefined
    ? { inputCostPerMTok: config.modelInputCostPerMTok, outputCostPerMTok: config.modelOutputCostPerMTok }
    : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

interface LimitResult {
  value?: number
  error?: string
}

interface ResolvedLimit {
  value: number
  error?: string
}

function parseLimit(
  value: string | undefined,
  flag: string,
  kind: "positiveInteger" | "nonNegativeNumber",
): LimitResult {
  if (value === undefined) return {}
  const parsed = Number(value)
  const valid = Number.isFinite(parsed) &&
    (kind === "positiveInteger" ? Number.isInteger(parsed) && parsed > 0 : parsed >= 0)
  return valid
    ? { value: parsed }
    : { error: `${flag} must be a ${kind === "positiveInteger" ? "positive integer" : "non-negative number"}.` }
}

function resolveLimit(
  flagValue: string | undefined,
  envValue: number | undefined,
  defaultValue: number,
  flag: string,
  kind: "positiveInteger" | "nonNegativeNumber",
): ResolvedLimit {
  const parsed = parseLimit(flagValue, flag, kind)
  return { value: parsed.value ?? envValue ?? defaultValue, ...(parsed.error ? { error: parsed.error } : {}) }
}

function safeError(error: unknown, secrets: readonly string[]): string {
  const message = error instanceof Error ? error.message : String(error)
  return redactSecrets(message, secrets)
}

// Auto-run if executed directly via CLI.
if (import.meta.main) {
  runCli(process.argv.slice(2), { useSharedServer: true }).then((code) => {
    if (code !== 0) process.exit(code)
  })
}
