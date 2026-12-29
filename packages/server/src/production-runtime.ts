import { unavailableVerification } from "@harness/core/verification"
import { lstat, readdir } from "node:fs/promises"
import { realpath } from "node:fs/promises"
import { createIdGenerator, DEFAULT_MAX_READ_LINES, DiskSourceSnapshot, JudgeDefaultLimits, ProductionContextEngine, ProductionSecurityFilter, SharedContextWindowTokens, SnapshotIngestion, SnapshotManager, ToolRegistry, createO200kTokenizer, systemIdSources } from "@harness/core"
import type { JudgeRunConfig } from "@harness/core"
import { DefaultRetryConfig } from "@harness/protocol"
import { RealModelGateway } from "@harness/llm/gateway"
import { PostgresRunStore } from "@harness/schema"
import { ApiCompatibility, isAuthorizedLocalRequest, isLoopbackHost, localAuthenticationRequired, requireLocalServerPassword } from "./runtime-security"
import { startCheckedLocalServer } from "./production-startup"
import { createJudgeRuntime } from "./judge-runtime"
import { ConservativePocPolicy } from "./poc-policy"
import { PostgresCancellation } from "@harness/schema"
import type { ClockPort, ModelGatewayPort, RandomPort, ReasoningEffort, SleepPort, SourceSnapshotPort } from "@harness/protocol"
import { startPollingWorker } from "./worker-lifecycle"

export const assertProductionJudgeConfig = <T extends { enablePocExecution?: boolean }>(config: T): T & { enablePocExecution: false } => {
  if (config.enablePocExecution === true) throw new Error("PoC execution is disabled in the production runtime")
  return { ...config, enablePocExecution: false }
}

const productionJudgeConfig = assertProductionJudgeConfig({ enablePocExecution: false })

export const resolveProductionSnapshot = async (storageDir: string, snapshotId: string) => {
  const root = await realpath(storageDir)
  const manifest = await SnapshotManager.loadSnapshotManifest(root, snapshotId)
  const snapshot = new DiskSourceSnapshot({ storageDir: root, snapshotId, manifest })
  if ((await snapshot.listFiles({ snapshotId })).length === 0) throw new Error("Snapshot is empty")
  return snapshot
}

class ProductionSnapshotResolver implements SourceSnapshotPort {
  constructor(private readonly storageDir: string) {}
  async listFiles(input: { snapshotId: string; directory?: string }, signal?: AbortSignal) {
    return (await resolveProductionSnapshot(this.storageDir, input.snapshotId)).listFiles(input, signal)
  }
  async readLines(input: Parameters<SourceSnapshotPort["readLines"]>[0], signal?: AbortSignal) {
    return (await resolveProductionSnapshot(this.storageDir, input.snapshotId)).readLines(input, signal)
  }
}

/** Hosts the `openai` provider may send the key to: OpenAI itself and OpenCode, which speaks the same API. */
const OpenAiHosts = ["api.openai.com", "opencode.ai"]

export const resolveProductionProvider = (input: { providerName: string; apiKey: string; model?: string; baseURL?: string }) => {
  if (input.providerName !== "openai" && !input.baseURL)
    throw new Error(`${input.providerName} requires an explicit OpenAI-compatible base URL`)
  if (input.baseURL) {
    const parsed = new URL(input.baseURL)
    const routerLoopback = input.providerName === "9router" && parsed.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname)
    if (parsed.protocol !== "https:" && !routerLoopback) throw new Error("Model base URL must use HTTPS except for 9router on loopback")
    if (parsed.username || parsed.password || parsed.search || parsed.hash)
      throw new Error("Model base URL must not contain credentials")
    if (input.providerName === "9router" && parsed.protocol === "http:" && !["localhost", "127.0.0.1", "::1"].includes(parsed.hostname))
      throw new Error("9router HTTP base URL must use loopback only")
    if (input.providerName === "openai" && !OpenAiHosts.includes(parsed.hostname))
      throw new Error(`OpenAI base URL must use only ${OpenAiHosts.join(" or ")}`)
    if (input.providerName !== "openai" && parsed.hostname === "api.openai.com")
      throw new Error("third-party provider configuration requires a provider-specific OpenAI-compatible base URL")
    return { apiKey: input.apiKey, model: input.model ?? "model", baseURL: parsed.toString() }
  }
  return { apiKey: input.apiKey, model: input.model ?? "model", baseURL: "https://api.openai.com/v1" }
}

