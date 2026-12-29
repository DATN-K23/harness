import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { example, withMetrics } from "./fixtures/offline-report"

let temp: string, src: string, out: string
beforeEach(async () => {
  temp = await mkdtemp(join(tmpdir(), "audit-report-cli-"))
  src = join(temp, "source")
  out = join(temp, "reports")
  await mkdir(src)
})
afterEach(async () => {
  await rm(temp, { recursive: true, force: true })
})

const invoke = (...args: string[]) => {
  const file = join(import.meta.dir, "../src/audit-report.ts")
  const p = Bun.spawnSync([process.execPath, "--no-env-file", file, ...args], { cwd: temp, env: {} })
  return { code: p.exitCode, stdout: p.stdout.toString(), stderr: p.stderr.toString() }
}

test("CLI exports a partial report, and history lists it without reading the run again", async () => {
  const data = withMetrics(example(1), { findings: { totalTokens: 8, wallSeconds: 0.5 } })
  for (const [key, text] of Object.entries(data)) await writeFile(join(src, key + ".json"), text)
  const result = invoke("--dir", src, "--out", out)
  expect(result.code).toBe(0)
  const { status, reportId } = JSON.parse(result.stdout)
  expect(status).toBe("partial")
  expect(reportId).toMatch(/^[a-f0-9]{64}$/)
  const folder = join(out, reportId)
  const report = JSON.parse(await readFile(join(folder, "report.json"), "utf8"))
  expect(report.totals.totalTokens.value).toBe(50)
  const md = await readFile(join(folder, "report.md"), "utf8")
  expect(md).toContain("Goal chưa trả lời · 1")
  expect(md).toContain("Không có mục để chấm")
  await rm(src, { recursive: true })
  const list = invoke("--history", "--run-id", "demo-01", "--out", out)
  expect(list.code).toBe(0)
  expect(JSON.parse(list.stdout)).toMatchObject([{ reportId, status }])
  expect(JSON.parse(invoke("--history", "--run-id", "unknown", "--out", out).stdout)).toEqual([])
})

test("invalid input and unsupported flags fail safely without a partial publication", async () => {
  await writeFile(join(src, "cards.json"), '{"raw":"PRIVATE"')
  for (const args of [
    ["--dir", src], ["--invalid", "PRIVATE"], ["--dir", src, "--history"],
    ["--dir", src, "--run-id", "PRIVATE"], [],
  ]) {
    const result = invoke(...args, "--out", out)
    expect(result.code).toBe(1)
    expect(result.stderr).not.toContain("PRIVATE")
    expect(result.stderr).not.toContain(temp)
    expect(result.stdout).toBe("")
  }
  expect(await readdir(temp)).toEqual(["source"])
})

test("help and default location work without any application runtime", async () => {
  expect(invoke("--help").stdout).toContain("--history")
  await writeFile(join(src, "cards.json"), example().cards)
  const result = invoke("--dir", src)
  expect(result.code).toBe(0)
  expect(await readdir(join(temp, ".local", "audit-reports"))).toEqual([JSON.parse(result.stdout).reportId])
})

test("external metrics are bound to one snapshot and never copied to source", async () => {
  const input = example(1)
  for (const [key, text] of Object.entries(input)) await writeFile(join(src, key + ".json"), text)
  const run = () => invoke("--dir", src, "--metrics-dir", temp, "--out", out)
  expect(run().code).toBe(1)
  const extra = withMetrics(input, {
    findings: { totalTokens: 60, progress: { completed: 1, failed: 1, skipped: 0 } },
  })["report-metrics"]
  await writeFile(join(temp, "report-metrics.json"), extra)
  const result = run()
  expect(result.code).toBe(0)
  const md = await readFile(join(out, JSON.parse(result.stdout).reportId, "report.md"), "utf8")
  expect(md).toContain("1 hoàn tất, 1 lỗi, 0 bỏ qua")
  expect(await readdir(src)).not.toContain("report-metrics.json")
  await writeFile(join(src, "report-metrics.json"), extra)
  expect(run().code).toBe(1)
})
