/**
 * Audit step B3: reads cards.json, goals.json and bundles.json of one run and writes findings.json. Calls a paid model.
 *
 *   bun run audit:findings -- --dir <run-folder> --store <snapshot-dir>
 *
 * The model comes from AUDIT_MODEL_BASE_URL, AUDIT_MODEL_NAME, AUDIT_MODEL_API_KEY and AUDIT_MODEL_REASONING_EFFORT.
 * findings.trace.json keeps every request, tool call and reply, also when the run stops halfway.
 */
import { existsSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { CardsFileSchema, ReasoningEfforts, type ReasoningEffort } from "@harness/protocol"
import {
  DiskSourceSnapshot, FindingWindowTokens, MultiTurnRunner, ProductionContextEngine, ToolRegistry,
  buildAuditFindings, createO200kTokenizer, type FindingBuilderResult, type MultiTurnRunInput,
} from "@harness/core"
import { InMemoryRunStore } from "@harness/core/testing"
import { RealModelGateway } from "@harness/llm"
import { ConfigValidationError, ensureRootEnvLoaded } from "./config"

const AttemptTimeoutMs = 300_000
const RunTimeoutMs = 900_000

const modelFrom = (env: Record<string, string | undefined>) => {
  const read = (key: string) => env[key]?.trim() ?? ""
  const missing = ["AUDIT_MODEL_BASE_URL", "AUDIT_MODEL_NAME", "AUDIT_MODEL_API_KEY"].filter((key) => read(key) === "")
  if (missing.length > 0) throw new ConfigValidationError(`Missing in .env: ${missing.join(", ")}`, missing)
  const effort = read("AUDIT_MODEL_REASONING_EFFORT")
  if (effort !== "" && !(ReasoningEfforts as readonly string[]).includes(effort))
    throw new ConfigValidationError(`AUDIT_MODEL_REASONING_EFFORT must be one of ${ReasoningEfforts.join(", ")}`)
  return {
    baseURL: read("AUDIT_MODEL_BASE_URL"), name: read("AUDIT_MODEL_NAME"), apiKey: read("AUDIT_MODEL_API_KEY"),
    ...(effort === "" ? {} : { reasoningEffort: effort as ReasoningEffort }),
  }
}

export const runAuditFindings = async (
  options: { dir: string; store: string },
  env: Record<string, string | undefined>,
): Promise<FindingBuilderResult> => {
  const model = modelFrom(env)
  const out = join(options.dir, "findings.json")
  const trace = join(options.dir, "findings.trace.json")
  // A paid result is never overwritten.
  for (const file of [out, trace]) if (existsSync(file)) throw new Error(`${file} already exists; move it away before running again`)
  const read = async (name: string): Promise<unknown> => JSON.parse(await readFile(join(options.dir, name), "utf8"))
  const [cards, goals, bundles] = await Promise.all([read("cards.json"), read("goals.json"), read("bundles.json")])
  const { snapshotId } = CardsFileSchema.parse(cards)

  const store = new InMemoryRunStore({ clock: { nowMs: Date.now } })
  const snapshot = new DiskSourceSnapshot({ storageDir: options.store, snapshotId })
  const inner = new MultiTurnRunner({
    store, snapshot, secrets: [model.apiKey],
    gateway: new RealModelGateway({
      apiKey: model.apiKey, model: model.name, baseURL: model.baseURL, timeoutMs: AttemptTimeoutMs,
      reasoningEffort: model.reasoningEffort,
      // OpenCode Go refuses a request without a session id and asks clients to name themselves.
      headersFor: (request) => ({ "x-opencode-session": request.runId, "User-Agent": "audit-agent/1.0" }),
    }),
    registry: new ToolRegistry({ snapshot, snapshotId, secrets: [model.apiKey] }),
    contextEngine: new ProductionContextEngine(createO200kTokenizer()),
  })
  const runIds: string[] = []
  const runner = {
    execute: async (input: MultiTurnRunInput) => {
      const result = await inner.execute(input)
      runIds.push(result.runId)
      return result
    },
  }
  try {
    const result = await buildAuditFindings({ cards, goals, bundles }, {
      runner, model: model.name,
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
    if (runIds.length > 0) {
      const runs = await Promise.all(runIds.map(async (runId) => ({ runId, events: await store.loadEvents({ runId }) })))
      await writeFile(trace, JSON.stringify(runs, null, 2) + "\n")
    }
  }
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { dir: { type: "string" }, store: { type: "string" } } })
    if (!values.dir || !values.store) throw new Error("audit:findings needs --dir <run-folder> and --store <snapshot-dir>")
    ensureRootEnvLoaded()
    const { artifact, diagnostics } = await runAuditFindings({ dir: resolve(values.dir), store: resolve(values.store) }, process.env)
    console.log(JSON.stringify({ findings: artifact.findings.map((finding) => finding.title), ...diagnostics }, null, 2))
    if (diagnostics.goals.some((goal) => goal.status !== "ok")) process.exitCode = 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