export const makeProductionJudgeConfig = (runtime: {
  providerName: string; modelName: string; modelBaseUrl?: string; modelTimeoutMs?: number;
  modelReasoningEffort?: ReasoningEffort
  modelInputCostPerMTok?: number
  modelOutputCostPerMTok?: number
  modelMaxOutputTokens?: number
  /** The model's real context limit, a safety check only; the shared 200k window decides (default: that window). */
  modelMaxContextTokens?: number
  maxSteps?: number
  totalTokenBudget?: number
  wallClockTimeoutMs?: number
  /** Past 80% of the window, hide superseded, empty and then the oldest tool results down to 60% (on by default, recorded). */
  enableObsMasking?: boolean
  /** Summarize older items past 80% of the window, at most twice (off by default, recorded). */
  enableLlmCompaction?: boolean
}): JudgeRunConfig => {
  const maxOutputTokens = runtime.modelMaxOutputTokens ?? 4096
  const maxContextTokens = runtime.modelMaxContextTokens ?? SharedContextWindowTokens
  const enableObsMasking = runtime.enableObsMasking !== false
  const enableLlmCompaction = runtime.enableLlmCompaction === true
  // Context flags record what ProductionContextEngine really does: it caps a single tool result at a quarter of the
  // window and, past 80% of it, hides superseded, empty and then the oldest tool results, and compacts when enabled.
  const flags = {
    enableToolTruncation: true, enableObsMasking, enableSupersedeReads: enableObsMasking, enableDropEmpty: enableObsMasking,
    enableLlmCompaction, enableSessionNote: false, enableSchemaRepair: true, enableMaxStepsForcing: true,
    enableNoProgressDetection: true, enableInfraRetry: true, enableParallelToolDispatch: true,
  }
  const policy = {
    // v2: estimates start from the provider's real prompt count of the previous step. v3 (TV2 decisions D1-D6): a
    // shared 200k window, tool results whole up to a quarter of it, reductions only past 80% and back to 60%.
    policyVersion: "judge-local-v3", windowLimitTokens: SharedContextWindowTokens, outputReserveTokens: maxOutputTokens,
    compactionThreshold: 0.8, reductionTarget: 0.6, safetyMarginFactor: 1.2, recentWindowTokens: 10_000,
    toolOutputMaxTokens: SharedContextWindowTokens / 4, toolOutputMaxLines: DEFAULT_MAX_READ_LINES, maxCompactions: 2,
    tokenEstimate: "calibrated" as const,
    flags: { enableToolTruncation: true, enableObsMasking, enableSupersedeReads: enableObsMasking,
      enableDropEmpty: enableObsMasking, enableLlmCompaction, enableSessionNote: false },
  }
  return deepFreeze({ flags, policy, retry: { ...DefaultRetryConfig, retryableStatuses: [...DefaultRetryConfig.retryableStatuses] },
    limits: {
      wallClockTimeoutMs: runtime.wallClockTimeoutMs ?? JudgeDefaultLimits.wallClockTimeoutMs,
      totalTokenBudget: runtime.totalTokenBudget ?? JudgeDefaultLimits.totalTokenBudget,
      maxSteps: runtime.maxSteps ?? JudgeDefaultLimits.maxSteps,
      noProgressMaxRepeats: 3,
    },
    maxProbeRuns: 0, enablePocExecution: false,
    ...(runtime.modelReasoningEffort === undefined ? {} : { reasoningEffort: runtime.modelReasoningEffort }),
    // Real reports (Sherlock, Code4rena, Hound …) rarely use the harness template; one extraction call locates the
    // claim fields before a finding is declared unresolved.
    enableClaimExtraction: true,
    modelLimits: { maxContextTokens, maxOutputTokens, safetyMarginFactor: 1.2 }, profileId: runtime.modelName,
    runtime: { providerName: runtime.providerName, modelName: runtime.modelName, baseURL: runtime.modelBaseUrl,
      timeoutMs: runtime.modelTimeoutMs ?? 30_000, inputCostPerMTok: runtime.modelInputCostPerMTok,
      outputCostPerMTok: runtime.modelOutputCostPerMTok, profileVersion: "judge-local-v1",
      ingestionVersion: "snapshot-ingestion-v2", maxContextTokens, maxOutputTokens } })
}

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

