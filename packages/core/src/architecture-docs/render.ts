import { coverageOf, type Layer } from "./facts"
import type { CardsFile } from "@harness/protocol"
import { isolated, type View } from "./views"

export function render(views: View[], cards: CardsFile, layer?: Layer) {
  const lines = ["# Kiến trúc hệ thống", "", `Tổng hợp từ ${cards.cards.length} card. Các số trong bảng dẫn tới danh mục nguồn bên dưới.`, ""]
  const cited = new Set<number>()
  const cite = (sources: number[]) => {
    sources.forEach(n => cited.add(n))
    return sources.join(", ")
  }
  if (layer) {
    const { extracted, inferred, combined } = coverageOf(layer, views)
    lines.push("## EXTRACTED · Dữ liệu từ card Slither", "",
      `Số card có dữ kiện trực tiếp là ${extracted.length}, số card được model dẫn là ${inferred.length}. Hợp hai lớp có ${combined.length} card.`,
      "", "Mỗi dòng gom các card cùng contract, trường dữ liệu và tên đích. Cột đích của externalCalls là tên giao diện hoặc thư viện ghi trên card. Hai đầu trùng tên biểu thị quan hệ nội bộ.", "",
      "| Contract | Trường | Đích | Card nguồn |", "|---|---|---|---|")
    for (const fact of layer.links) lines.push(`| ${fact.from} | ${fact.field} | ${fact.to} | ${cite(fact.sources)} |`)
    lines.push("", "## INFERRED · Góc nhìn do model mô tả", "")
  }
  for (const view of views) {
    lines.push(`## ${view.name}`, "", view.focus, "", "```mermaid", "flowchart TD")
    for (const c of view.components) lines.push(`  n${c.id}["${c.id}"]`)
    for (const l of view.links) lines.push(`  n${l.from} -->|"${l.relation}"| n${l.to}`)
    lines.push("```", "", "| Thành phần | Vai trò | Card |", "|---|---|---|")
    for (const c of view.components) lines.push(`| ${c.id} | ${c.title} | ${cite(c.sources)} |`)
    if (view.links.length) {
      lines.push("", "| Quan hệ | Mô tả | Card |", "|---|---|---|")
      for (const l of view.links) lines.push(`| ${l.from} → ${l.to} | ${l.relation} | ${cite(l.sources)} |`)
    }
    lines.push("", `Số thành phần chưa có liên kết trong sơ đồ này là ${isolated(view).length}.`, "")
  }
  lines.push("## Danh mục nguồn", "", "| Card | Mã | Dòng |", "|---|---|---|")
  for (const n of [...cited].sort((a,b) => a - b)) {
    const card = cards.cards[n - 1]
    lines.push(`| ${n} | \`${card.id.replace(/[\x60|<>\r\n]/g, "_")}\` | ${card.startLine}–${card.endLine} |`)
  }
  return lines.join("\n") + "\n"
}
