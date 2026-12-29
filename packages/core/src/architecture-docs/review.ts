import { z } from "zod"

import { merge, type View } from "./views"

export const citationRules = `Write concise Vietnamese with accents. Keep meaningful coverage across components and relationships.
For each title or relation cite the specific card implementing each action. Use headers for identity and declarations,
not to prove runtime behavior. Include the body that uses a modifier or interface, and its declaration when claiming
a specific restriction or implementation. For transfers distinguish asset, direction, recipient and relevant branch.
State important conditions, including early returns. Split different actions if needed. Avoid aliases for multiple
unrelated types. For dependencies outside the cards describe only the observed use, not guarantees or behavior
of their unseen implementations. Never assume a deployment address. Cite 1 to 4 precise card numbers per entry. Use compact JSON. Keep each claim focused.
Use only Vietnamese words, identifiers, numbers, spaces, periods, commas and hyphens for titles and relations.`

export const reviewTask = `Check each claim against the code. Keep the review compact. Use short JSON only.
The from and to identifiers and direction are part of each claim. Do not treat another model claim as evidence.
Check every clause and every cited card. If a claim is supported as written with adequate citations return
{"i":1,"issue":"ok"}. Otherwise return {"i":2,"issue":"missing","sources":[1,2]} with the COMPLETE corrected
citation list. For a wrong or overly broad statement use issue "wording" and include "text" with the corrected
Vietnamese title or relation AND the complete sources. Correct unsupported assumptions by narrowing to what is visible.
Do not change the subject or endpoints. If no honest correction is possible return {"i":3,"issue":"unsupported"}.
Return ONLY a JSON array, exactly one entry per i. No reasons or other keys. ` + citationRules

const i = z.number().int().positive()
const sources = z.array(i).min(1)
const verdicts = z.array(z.discriminatedUnion("issue", [
  z.object({ i, issue: z.literal("ok") }).strict(),
  z.object({ i, issue: z.literal("unsupported") }).strict(),
  z.object({ i, issue: z.literal("missing"), sources, text: z.string().optional() }).strict(),
  z.object({ i, issue: z.literal("wording"), sources, text: z.string().trim().min(1) }).strict(),
]))

export function claims(view: View) {
  return [...view.components, ...view.links].map((item, index) => ({ i: index + 1, ...item }))
}

export function review(view: View, raw: unknown, count: number) {
  const parsed = verdicts.safeParse(raw)
  if (!parsed.success) throw new Error("Invalid verdict at " + parsed.error.issues[0].path.join("."))
  const original = claims(view)
  const byId = new Map(parsed.data.map(v => [v.i, v]))
  if (byId.size !== original.length || parsed.data.length !== original.length) {
    throw new Error("Return every numbered claim exactly once")
  }
  const draft = structuredClone(view)
  const changes = []
  for (const claim of original) {
    const decision = byId.get(claim.i)
    if (!decision || decision.issue === "unsupported") throw new Error("Unsupported or absent claim " + claim.i)
    if (decision.issue === "ok") continue
    const item = claim.i <= draft.components.length
      ? draft.components[claim.i - 1] : draft.links[claim.i - draft.components.length - 1]
    item.sources = [...new Set(decision.sources)].sort((a,b) => a-b)
    if (decision.text !== undefined) {
      if ("title" in item) item.title = decision.text
      else item.relation = decision.text
    }
    changes.push({ issue: decision.issue, before: claim, after: item })
  }
  // Reuse the regular validation, including the allowed text alphabet, without unioning stale references.
  const checked = merge({ name: view.name, focus: view.focus, components: [], links: [] },
    { components: draft.components, links: draft.links }, count)
  if (checked.links.length !== view.links.length) throw new Error("Do not collapse distinct relations")
  return { checked, report: { name: view.name, checked: original.length, changes } }
}
