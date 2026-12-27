import { digestOf } from "../util/digest"
import type { CardsFile } from "@harness/protocol"
import { merge, topics, type View } from "./views"
import { coverageOf, extract, type Layer } from "./facts"

const document = { source_file: "architecture.json", file_type: "document" }
type Node = typeof document & { id: string, label: string, community: number, description: string, sources: number[] }
type Link = {
  source: string
  target: string
  key: number
  relation: string
  confidence: "INFERRED" | "EXTRACTED"
  source_file: string
  sources: number[]
}

export function project(views: View[], cards: CardsFile, layer?: Layer) {
  const nodes: Node[] = []
  const links: Link[] = []
  const labels: Record<number, string> = {}
  const citations = cards.cards.map(() => new Set<string>())
  const summary = ["| Sơ đồ | Thành phần | Quan hệ | Card riêng biệt |", "|---|---:|---:|---:|"]
  const names = topics(views.map(({ name, focus }) => ({ name, focus })), 4)
  if (layer) {
    if (digestOf(layer) !== digestOf(extract(cards))) throw new Error("Invalid Slither facts")
    const community = names.length
    labels[community] = "EXTRACTED · Slither"
    const symbols = new Map<string, Set<number>>()
    for (const fact of layer.links) {
      for (const name of [fact.from, fact.to]) {
        const sources = symbols.get(name) ?? new Set<number>()
        for (const n of fact.sources) {
          sources.add(n)
          citations[n - 1].add("EXTRACTED")
        }
        symbols.set(name, sources)
      }
      links.push({ source: "slither:" + fact.from, target: "slither:" + fact.to, key: links.length,
        source_file: "cards.json", confidence: "EXTRACTED", sources: fact.sources,
        relation: fact.field + " [#" + fact.sources.join(", #") + "]" })
    }
    for (const [label, sources] of symbols) {
      nodes.push({ ...document, source_file: "cards.json", community, id: "slither:" + label, label,
        description: "Tên xuất hiện trong dữ kiện Slither của các card sau", sources: [...sources].sort((a,b) => a-b) })
    }
    const stats = coverageOf(layer, views)
    summary.push(`| EXTRACTED | ${symbols.size} | ${layer.links.length} | ${stats.extracted.length} |`)
    summary.push(`| INFERRED (hợp các góc nhìn) | — | — | ${stats.inferred.length} |`)
  }
  for (const [community, topic] of names.entries()) {
    const { components, links: relations } = views[community]
    const view = merge({ ...topic, components: [], links: [] }, { components, links: relations }, cards.cards.length)
    if (components.length !== view.components.length || relations.length !== view.links.length) {
      throw new Error("Duplicate components or relations")
    }
    labels[community] = layer ? "INFERRED · " + topic.name : topic.name
    const root = topic.name
    const used = new Set<number>()
    const cite = (refs: number[]) => {
      for (const n of refs) {
        used.add(n)
        citations[n - 1].add(root)
      }
    }
    if (!layer) nodes.push({ ...document, community, id: root, label: root, description: topic.focus, sources: [] })
    for (const c of view.components) {
      cite(c.sources)
      const id = root + ":" + c.id
      nodes.push({ ...document, community, id, label: c.id, description: c.title, sources: c.sources })
      // Membership is explicit in the document. It makes no assertion about Solidity semantics.
      if (!layer) links.push({ source: root, target: id, key: links.length, source_file: document.source_file,
        relation: "contains", confidence: "EXTRACTED", sources: [] })
    }
    for (const link of view.links) {
      cite(link.sources)
      links.push({ source: root + ":" + link.from, target: root + ":" + link.to, key: links.length,
        source_file: document.source_file, confidence: "INFERRED", sources: link.sources,
        relation: link.relation + " [#" + link.sources.join(", #") + "]" })
    }
    summary.push(`| ${root} | ${components.length} | ${relations.length} | ${used.size} |`)
  }
  const total = citations.filter(set => set.size).length
  const coverage = [
    "# Đối chiếu nguồn của tài liệu kiến trúc", "",
    `Có **${total}/${cards.cards.length} card** được dẫn. Còn ${cards.cards.length - total} card chưa được dẫn.`, "",
    "[Mở bản đồ tương tác](graph.html) · [Đọc mô tả](../architecture.md)", "",
    layer ? "Nét liền (EXTRACTED) biểu diễn trường dữ liệu có trên card Slither. Chỉ tính card chứa dữ kiện."
      : "Mỗi màu ứng với một góc nhìn. Nét liền (EXTRACTED) cho biết thành phần thuộc sơ đồ nào trong tài liệu.",
    "Nét đứt (INFERRED) là quan hệ do model mô tả. Số sau dấu # là số card. Tham chiếu hợp lệ chưa xác nhận nội dung đúng.",
    "", ...summary, "", "## Danh mục card", "",
    "| # | Card | Dòng | Sơ đồ dẫn nguồn |", "|---:|---|---|---|",
    ...cards.cards.map((card, i) => {
      const id = card.id.replace(/[\x60|<>\r\n]/g, "_")
      return `| ${i + 1} | \`${id}\` | ${card.startLine}–${card.endLine} | ${[...citations[i]].join(", ") || "Chưa dẫn"} |`
    }), "",
  ].join("\n")
  return { graph: { directed: true, multigraph: true, graph: {}, nodes, links }, labels, coverage }
}

// Graphify's HTML renderer omits custom JSON attributes from its node inspector.
export function withInspector(html: string, nodes: Node[], cards: CardsFile) {
  const details = nodes.map(n => [n.id, [n.description, ...n.sources.map(i => {
    const card = cards.cards[i - 1]
    return card ? `#${i} · ${card.id} · L${card.startLine}–${card.endLine}` : `#${i}`
  })]])
  if (!html.includes("function showInfo(") || !html.includes("</body>")) {
    throw new Error("Graphify failed to provide a compatible inspector")
  }
  const serialized = JSON.stringify(details)
    .replaceAll("<", "\\u003c")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029")
  const script = `<style>
  #sidebar { width: clamp(280px, 26vw, 400px) }
  #info-panel { max-height: 55vh; overflow-y: auto; overscroll-behavior: contain }
  #legend-wrap { min-height: 90px }
  </style><script>
  (() => {
    const details = new Map(${serialized})
    const original = showInfo
    showInfo = id => {
      original(id)
      const panel = document.getElementById("info-content")
      panel.parentElement.scrollTop = 0
      const section = document.createElement("section")
      section.style.cssText = "overflow-wrap:anywhere;line-height:1.5;margin:8px 0"
      for (const line of details.get(id) || []) {
        const row = document.createElement("div")
        row.className = "field"
        row.textContent = line
        section.append(row)
      }
      panel.firstElementChild?.after(section)
    }
  })()
  </script>`
  return html.replace("</body>", () => script + "</body>")
}

