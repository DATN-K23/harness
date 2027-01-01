import { describe, expect, test } from "bun:test"
import { buildBenchmarkInputs, runBenchmark, summarize } from "../src/b3-benchmark/benchmark"

describe("simulated B3 benchmark", () => {
  test("summarizes repeated measurements with mean, median and population standard deviation", () => {
    expect(summarize([10, 20, 30])).toEqual({ mean: 20, median: 20, stddev: Math.sqrt(200 / 3) })
    expect(summarize([1, 2, 3, 4])).toEqual({ mean: 2.5, median: 2.5, stddev: Math.sqrt(1.25) })
    expect(summarize([7])).toEqual({ mean: 7, median: 7, stddev: 0 })
    expect(summarize([])).toEqual({ mean: 0, median: 0, stddev: 0 })
  })

  test("uses a fixed ten-task dataset with input tiers of different lengths", () => {
    const first = buildBenchmarkInputs()
    const second = buildBenchmarkInputs()
    expect(first.datasetDigest).toBe(second.datasetDigest)
    expect(first.promptDigests).toEqual(second.promptDigests)
    expect(first.tasks).toHaveLength(10)
    expect(first.tasks.filter((task) => task.tier === "short")).toHaveLength(3)
    expect(first.tasks.filter((task) => task.tier === "medium")).toHaveLength(3)
    expect(first.tasks.filter((task) => task.tier === "long")).toHaveLength(4)
    const maxOf = (tier: string) => Math.max(...first.tasks.filter((task) => task.tier === tier).map((task) => task.code.length))
    const minOf = (tier: string) => Math.min(...first.tasks.filter((task) => task.tier === tier).map((task) => task.code.length))
    expect(maxOf("short")).toBeLessThan(minOf("medium"))
    expect(maxOf("medium")).toBeLessThan(minOf("long"))
    expect(new Set(first.tasks.map((task) => task.question)).size).toBe(10)
  })

  test("sends identical inputs to every model and repeats measurements with saved config and git commit", async () => {
    const report = await runBenchmark({ runs: 3, models: ["sim-accurate", "sim-repair"], git: { commit: "abc123", dirty: false } })
    expect(report.git).toEqual({ commit: "abc123", dirty: false })
    expect(report.config).toMatchObject({ runs: 3, maxRunTokens: 200_000, maxStageTokens: 1_500_000, maxSearchRepairs: 1 })
    expect(report.config.models.map((model) => model.id)).toEqual(["sim-accurate", "sim-repair"])
    expect(report.dataset.tasks).toHaveLength(10)
    for (const model of report.models) {
      expect(model.runs).toHaveLength(3)
      for (const run of model.runs) {
        expect(run.tasks.map((task) => [task.promptDigest, task.inputChars]))
          .toEqual(report.dataset.tasks.map((task) => [task.promptDigest, task.inputChars]))
      }
      expect(model.stats.completionRate).toEqual({ mean: 1, median: 1, stddev: 0 })
      expect(model.stats.qualityOnAnswered).toEqual({ mean: 1, median: 1, stddev: 0 })
      expect(model.stats.totalTokens.stddev).toBeGreaterThan(0)
      const tokens = model.runs.map((run) => run.totalTokens)
      expect(model.stats.totalTokens.mean).toBeCloseTo(tokens.reduce((a, b) => a + b, 0) / 3, 9)
      expect(model.stats.totalTokens.median).toBe(tokens.slice().sort((a, b) => a - b)[1])
    }
    const [accurate, repair] = report.models
    expect(repair!.stats.retries.mean).toBe(2)
    expect(repair!.stats.totalTokens.mean).toBeGreaterThan(accurate!.stats.totalTokens.mean)
    expect(repair!.runs[0]!.tasks.filter((task) => task.retries === 1).map((task) => task.id)).toEqual(["T-02", "T-07"])
  })

  test("keeps answer quality separate from completion for an oversized reply and retries", async () => {
    const report = await runBenchmark({ runs: 1, models: ["sim-verbose", "sim-repair"] })
    const verbose = report.models[0]!.runs[0]!
    expect(verbose.completionRate).toBe(1)
    expect(verbose.qualityOnAnswered).toBe(0.8)
    const huge = verbose.tasks.find((task) => task.id === "T-09")!
    expect(huge).toMatchObject({ status: "ok", answered: true, correct: false })
    expect(huge.tokens).toBeGreaterThan(15_000)
    expect(huge.costUsd).toBeGreaterThan(0)
    expect(verbose.totalTokens).toBeGreaterThan(40_000)
    const repaired = report.models[1]!.runs[0]!
    expect(repaired.retries).toBe(2)
    expect(repaired.tasks.filter((task) => task.retries > 0).every((task) => task.answered && task.correct)).toBe(true)
  })

  test("records cost of cancelled and failed attempts and never counts unanswered tasks as complete", async () => {
    const report = await runBenchmark({ runs: 1, models: ["sim-unreliable"] })
    const run = report.models[0]!.runs[0]!
    expect(run.answered).toBe(7)
    expect(run.correct).toBe(7)
    expect(run.completionRate).toBe(0.7)
    expect(run.qualityOnAnswered).toBe(1)
    for (const id of ["T-08", "T-09", "T-10"]) {
      const task = run.tasks.find((entry) => entry.id === id)!
      expect(task).toMatchObject({ status: "run_failed", answered: false, correct: false })
    }
    expect(run.tasks.find((task) => task.id === "T-08")!.costUsd).toBeGreaterThan(0)
    expect(run.tasks.find((task) => task.id === "T-09")!.costUsd).toBeGreaterThan(0)
    expect(run.tasks.find((task) => task.id === "T-10")!.tokens).toBe(0)
    expect(run.costUsd).toBeCloseTo(run.tasks.reduce((sum, task) => sum + task.costUsd, 0), 12)
  })

  test("a short per-run budget answers short tasks only and leaves longer tasks unanswered", async () => {
    const report = await runBenchmark({ runs: 1, models: ["sim-accurate"], maxRunTokens: 1000 })
    const run = report.models[0]!.runs[0]!
    expect(run.answered).toBe(3)
    expect(run.completionRate).toBe(0.3)
    expect(run.qualityOnAnswered).toBe(1)
    expect(run.tasks.filter((task) => !task.answered).map((task) => task.id)).toEqual(["T-04", "T-05", "T-06", "T-07", "T-08", "T-09", "T-10"])
    expect(run.tasks.filter((task) => !task.answered).every((task) => !task.correct && task.tokens === 0)).toBe(true)
  })
})
