import { inventory } from "./verification-v2"
import { architectureText, type View } from "./views"

type Selection = { id: string, text: string, sources: number[], pick: string }

export function publishViews(views: View[], selections: Selection[]) {
  const rows = inventory(views)
  const byId = new Map(selections.map(s => [s.id, s]))
  if (byId.size !== rows.length || selections.length !== rows.length || rows.some(r => !byId.has(r.id))) {
    throw new Error("Invalid publication decisions")
  }
  const result = structuredClone(views)
  const items = result.flatMap(v => [...v.components, ...v.links])
  const pending: string[] = []
  for (const [i, row] of rows.entries()) {
    const choice = byId.get(row.id)!
    if (!["original", "edit", "pending"].includes(choice.pick) ||
        (choice.pick !== "edit" && choice.text !== row.text)) throw new Error("Invalid publication decision")
    if (choice.pick === "pending") {
      pending.push(row.id)
      continue
    }
    if (!choice.sources.length || choice.sources.some(n => !Number.isInteger(n) || n < 1)) {
      throw new Error("Invalid publication evidence")
    }
    const item = items[i]
    const text = architectureText.parse(choice.text)
    if ("title" in item) item.title = text
    else item.relation = text
    item.sources = [...new Set([...row.sources, ...choice.sources])].sort((a,b) => a-b)
  }
  return { views: result, pending }
}