const systemClock: ClockPort = { nowMs: () => Date.now() }
const systemRandom: RandomPort = { next: () => Math.random() }
const systemSleep: SleepPort = { sleep: (ms, signal) => new Promise<void>((resolveSleep) => {
  if (signal?.aborted) return resolveSleep()
  const timer = setTimeout(resolveSleep, ms)
  signal?.addEventListener("abort", () => { clearTimeout(timer); resolveSleep() }, { once: true })
}) }

const assertSnapshotRoot = async (root: string) => {
  const stat = await lstat(root)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Snapshot root must be a real directory")
  await readdir(root)
}

export const createProductionHealthHandler = (credential: string) => async (request: Request) => {
  if (!isAuthorizedLocalRequest(request, credential))
    return localAuthenticationRequired()
  const url = new URL(request.url)
  if (request.method === "GET" && url.pathname === "/v1/health") return Response.json({
    endpointId: "harness-local-runtime",
    apiVersion: ApiCompatibility.apiVersion,
    buildVersion: String(process.env.HARNESS_BUILD_VERSION ?? "1"),
    capabilities: ["health", "api-version", "judge-submission", "worker", "poc-execution-disabled", "static-verdicts-tv4"],
    judgeExecution: "static-tv4",
    enablePocExecution: productionJudgeConfig.enablePocExecution,
  })
  return Response.json({ error: { code: "unavailable", message: "Judge execution is not production-ready" } }, { status: 503 })
}

interface ProductionStartupOperations {
  createStore(databaseUrl: string): PostgresRunStore
  resolveSnapshotRoot(snapshotDir: string): Promise<string>
  startCheckedLocalServer: typeof startCheckedLocalServer
  getCredential?(): Promise<string>
  createGateway?(): ModelGatewayPort
  bind?(options: { hostname: string; port: number; fetch(request: Request): Promise<Response> }): {
    hostname: string; port: number; stop(closeActive?: boolean): unknown
  }
}

const productionStartupOperations: ProductionStartupOperations = {
  createStore: (databaseUrl) => new PostgresRunStore({ url: databaseUrl }),
  resolveSnapshotRoot: realpath,
  startCheckedLocalServer,
}

/** Starts the loopback API and polling worker over real local adapters; verdicts are concluded under the TV4 rules. */
export const startProductionLocalServer = async (options: {
  databaseUrl: string
  modelApiKey: string
  modelName: string
  providerName: string
  modelBaseUrl?: string
  modelTimeoutMs?: number
  modelMaxOutputTokens?: number
  modelMaxContextTokens?: number
  modelReasoningEffort?: ReasoningEffort
  modelInputCostPerMTok?: number
  modelOutputCostPerMTok?: number
  maxSteps?: number
  totalTokenBudget?: number
  wallClockTimeoutMs?: number
  serverPassword?: string
  enableObsMasking?: boolean
  enableLlmCompaction?: boolean
  snapshotDir: string
  hostname: string
  port: number
}) => startProductionLocalServerWithOperations(options, productionStartupOperations)

/** Compose the Judge worker and HTTP handler under a listener already owned by the CLI daemon. */
export const startProductionJudgeHandler = async (options: Parameters<typeof startProductionLocalServer>[0]) => {
  let handle!: (request: Request) => Promise<Response>
  const runtime = await startProductionLocalServerWithOperations(options, {
    ...productionStartupOperations,
    bind({ hostname, port, fetch }) {
      handle = fetch
      return { hostname, port, stop() {} }
    },
  })
  return { fetch: handle, stop: runtime.stop }
}

