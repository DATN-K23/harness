import type { CardsFile } from "@harness/protocol"
import type { View } from "./views"

const fields = ["calls", "modifiers", "externalCalls", "inheritedBy", "declaresState", "readsState", "writesState"] as const
type Field = typeof fields[number]
type Fact = { from: string, to: string, field: Field, sources: number[], provenance: "EXTRACTED" }
export type Layer = { provenance: "EXTRACTED", links: Fact[] }

// Summarize only explicit entries. Names in externalCalls are interface or library symbols,
// never a claim about the runtime implementation. Only the card carrying the field is cited.
export function extract(cards: CardsFile): Layer {
  if (cards.method !== "slither") throw new Error("Slither metadata required")
  const byId = new Map(cards.cards.map(card => [card.id, card.contract]))
  const facts = new Map<string, Fact>()
  for (const [index, card] of cards.cards.entries()) {
    for (const field of fields) {
      const targets = new Set<string>()
      for (const value of card[field]) {
        const target = field === "calls" || field === "modifiers" ? byId.get(value)
          : field === "inheritedBy" ? value : value.split(".")[0]
        if (target && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(target)) targets.add(target)
      }
      for (const to of targets) {
        const from = card.contract
        if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(from)) throw new Error("Invalid cards contract")
        const key = JSON.stringify([from, field, to])
        const fact: Fact = facts.get(key) ?? { from, field, to, sources: [], provenance: "EXTRACTED" }
        fact.sources.push(index + 1)
        facts.set(key, fact)
      }
    }
  }
  return { provenance: "EXTRACTED", links: [...facts.values()] }
}

export function coverageOf(layer: Layer, views: View[]) {
  const unique = (numbers: number[]) => [...new Set(numbers)].sort((a, b) => a - b)
  const extracted = unique(layer.links.flatMap(l => l.sources))
  const inferred = unique(views.flatMap(v => [...v.components, ...v.links].flatMap(item => item.sources)))
  return { extracted, inferred, combined: unique([...extracted, ...inferred]) }
}
