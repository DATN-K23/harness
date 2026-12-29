/**
 * Labels the findings of one run: sends each report in findings.json to the existing Judge and stores its verdict in the
 * finding's `judge` field. A label never removes a finding. Calls a paid model, about 90,000 tokens per finding.
 *
 *   bun run audit:judge -- --dir <run-folder> --store <snapshot-dir>
 *
 * Findings that already have a label are skipped, so a stopped run can be continued. The events of every Judge run are
 * kept in judge-<findingId>-<runId>.json.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { FindingsFileSchema, JudgeVerdictSchema, type TrajectoryEvent } from "@harness/protocol"
import { InMemoryRunStore } from "@harness/core/testing"
import { abortable, writeWhole } from "./audit-io"
import { ensureRootEnvLoaded, type RuntimeConfig } from "./config"
import { createRealGateway, runCli } from "./index"

/** Findings are stored strongest first, so the cap leaves out the weakest ones. */
const MaxJudgedPerRun = 10
const AttemptTimeoutMs = "300000"
/** A reasoning model spends its thinking from the output allowance. */
const MaxOutputTokens = "8192"

export interface AuditJudgeResult {
  judged: { findingId: string; verdict: string; reason: string }[]
  /** Judge runs that ended without a verdict; these findings keep no label and are sent again next time. */
  failed: string[]
  /** Findings over the cap, not sent. */
  skipped: string[]
  totalTokens: number
}

export const runAuditJudge = async (
  options: { dir: string; store: string; signal?: AbortSignal },
  env: Record<string, string | undefined>,
  print: (line: string) => void = () => {},
): Promise<AuditJudgeResult> => {
  const file = join(options.dir, "findings.json")
  const artifact = FindingsFileSchema.parse(JSON.parse(await readFile(file, "utf8")))
  const waiting = artifact.findings.filter((finding) => finding.judge === undefined)
  const result: AuditJudgeResult = {
    judged: [], failed: [], skipped: waiting.slice(MaxJudgedPerRun).map(({ findingId }) => findingId), totalTokens: 0,
  }
  const temp = await mkdtemp(join(tmpdir(), "audit-judge-"))
  try {
    for (const finding of waiting.slice(0, MaxJudgedPerRun)) {
      options.signal?.throwIfAborted()
      const report = join(temp, `${finding.findingId}.md`)
      // Without a claimed severity the Judge cannot conclude `valid` from its two directions when the last reply fails.
      await writeFile(report, `${finding.reportMarkdown}\nSeverity: ${finding.severity}\n`)
      const events: TrajectoryEvent[] = []
      const store = new InMemoryRunStore({ clock: { nowMs: Date.now } })
      store.onAppend((event) => events.push(event))
      print(`== ${finding.findingId} ${finding.title}`)
      await runCli(
        ["run", "--snapshot", artifact.snapshotId, "--finding", report, "--timeout", AttemptTimeoutMs, "--max-output-tokens", MaxOutputTokens],
        {
          env, snapshotDir: options.store, storeFactory: () => store, stdout: print, stderr: print,
          ...(options.signal === undefined ? {} : {
            gatewayFactory: (config: RuntimeConfig) => abortable(createRealGateway(config, [config.modelApiKey]), options.signal!),
          }),
        },
      )
      const runId = events[0]?.runId
      // Nothing started: the settings or the snapshot are wrong, and every other finding would fail the same way.
      if (runId === undefined) throw new Error(`The Judge did not start for ${finding.findingId}; see the error above`)
      await writeFile(join(options.dir, `judge-${finding.findingId}-${runId}.json`), JSON.stringify(events, null, 2) + "\n")
      result.totalTokens += (await store.loadModelAttempts(runId)).reduce((sum, attempt) => sum + attempt.totalTokens, 0)

      const verdict = JudgeVerdictSchema.safeParse(events.find((event) => event.type === "run.completed")?.payload.verdict).data
      if (verdict === undefined) {
        result.failed.push(finding.findingId)
        continue
      }
      finding.judge = { runId, verdict: verdict.validity, ...(verdict.severity === undefined ? {} : { severity: verdict.severity }) }
      // Saved after every paid verdict.
      await writeWhole(file, FindingsFileSchema.parse(artifact))
      result.judged.push({ findingId: finding.findingId, verdict: verdict.validity, reason: verdict.summary })
    }
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
  return result
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { dir: { type: "string" }, store: { type: "string" } } })
    if (!values.dir || !values.store) throw new Error("audit:judge needs --dir <run-folder> and --store <snapshot-dir>")
    ensureRootEnvLoaded()
    const result = await runAuditJudge({ dir: resolve(values.dir), store: resolve(values.store) }, process.env, console.log)
    console.log(JSON.stringify(result, null, 2))
    if (result.failed.length > 0) process.exitCode = 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
