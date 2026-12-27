import { z } from "zod"
import { CardsFileSchema, checkAuditArtifactLinks } from "@harness/protocol"

export function readCards(raw: unknown) {
  const input = CardsFileSchema.safeParse(raw)
  if (!input.success || !input.data.cards.length || checkAuditArtifactLinks({ cards: input.data }).length) {
    throw new Error("Invalid cards or references")
  }
  return input.data
}

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/)
export const architectureText = z.string().trim().min(1).max(500).regex(/^[\p{L}\p{M}\p{N} .,():+/_&%\u2192\u2013\u2014;-]+$/u)
const sources = z.array(z.number().int().positive()).min(1)
const topic = z.object({ name: id, focus: architectureText }).strict()
const component = z.object({ id, title: architectureText, sources }).strict()
const link = z.object({ from: id, to: id, relation: architectureText, sources }).strict()
const update = z.object({ components: z.array(component), links: z.array(link) }).strict()
export type View = z.infer<typeof topic> & z.infer<typeof update>

export function topics(raw: unknown, max: number) {
  const result = z.array(topic).min(1).max(max).safeParse(raw)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new Error(`Expected array of 1 to ${max} views, ${issue.code} at ${issue.path.join(".")}`)
  }
  if (result.data[0].name !== "SystemArchitecture") throw new Error("First name must be SystemArchitecture")
  const values = result.data
  if (new Set(values.map(v => v.name)).size !== values.length ||
      new Set(values.map(v => v.focus.toLowerCase().replace(/\s+/g, " "))).size !== values.length) {
    throw new Error("Duplicate name or focus")
  }
  return values
}

export function isolated(view: View) {
  const connected = new Set(view.links.flatMap(l => [l.from, l.to]))
  return view.components.map(c => c.id).filter(id => !connected.has(id))
}

export function merge(current: View, raw: unknown, count: number): View {
  const parsed = update.safeParse(raw)
  if (!parsed.success) throw new Error("Invalid update at " + parsed.error.issues[0].path.join("."))
  const draft = structuredClone(current)
  function add<T extends { sources: number[] }>(items: T[], incoming: T[], key: (item: T) => string) {
    const index = new Map(items.map(item => [key(item), item]))
    for (const item of incoming) {
      if (item.sources.some(n => n > count)) throw new Error("Unknown source number")
      const old = index.get(key(item))
      if (old && "title" in old && "title" in item && old.title !== item.title) throw new Error("Conflicting title")
      item.sources = [...new Set([...(old?.sources ?? []), ...item.sources])].sort((a, b) => a - b)
      index.set(key(item), item)
    }
    return [...index.keys()].sort().map(k => index.get(k)!)
  }
  draft.components = add(draft.components, parsed.data.components, c => c.id)
  draft.links = add(draft.links, parsed.data.links, l => JSON.stringify([l.from, l.to, l.relation]))
  if (!draft.components.length) throw new Error("Empty view")
  const ids = new Set(draft.components.map(c => c.id))
  if (draft.links.some(l => !ids.has(l.from) || !ids.has(l.to))) throw new Error("Unknown link endpoint")
  return draft
}
