import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, truncate, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { exportReport, history } from "../src/offline-report/storage"
import { example, labeled } from "./fixtures/offline-report"

let temp: string, source: string, out: string
beforeEach(async () => {
  temp = await mkdtemp(join(tmpdir(), "audit-summary-"))
  source = join(temp, "input")
  out = join(temp, "history")
  await mkdir(source)
  for (const [key, value] of Object.entries(labeled())) await writeFile(join(source, key + ".json"), value)
})
afterEach(async () => {
  await rm(temp, { force: true, recursive: true })
})

test("the report is a private pair, stable on repeat and independent of unrelated files", async () => {
  expect(await history(out)).toEqual([])
  const r = await exportReport(source, out)
  const folder = join(out, r.reportId)
  const json = await readFile(join(folder, "report.json"), "utf8")
  const md = await readFile(join(folder, "report.md"), "utf8")
  expect(JSON.parse(json)).toEqual(r)
  expect(md).toContain(r.reportId)
  expect(md).toContain("| 1 | 1 | 1 | 1 |")
  for (const secret of ["PRIVATE", source, "Example.read", "src/Example.sol"]) {
    expect(json + md).not.toContain(secret)
  }
  expect((await stat(join(folder, "report.md"))).mode & 0o077).toBe(0)
  const before = await history(out)
  await writeFile(join(source, "cases.json"), "PRIVATE")
  await symlink(join(temp, "missing"), join(source, "findings.trace.json"))
  expect(await exportReport(source, out)).toEqual(r)
  expect(await history(out)).toEqual(before)
  expect(await readdir(out)).toEqual([r.reportId])
  for (const [name, content] of Object.entries(labeled())) {
    expect(await readFile(join(source, name + ".json"), "utf8")).toBe(content)
  }
})

test("two simultaneous publications share one complete pair", async () => {
  const reports = await Promise.all([exportReport(source, out), exportReport(source, out)])
  expect(reports[0].reportId).toBe(reports[1].reportId)
  expect(await readdir(out)).toEqual([reports[0].reportId])
  expect(await history(out)).toHaveLength(1)
})

test("different content with the same runId gets a separate version", async () => {
  const first = await exportReport(source, out)
  await writeFile(join(source, "findings.json"), example().findings)
  const second = await exportReport(source, out)
  expect(first.runId).toBe(second.runId)
  expect(first.reportId).not.toBe(second.reportId)
  expect(await history(out, first.runId)).toHaveLength(2)
  expect(await history(out, "other")).toHaveLength(0)
})

test("never overwrites damaged history or writes into the input", async () => {
  await expect(exportReport(source, join(source, "a", "b"))).rejects.toThrow()
  expect(await readdir(source)).not.toContain("a")
  const first = await exportReport(source, out)
  const folder = join(out, first.reportId)
  await writeFile(join(folder, "report.md"), "keep")
  await expect(exportReport(source, out)).rejects.toThrow()
  expect(await readFile(join(folder, "report.md"), "utf8")).toBe("keep")
  await rm(join(folder, "report.json"))
  await expect(history(out)).rejects.toThrow()
  await expect(exportReport(source, out)).rejects.toThrow()
  expect(await readdir(out)).toEqual([first.reportId])
})

test("rejects oversize files, directories and symlinks without publishing", async () => {
  const path = join(source, "graphs.json")
  await truncate(path, 32 * 1024 * 1024 + 1)
  await expect(exportReport(source, out)).rejects.toThrow()
  await rm(path)
  await mkdir(path)
  await expect(exportReport(source, out)).rejects.toThrow()
  await rm(path, { recursive: true })
  await symlink(join(source, "cards.json"), path)
  await expect(exportReport(source, out)).rejects.toThrow()
  expect(await history(out)).toEqual([])
})
