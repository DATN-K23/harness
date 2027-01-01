import { labels, sumUsages, type Report } from "./accounting"

const fmt = (v: number) => v.toLocaleString("vi-VN")
const seconds = (ms: number) => (ms / 1000).toLocaleString("vi-VN", { minimumFractionDigits: 3 })
const tokens = (u: Report["total"]) => (u.missingUsage ? "≥ " : "") + fmt(u.knownTokens)
const usd = (u: { costUsd: number; priced: boolean; calls: number }) =>
  u.priced && u.calls > 0 ? u.costUsd.toFixed(4) : "—"
const reasonText = (reason: keyof typeof labels) => `${labels[reason]} \`${reason}\``
const allSearchUsage = (g: Report["goals"][number]) => sumUsages([...g.retries.map(r => r.usage), g.search.usage])

export function markdown(r: Report) {
  const count = (reason: keyof typeof labels) => r.goals.filter(g => g.search.reason === reason).length
  const noCalls = r.goals.filter(g => !allSearchUsage(g).calls).length
  const retries = r.goals.reduce((n, g) => n + g.retries.length, 0)
  return [
    "# B3 · Chi phí theo goal và lý do dừng",
    "",
    `**${r.runId}** · Phiên \`${r.sessionId}\``,
    "",
    `**${r.answered}/${r.goals.length} goal có câu trả lời** · ${tokens(r.total)} token · ${seconds(r.wallMs)} giây toàn bước.`,
    "",
    ...Object.keys(labels).flatMap(k => {
      const reason = k as keyof typeof labels
      return reason !== "answered" && count(reason) ? [`- ${reasonText(reason)} · ${count(reason)} goal`] : []
    }),
    `- Goal chưa gọi model · ${noCalls} (đã tính trong các nhóm trên)`,
    `- Lượt sửa JSON bổ sung · ${retries}`,
    `- B3 bị cắt ngắn theo hồ sơ · ${r.truncated ? "Có" : "Không"}`,
    "",
    "## Từng goal",
    "",
    "Các cột từ Lượt đến Giây tính tất cả lượt xử lý chính (kể cả lượt sửa JSON). Cột Tổng cộng thêm token phản biện của goal đó.",
    "",
    "| Goal | Kết quả | Lượt | Đầu vào | Đầu ra | Token chính | Giây | Phản biện | Lý luận | Cache | USD | Tổng |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...r.goals.map(g => {
      const u = allSearchUsage(g)
      const reviewTokens = g.reviews.reduce((v, a) => v + a.usage.knownTokens, 0)
      const mark = g.reviews.some(a => a.usage.missingUsage) ? "≥ " : ""
      return `| ${g.goalId} | ${reasonText(g.search.reason)} | ${u.calls} | ${fmt(u.input)} | ${fmt(u.output)} | ${tokens(u)} | ${seconds(u.elapsedMs)} | ${mark}${fmt(reviewTokens)} | ${u.reasoningCalls ? fmt(u.reasoningTokens) : "—"} | ${u.cachedCalls ? fmt(u.cachedTokens) : "—"} | ${usd(g.combined)} | ${tokens(g.combined)} |`
    }),
    "",
    "## Đối chiếu chi phí",
    "",
    "| Nhóm | Lượt gọi | Đầu vào | Đầu ra | Lý luận | Cache | USD | Tổng token | Giây trong trace |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...([["Xử lý goal", r.searches], ["Phản biện", r.reviews], ["Toàn B3", r.total]] as const).map(([name, u]) =>
      `| ${name} | ${u.calls} | ${fmt(u.input)} | ${fmt(u.output)} | ${u.reasoningCalls ? fmt(u.reasoningTokens) : "—"} (${u.reasoningCalls}/${u.calls}) | ${u.cachedCalls ? fmt(u.cachedTokens) : "—"} (${u.cachedCalls}/${u.calls}) | ${usd(u)} | ${tokens(u)} | ${seconds(u.elapsedMs)} |`),
    "",
    `Token theo \`run.json\` · ${r.recordedTokens === null ? "chưa có" : fmt(r.recordedTokens)}. Lượt thiếu số liệu · ${r.total.missingUsage}.`,
    `Token lý luận/cache chỉ cộng các lượt provider có trả số liệu; dấu — nghĩa là chưa có. Chi phí USD chỉ hiện khi mọi lượt có đơn giá xác nhận.`,
    "",
    "Thời lượng trong trace tính từ sự kiện đầu đến cuối của mỗi lượt xử lý. Thời gian toàn bước còn gồm phần điều phối.",
    "Phân loại ngân sách dựa trên quyết định cuối đã ghi. Một goal có câu trả lời vẫn có thể không có finding.",
    "Dấu ≥ chỉ tổng tối thiểu khi thiếu số liệu. Không cộng chi phí phản biện lần thứ hai.",
    "",
  ].join("\n")
}

export function csv(r: Report) {
  const rows = r.goals.map(g => {
    const u = allSearchUsage(g)
    const search = g.search.usage
    return [r.sessionId, g.goalId, g.search.reason, u.calls, u.input, u.output, u.knownTokens,
      u.elapsedMs, g.reviews.length, g.combined.knownTokens - u.knownTokens,
      g.combined.calls, g.combined.input, g.combined.output, g.combined.knownTokens,
      g.combined.elapsedMs, g.combined.missingUsage,
      u.reasoningTokens, u.reasoningCalls, u.cachedTokens, u.cachedCalls,
      g.combined.priced ? g.combined.costUsd : "", g.combined.priced ? 1 : 0,
      g.retries.length, search.calls]
  })
  return [
    "session_id,goal_id,status,search_calls,search_input,search_output,search_tokens,search_ms,review_runs,review_tokens,calls,input,output,known_tokens,elapsed_ms,missing_usage,reasoning_tokens,reasoning_calls,cached_tokens,cached_calls,cost_usd,priced,json_repairs,final_search_calls",
    ...rows.map(row => row.join(",")), "",
  ].join("\r\n")
}
