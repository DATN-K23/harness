import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { parseArgs } from "node:util"
import { runBenchmark } from "./benchmark"

const gitInfo = () => {
  try {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
    const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim() !== ""
    return { commit, dirty }
  } catch {
    return { commit: "unknown", dirty: null }
  }
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ args: process.argv.slice(2), options: {
      runs: { type: "string", default: "3" },
      models: { type: "string" },
      out: { type: "string", default: ".local/b3-benchmarks/b3-benchmark.json" },
      "max-run-tokens": { type: "string" },
      "max-stage-tokens": { type: "string" },
      "repair-attempts": { type: "string" },
    } })
    const report = await runBenchmark({
      runs: Number(values.runs),
      ...(values.models === undefined ? {} : { models: values.models.split(",").map((id) => id.trim()).filter(Boolean) }),
      ...(values["max-run-tokens"] === undefined ? {} : { maxRunTokens: Number(values["max-run-tokens"]) }),
      ...(values["max-stage-tokens"] === undefined ? {} : { maxStageTokens: Number(values["max-stage-tokens"]) }),
      ...(values["repair-attempts"] === undefined ? {} : { maxSearchRepairs: Number(values["repair-attempts"]) }),
      git: gitInfo(),
    })
    const out = resolve(values.out!)
    await mkdir(dirname(out), { recursive: true })
    await writeFile(out, JSON.stringify(report, null, 2) + "\n")
    console.log(JSON.stringify({
      out, git: report.git,
      models: report.models.map((model) => ({
        id: model.id, completionRate: model.stats.completionRate, qualityOnAnswered: model.stats.qualityOnAnswered,
        totalTokens: model.stats.totalTokens, costUsd: model.stats.costUsd,
      })),
    }, null, 2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
