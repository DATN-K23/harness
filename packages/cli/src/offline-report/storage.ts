import { constants } from "node:fs"
import { lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm, writeFile } from "node:fs/promises"
import { join, resolve, sep } from "node:path"
import { z } from "zod"
import { files, identifier, ReportError, sha256, summarize, type Inputs, type OfflineReport } from "./summary"
import { markdown } from "./markdown"

const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT"
const reportName = /^[a-f0-9]{64}$/
const maxBytes = 32 * 1024 * 1024

export async function directory(path: string) {
  const info = await lstat(resolve(path))
  if (!info.isDirectory()) throw new ReportError("Cần thư mục thật, không dùng symlink")
  return realpath(path)
}

// O_NONBLOCK prevents a special file substituted between lstat and open from hanging the reader.
export async function read(dir: string, name: string, limit = maxBytes): Promise<string | undefined> {
  const path = join(dir, name)
  const info = await lstat(path).catch(error => {
    if (missing(error)) return undefined
    throw error
  })
  if (!info) return undefined
  if (!info.isFile() || info.size > limit) throw new ReportError(`Loại hoặc kích thước ${name} không hợp lệ`)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > limit) throw new ReportError(`Không thể đọc ${name}`)
    const raw = await file.readFile()
    if (raw.length !== stat.size) throw new ReportError(`Kích thước ${name} thay đổi khi đọc`)
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw)
  } finally {
    await file.close()
  }
}

const header = z.object({
  schemaVersion: z.literal(1),
  reportId: z.string().regex(reportName), runId: identifier, snapshotId: identifier, repo: identifier,
  status: z.enum(["partial", "failed", "complete"]),
  session: z.object({
    sessionId: z.uuid(), status: z.enum(["running", "completed", "partial", "failed", "cancelled"]),
  }).optional(),
})

async function saved(root: string, id: string) {
  const dir = await directory(join(root, id))
  const json = await read(dir, "report.json", 128 * 1024)
  const md = await read(dir, "report.md", 128 * 1024)
  if (!json || !md) throw new ReportError("Cặp báo cáo không đầy đủ")
  try {
    const parsed = JSON.parse(json)
    const meta = header.parse(parsed)
    const { reportId, ...body } = parsed
    if (id !== reportId || sha256(JSON.stringify(body)) !== id || markdown(parsed) !== md) {
      throw new Error()
    }
    return meta
  } catch {
    throw new ReportError("Báo cáo đã lưu không còn khớp")
  }
}

export async function history(out: string, runId?: string) {
  const root = await directory(out).catch(error => {
    if (missing(error)) return null
    throw error
  })
  if (root === null) return []
  const entries = []
  for (const name of (await readdir(root)).sort()) {
    if (!reportName.test(name)) continue
    const report = await saved(root, name)
    if (runId === undefined || runId === report.runId) {
      const time = (await lstat(join(root, name))).mtime.toISOString()
      entries.push({ ...report, savedAt: time })
    }
  }
  return entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

async function publish(root: string, report: OfflineReport) {
  const destination = join(root, report.reportId)
  const temp = await mkdtemp(join(root, ".writing-"))
  try {
    const options = { mode: 0o600, flag: "wx" }
    await writeFile(join(temp, "report.json"), JSON.stringify(report, null, 2) + "\n", options)
    await writeFile(join(temp, "report.md"), markdown(report), options)
    // A pre-existing directory (even an incomplete one) is never repaired in place.
    const exists = await lstat(destination).catch(error => {
      if (missing(error)) return undefined
      throw error
    })
    if (!exists) {
      try {
        await rename(temp, destination)
        return
      } catch (error) {
        if (!["EEXIST", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error
      }
    }
    await saved(root, report.reportId)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

export async function exportReport(dir: string, out: string, metricsDir?: string) {
  const source = await directory(dir)
  const input: Inputs = {}
  for (const name of [...files, "report-metrics"] as const) input[name] = await read(source, name + ".json")
  input.run = await read(source, "run.json", 128 * 1024)
  if (metricsDir !== undefined) {
    if (input["report-metrics"] !== undefined) throw new ReportError("Có hai nguồn report-metrics.json")
    const text = await read(await directory(metricsDir), "report-metrics.json", 128 * 1024)
    if (text === undefined) throw new ReportError("Thiếu report-metrics.json ở thư mục thống kê")
    input["report-metrics"] = text
  }
  const report = summarize(input)
  const root = await outputRoot(source, out)
  await publish(root, report)
  return report
}

export async function outputRoot(source: string, out: string) {
  // Check the nearest existing ancestor before creating any directories.
  let parent = resolve(out)
  while (true) {
    const existing = await realpath(parent).catch(error => {
      if (missing(error)) return null
      throw error
    })
    if (existing !== null) {
      if (existing === source || existing.startsWith(source + sep)) {
        throw new ReportError("Thư mục báo cáo phải nằm ngoài thư mục đầu vào")
      }
      break
    }
    parent = resolve(parent, "..")
  }
  await mkdir(out, { recursive: true, mode: 0o700 })
  return directory(out)
}
