import { mkdtemp, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { directory, read, outputRoot } from "../offline-report/storage"
import { ReportError, sha256 } from "../offline-report/summary"
import { account } from "./accounting"
import { markdown, csv } from "./render"

export async function exportB3(dir: string, out: string) {
  const source = await directory(dir)
  const required = async (name: string) => {
    const data = await read(source, name)
    if (!data) throw new ReportError(`Thiếu ${name}.`)
    return data
  }
  const run = await required("run.json")
  const report = account({ run, goals: await required("goals.json"),
    findings: await required("findings.json"), trace: await required("findings.trace.json") })
  if (await required("run.json") !== run) throw new ReportError("Phiên thay đổi trong khi đọc.")
  const files = {
    "report.json": JSON.stringify(report, null, 2) + "\n",
    "report.md": markdown(report),
    "goals.csv": csv(report),
  }
  const root = await outputRoot(source, out)
  const target = join(root, sha256(JSON.stringify(files)))
  const temp = await mkdtemp(join(root, ".b3-"))
  try {
    for (const [name, data] of Object.entries(files)) {
      await writeFile(join(temp, name), data, { mode: 0o600, flag: "wx" })
    }
    try { await rename(temp, target) } catch (e) {
      if (!["ENOTEMPTY", "EEXIST"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e
      const existing = await directory(target)
      for (const [name, data] of Object.entries(files)) {
        if (await read(existing, name) !== data) throw new ReportError("Báo cáo đã lưu không còn khớp.")
      }
    }
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
  return { target, sessionId: report.sessionId, answered: report.answered, total: report.total }
}

if (import.meta.main) {
  const help = "bun run audit:report:b3 --dir <thư mục phiên đã lưu> [--out <thư mục báo cáo>]"
  try {
    const { values } = parseArgs({ args: process.argv.slice(2), options: {
      dir: { type: "string" }, out: { type: "string", default: ".local/b3-reports" }, help: { type: "boolean" },
    } })
    if (values.help) console.log(help)
    else if (!values.dir || !values.out) throw new ReportError(help)
    else console.log(JSON.stringify(await exportB3(values.dir, values.out), null, 2))
  } catch (e) {
    console.error(e instanceof ReportError ? e.message : "Không thể xuất báo cáo B3.")
    process.exitCode = 1
  }
}
