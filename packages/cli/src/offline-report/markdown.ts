import type { OfflineReport, Stage } from "./summary"

const names: Record<Stage, string> = {
  cards: "Card", graphs: "Graph", goals: "B1 · Goal", bundles: "B2 · Bundle",
  findings: "B3 · Finding", judge: "Judge · Đã gắn nhãn",
}
const status = { complete: "Đầy đủ", partial: "Một phần", failed: "Có lỗi" }
const states = {
  recorded: "Đã ghi nhận", missing: "Thiếu dữ liệu", partial: "Một phần", failed: "Có lỗi",
  skipped: "Bỏ qua", not_applicable: "Không có mục để chấm", unknown: "Chưa xác định",
}
const show = (n: number | null) => n === null ? "—" : String(Number.isInteger(n) ? n : Number(n.toPrecision(15)))

export function markdown(r: OfflineReport): string {
  const { labels, diagnostics: d, totals } = r
  const measured = (m: typeof totals.costUsd) => `${show(m.value)} (${m.measuredStages}/${r.stages.length})`
  return [
    "# Báo cáo hậu kiểm Audit",
    "",
    `**Mức đầy đủ của hồ sơ · ${status[r.status]}**`,
    "",
    `- Repo \`${r.repo}\``,
    `- Run \`${r.runId}\``,
    `- Snapshot \`${r.snapshotId}\``,
    `- Mã báo cáo \`${r.reportId}\``,
    `- Dấu vân tay dữ liệu \`${r.artifactsDigest}\``,
    "",
    ...(r.session ? [
      "## Phiên thực thi",
      "",
      `- Session · \`${r.session.sessionId}\``,
      `- Trạng thái đã lưu · \`${r.session.status}\``,
      `- Bắt đầu · ${r.session.startedAt}`,
      `- Cập nhật · ${r.session.updatedAt}`,
      `- Kết thúc · ${r.session.endedAt ?? "—"}`,
      `- Thời gian toàn phiên (giây) · ${show(r.session.wallSeconds)}`,
      "",
      "| Phần | Trạng thái phiên | Dùng lại | Tổng mục | Xong | Lỗi hoặc thiếu nhãn |",
      "|---|---|---|---:|---:|---:|",
      ...r.stages.map(s => [
        "", names[s.stage], s.sessionState, s.reused ? "Có" : "Không",
        s.counts?.total ?? "—", s.counts?.ok ?? "—", s.counts?.failed ?? "—", "",
      ].join(" | ").trim()),
      "",
      "## Hồ sơ đã lưu",
      "",
    ] : []),
    "| Phần | Trạng thái | Số mục | Token | Giây | USD |",
    "|---|---|---:|---:|---:|---:|",
    ...r.stages.map(s => [
      "", names[s.stage], states[s.state], show(s.count), show(s.totalTokens),
      show(s.wallSeconds), show(s.costUsd), "",
    ].join(" | ").trim()),
    `| **Tổng đã đo** | | | ${measured(totals.totalTokens)} | ${measured(totals.stageSeconds)} | ${measured(totals.costUsd)} |`,
    "",
    "Dấu — chỉ số chưa biết. Số trong ngoặc cho biết số phần có số đo trên sáu phần. " +
      "Tổng giây cộng theo từng phần, có thể gồm các khoảng thời gian chồng nhau.",
    "",
    ...r.stages.flatMap(s => s.progress ? [
      `- ${names[s.stage]} · ${s.progress.completed} hoàn tất, ${s.progress.failed} lỗi, ${s.progress.skipped} bỏ qua`, "",
    ] : []),
    "## Tình trạng bàn giao",
    "",
    `- Mục B1 bỏ qua · ${show(d.targetsSkipped)}`,
    `- B1 bị cắt ngắn · ${d.truncated === null ? "—" : d.truncated ? "Có" : "Không"}`,
    `- Lỗi xếp hạng được ghi nhận · ${show(d.graphRankFailures)}`,
    `- Goal thiếu bundle · ${show(d.missingBundles)}`,
    `- Goal chưa trả lời · ${show(d.unansweredGoals)}`,
    "",
    "## Nhãn Judge",
    "",
    ...(labels ? [
      "| Valid | Invalid | Unverified | Chưa có nhãn |",
      "|---:|---:|---:|---:|",
      `| ${labels.valid} | ${labels.invalid} | ${labels.unverified} | ${labels.pending} |`,
    ] : ["Thiếu dữ liệu để kiểm đếm nhãn."]),
    "",
    "Báo cáo chỉ phản ánh tệp đã lưu. Không suy ra độ chính xác, số lỗi thực tế hoặc việc đã chạy Judge từ danh sách rỗng.",
    "",
  ].join("\n")
}