/** Internal startup seam for verifying preflight ordering without infrastructure. */
export const startProductionLocalServerWithOperations = async (options: {
  databaseUrl: string
  modelApiKey: string
  modelName: string
  providerName: string
  modelBaseUrl?: string
  modelTimeoutMs?: number
  modelMaxOutputTokens?: number
  modelMaxContextTokens?: number
  modelReasoningEffort?: ReasoningEffort
  modelInputCostPerMTok?: number
  modelOutputCostPerMTok?: number
  maxSteps?: number
  totalTokenBudget?: number
  wallClockTimeoutMs?: number
  serverPassword?: string
  enableObsMasking?: boolean
  enableLlmCompaction?: boolean
  snapshotDir: string
  hostname: string
  port: number
}, operations: ProductionStartupOperations) => {
  if (!isLoopbackHost(options.hostname)) throw new Error("Server must bind to loopback")
  if (!options.databaseUrl || !options.modelApiKey || !options.modelName || !options.providerName)
    throw new Error("Database and model configuration are required")
  if (!["openai", "openrouter", "9router"].includes(options.providerName))
    throw new Error("Unsupported model provider")
  const providerConfig = resolveProductionProvider({ providerName: options.providerName, apiKey: options.modelApiKey,
    model: options.modelName, baseURL: options.modelBaseUrl })
  const password = operations.getCredential ? undefined : requireLocalServerPassword(options.serverPassword ?? process.env.HARNESS_SERVER_PASSWORD)
  const validatedOptions = { ...options, modelBaseUrl: providerConfig.baseURL }
  const store = operations.createStore(options.databaseUrl)
  try {
    const snapshotRoot = await operations.resolveSnapshotRoot(options.snapshotDir)
    const started = await operations.startCheckedLocalServer(options, {
      checkSnapshot: () => assertSnapshotRoot(options.snapshotDir),
      async pingDatabase() { await store.client.sql`select 1` },
      getCredential: async () => requireLocalServerPassword(operations.getCredential ? await operations.getCredential() : password),
      listen(hostname, port, _fetch, credential) {
        const config = makeProductionJudgeConfig(validatedOptions)
        const ids = createIdGenerator(systemIdSources)
        const runtime = createJudgeRuntime({
          store,
          snapshots: new ProductionSnapshotResolver(snapshotRoot),
          ids, workerId: ids.next("worker_"), config,
          cursorSecret: ids.next("cursor_"), credential,
          secrets: [options.modelApiKey, options.databaseUrl],
          async runnerDeps(_claim, runId) {
            const run = await store.loadRun(runId)
            if (!run?.snapshotId) throw new Error("admitted Judge snapshot is missing")
            const snapshot: SourceSnapshotPort = new ProductionSnapshotResolver(snapshotRoot)
            const gateway = operations.createGateway?.() ?? new RealModelGateway({ ...providerConfig,
              timeoutMs: options.modelTimeoutMs, reasoningEffort: options.modelReasoningEffort, secrets: [options.modelApiKey], inputCostPerMTok: options.modelInputCostPerMTok,
              outputCostPerMTok: options.modelOutputCostPerMTok })
            return { gateway, contextEngine: new ProductionContextEngine(createO200kTokenizer()), snapshot,
              tools: new ToolRegistry({ snapshot, snapshotId: run.snapshotId, secrets: [options.modelApiKey] }),
              security: new ProductionSecurityFilter(), ingestion: new SnapshotIngestion({ source: snapshot }),
              sanitizer: new ConservativePocPolicy({ compilerAvailable: false }),
              verification: unavailableVerification,
              cancellation: new PostgresCancellation(store.client), clock: systemClock, random: systemRandom, sleep: systemSleep, ids,
              }
          },
        })
        const health = createProductionHealthHandler(credential)
        const listener = { hostname, port, fetch: (request: Request) =>
          request.method === "GET" && new URL(request.url).pathname === "/v1/health" ? health(request) : runtime.api.fetch(request) }
        const server = operations.bind ? operations.bind(listener) : Bun.serve(listener)
        const worker = startPollingWorker(() => runtime.worker.runOnce(), 250, 5_000, () => store.close())
        return { hostname: server.hostname, port: server.port, async stop() { await worker.stop(); server.stop(true) } }
      },
    })
    return { server: started.listener, async stop() { await started.stop() } }
  } catch (error) {
    await store.close()
    throw error
  }
}
