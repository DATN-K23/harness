import type { CardsFile } from "@harness/protocol"
import { publishViews } from "./publication-v3"
import { render } from "./render"
import { coverageOf, type Layer } from "./facts"
import { declarationRefs } from "./verification-v2"
import { glossary, definitions } from "./verification-v3"
import type { verifyViewsV3 } from "./verify-v3-engine"
import type { VerificationAttempt } from "./session"
import type { View } from "./views"

export function reportV3(views: View[], cards: CardsFile, extracted: Layer,
  checked: Awaited<ReturnType<typeof verifyViewsV3>>, attempts: VerificationAttempt[]) {
  const publication = publishViews(views, checked)
  const markdown = render(publication.views, cards, extracted) + "\n" + [
    "# Verification V3 · Tài liệu kiến trúc", "",
    "Số nguồn là thứ tự card. Cột dòng ghi số card và dòng mã gốc. Cột khai báo bổ sung tra theo tên biến trên các dòng này trong cùng hợp đồng, modifier và tên duy nhất được nêu trong câu. Mục pending giữ câu gốc để đối chiếu, chưa được duyệt.", "",
    "| Mã | Chủ thể | Mô tả | Quyết định | Nguồn | Dòng đối chiếu | Khai báo bổ sung | Đánh giá câu gốc |", "|---|---|---|---|---|---|---|---|",
    ...checked.map(r => "| " + [r.id, r.subject, r.text, r.pick, r.sources.join(", "),
      r.anchors.map(a => a.card + "@" + a.line).join(", "),
      [...new Set([...glossary(r.anchors, cards.cards), ...definitions(r.sources, cards.cards), ...declarationRefs(r.text, r.sources, cards).map(a => a.card)])]
        .filter(n => !r.sources.includes(n)).join(", "), r.defect].join(" | ") + " |"),
  ].join("\n") + "\n"
  attempts.sort((a, b) => a.step - b.step || a.retry - b.retry)
  const sum = (key: "promptTokens" | "completionTokens" | "totalTokens" | "costUsd") =>
    attempts.reduce((n, a) => n + a.usage[key], 0)
  const usage = { promptTokens: sum("promptTokens"), completionTokens: sum("completionTokens"),
    totalTokens: sum("totalTokens"), costUsd: attempts.some(a => a.usage.pricing === "unpriced") ? null : sum("costUsd") }
  const decisions = checked.map(row => ({ ...row, anchors: row.anchors.map(({ card, line }) => ({ card, line })) }))
  const result = { ...publication, extracted, coverage: coverageOf(extracted, publication.views), decisions, attempts, usage }
  return { markdown, result }
}
