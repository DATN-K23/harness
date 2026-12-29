import { parseArgs } from "node:util"
import { exportReport, history } from "./offline-report/storage"
import { ReportError } from "./offline-report/summary"

const help = `Hậu kiểm file Audit đã lưu, không gọi model.
  bun run audit:report --dir <thư-mục-dữ-liệu> [--metrics-dir <thư-mục-thống-kê>] [--out <thư-mục-lịch-sử>]
  bun run audit:report --history [--run-id <id>] [--out <thư-mục-lịch-sử>]
Mặc định lưu tại .local/audit-reports/<reportId>/{report.json,report.md}.`

export async function main(args: string[]) {
  const { values } = parseArgs({
    args, strict: true, allowPositionals: false, options: {
      dir: { type: "string" }, out: { type: "string", default: ".local/audit-reports" },
      "metrics-dir": { type: "string" },
      history: { type: "boolean" }, "run-id": { type: "string" }, help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) return help
  const metricsDir = values["metrics-dir"]
  const invalid = values.history
    ? values.dir !== undefined || metricsDir !== undefined
    : !values.dir || metricsDir === "" || values["run-id"] !== undefined
  if (!values.out || invalid) {
    throw new ReportError(help)
  }
  if (values.history) return JSON.stringify(await history(values.out, values["run-id"]), null, 2)
  const { reportId, status, artifactsDigest } = await exportReport(values.dir!, values.out, metricsDir)
  return JSON.stringify({ reportId, status, artifactsDigest, files: ["report.json", "report.md"] }, null, 2)
}

if (import.meta.main) {
  try {
    console.log(await main(process.argv.slice(2)))
  } catch (error) {
    console.error(error instanceof ReportError ? error.message : "Không thể đọc hoặc xuất báo cáo. Xem --help.")
    process.exitCode = 1
  }
}
