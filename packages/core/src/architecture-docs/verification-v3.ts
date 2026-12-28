import { z } from "zod"

import { sanitizeSourceContent as redactSecrets } from "../util/sanitize"
import { architectureText } from "./views"
import type { Entry, lineIndex } from "./verification-v2"

type Lines = ReturnType<typeof lineIndex>
const references = z.array(z.number().int().positive())
const edit = z.object({
  id: z.string(), issue: z.string().trim().max(300), text: z.union([z.literal(""), architectureText]),
  lines: references.min(1),
}).strict()
type Edit = z.infer<typeof edit>
const vote = z.object({ id: z.string(), pick: z.enum(["original", "edit", "pending"]), lines: references }).strict()

function order<T extends { id: string, lines: number[] }>(data: T[], batch: Entry[], lines: Lines) {
  const byId = new Map(data.map(item => [item.id, item]))
  if (data.length !== batch.length || byId.size !== batch.length) throw new Error("Return each id once")
  return batch.map(row => {
    const value = byId.get(row.id)
    if (!value || value.lines.some(n => !lines[n - 1])) throw new Error("Check id and L numbers for " + row.id)
    return value
  })
}

export function captionEdits(raw: unknown, batch: Entry[], lines: Lines) {
  // An empty issue can only mean retain. Ignore echoed or unsolicited text, never publish it.
  const parsed = z.array(edit).safeParse(raw)
  if (!parsed.success) throw new Error("Invalid caption at " + parsed.error.issues[0].path.join("."))
  return order(parsed.data, batch, lines).map(d => d.issue ? d : { ...d, text: "" })
}

export function edits(raw: unknown, batch: Entry[], lines: Lines) {
  const parsed = z.array(edit).safeParse(raw)
  if (!parsed.success) throw new Error("Invalid edit at " + parsed.error.issues[0].path.join("."))
  const result = order(parsed.data, batch, lines)
  for (const item of result) {
    if (item.text && !item.issue) throw new Error("No wording change without a specific defect for " + item.id)
  }
  return result
}

export function finish(raw: unknown, batch: Entry[], options: Edit[], lines: Lines) {
  const parsed = z.array(vote).safeParse(raw)
  if (!parsed.success) throw new Error("Invalid vote at " + parsed.error.issues[0].path.join("."))
  return order(parsed.data, batch, lines).map(({ id, pick, lines: refs }, i) => {
    const before = batch[i]
    const choice = options[i]
    if (choice.id !== id || (pick === "edit" && !choice.text)) throw new Error("No edit available for " + id)
    if (pick !== "pending" && !refs.length) throw new Error("Missing evidence for " + id)
    const selected = pick === "edit" ? choice.text : before.text
    const supporting = pick === "edit" || !choice.text ? choice.lines : []
    const anchors = [...new Set([...refs, ...supporting])].map(n => lines[n - 1])
    const sources = [...new Set([...before.sources, ...anchors.map(a => a.card)])].sort((a, b) => a - b)
    return { ...before, text: selected, pick, sources, anchors }
  })
}

export const proofread = `Check each original sentence for concrete semantic defects in neutral architecture prose.
If true, keep it VERBATIM even if terse. A missing citation only needs evidence. Do not embellish.
Correct ONLY false, misleading or unobservable wording. Preserve every supported responsibility and keep scope.
For a callback seen only on receiving side explicitly state that only the receiver is observed and actual
invocation is not shown. Distinguish an asset source from the contract calling the token. State necessary
conditions on the exact verb, including early returns. Tie units to assignments, symbols to declarations.
Return JSON array one per target {"id":"...","issue":"","text":"","lines":[1,2]}.
Keep text empty unless correcting a real wording defect. Then give short issue and entire corrected Vietnamese
sentence in text. Always give L numbers for every clause, including definitions, declarations and uses.`

export const choose = `Independently read each exact sentence against all code. Never rewrite.
Prefer original if accurate even if terse, improve its citations. Otherwise choose edit only if available,
fully supported and preserving the original scope. If neither is accurate choose pending.
Check who actually calls vs funds a transfer, conditions on actions, role vs implementation, recipient vs
unobserved caller, declared interfaces vs use, identity, units and timing. Verify every clause separately.
Return JSON array one per target {"id":"...","pick":"original","lines":[1,2]}.
pick is original, edit or pending. Give L numbers for each claim, including modifier bodies, definitions
of units, names and constants, declarations, constructors, call sites and implementations as applicable.
Never use C numbers as L numbers. No new prose.`

// Lexical reading aids only. These do not certify runtime identity or behavior.
export function glossary(anchors: { card: number, code: string }[], cards: { contract: string, declaresState: string[] }[]) {
  const names = new Set<string>()
  for (const { card, code } of anchors) {
    const owner = cards[card - 1].contract
    for (const identifier of code.match(/[A-Za-z_$][A-Za-z0-9_$]*/g) ?? []) {
      names.add(owner + "." + identifier)
    }
  }
  return cards.flatMap(({ declaresState }, i) => declaresState.some(field => names.has(field)) ? [i + 1] : [])
}

export function scopeCode(cards: { id: string, startLine: number, code: string }[], lines: Lines) {
  const ids = new Map(lines.map((l, i) => [l.card + ":" + l.line, i + 1]))
  return cards.map((card, i) => {
    const body = redactSecrets(card.code).split("\n").map((line, offset) => {
      const index = ids.get((i + 1) + ":" + (card.startLine + offset))
      if (index) return "L" + index + " " + line
      return /^[\s{}();,]+$/.test(line) ? line : ""
    })
    return ["C" + (i + 1) + " " + card.id, ...body].join("\n")
  }).join("\n")
}

export const arbitration = `Select the best exact wording for documentation, never write new prose.
Return JSON array, one per target {"id":"...","pick":"original","lines":[1,2]}.
Allowed picks original, first, second, pending. Empty candidates are unavailable. Prefer original whenever
correct for a high level overview even if brief. Do not require detailed preconditions for summaries.
Reject extra details unless essential for correctness. Check braces carefully, a branch ending before an
action does not govern that action. Do require any condition that changes whether a described action happens,
including an early return. Check actual actor, amount, identity, interface declaration vs use.
For external services when only the hook is visible avoid claiming the sender invokes it.
If original is incorrect select the shortest accurate correction preserving scope.
Only use pending if none is accurate. Give L numbers for EVERY clause even when keeping the original.
Cite the declarations and definitions, symbols in constructors, modifier bodies, intermediate calls,
both sides of an interface when describing usage. Do not cite unrelated lines. No C numbers as line IDs.`

export function arbitrate(raw: unknown, batch: Entry[], first: Edit[], second: Edit[], lines: Lines) {
  const schema = vote.extend({ pick: z.enum(["original", "first", "second", "pending"]) })
  const parsed = z.array(schema).safeParse(raw)
  if (!parsed.success) throw new Error("Invalid selection at " + parsed.error.issues[0].path.join("."))
  const votes = order(parsed.data, batch, lines)
  const options = votes.map(({ pick }, i) => pick === "first" ? first[i] : second[i])
  return finish(votes.map(v => ({ ...v, pick: ["first", "second"].includes(v.pick) ? "edit" : v.pick })),
    batch, options, lines)
}

export const originalCheck = `Read only these original short captions for high level documentation.
A caption describes a general capability. Default to none. Is the wording materially false or misleading?
Do not penalize missing details, style, language, lack of accents, or missing citations.
Only flag an actual defect: actor (wrong caller vs asset source), condition (phrasing suggests an action
at a particular event but there is an alternative outcome or early return), identity (merging separately
assigned roles), direction (misstates transfer or calls), external (claims an external system calls a hook
when we can see only its receiver), other (a concrete factual error). A role name is not a deployed address.
Generic capability summaries do not need every guard. Read branches using braces. Never rewrite.
Return exactly one {"id":"...","defect":"none"} per item in a JSON array. Allowed defect strings:
none, actor, condition, identity, direction, external, other.`

export function preserve(raw: unknown, batch: Entry[], reviewed: ReturnType<typeof finish>) {
  const parsed = z.array(z.object({
    id: z.string(), defect: z.enum(["none", "actor", "condition", "identity", "direction", "external", "other"]),
  }).strict()).safeParse(raw)
  if (!parsed.success) throw new Error("Invalid defect code")
  const status = new Map(parsed.data.map(r => [r.id, r.defect]))
  if (status.size !== batch.length || parsed.data.length !== batch.length) throw new Error("Return each id once")
  return batch.map((row, i) => {
    const candidate = reviewed[i]
    const defect = status.get(row.id)
    if (!defect || candidate.id !== row.id) throw new Error("Missing id " + row.id)
    if (defect === "none") return { ...candidate, text: row.text, pick: "original" as const, defect }
    return { ...candidate, pick: candidate.text === row.text ? "pending" as const : candidate.pick, defect }
  })
}

export function definitions(sources: number[], cards: { id: string, modifiers: string[] }[]) {
  const ids = new Set(sources.flatMap(n => cards[n - 1].modifiers))
  return cards.flatMap((card, i) => ids.has(card.id) ? [i + 1] : [])
}

export const reconcile = `Check discrepancies between multiple views of the same subject. Each target has
original, edit and related descriptions. Read actual code with braces. Related descriptions can be wrong.
For each target ask if the SAME action at the SAME event is described with a materially different
condition, caller, recipient or direction. Use edit only if it corrects that factual discrepancy and all
of its clauses are supported. If it describes a different action or there is merely stylistic variation
or extra detail keep original. An early return excluding an action on one branch must be respected.
Return only an array of {"id":"...","pick":"original","lines":[1,2]} with L evidence numbers.
Allowed picks original, edit or pending when neither is supportable. No new wording.`

export function conflicts(rows: ReturnType<typeof preserve>, alternatives: ReturnType<typeof finish>) {
  return rows.filter(r => r.pick === "original" && alternatives.some(a => a.id === r.id && a.pick === "edit")
    && rows.some(t => t.pick === "edit" && t.subject === r.subject && t.id[0] !== r.id[0]))
}


export const captionTask = `Return exactly the ids in requiredIds once each, in that order, no other items. Do not invent ids. For a correct target return its id, empty strings for issue and text, and one or more L numbers.
Review each target caption against the code and compare with related node and edge
captions, including those in the same diagram. Related captions are not evidence. Read Vietnamese including
unaccented text. Correct only material errors. Check every action tied to an event against early returns and
alternative outcomes. Check which quantity actually increases or decreases vs which quantity is accrued or
preserved in a modifier. A change in future rate does not change an already accrued amount. Distinguish
asset source from caller. Keep supported scope. Return only a JSON array, one object per target, e.g.
{"id":"...","issue":"","text":"","lines":[1,2]}. Leave text and issue empty for correct captions, otherwise
give a specific defect and a minimal replacement with Vietnamese accents. Cite exact L line numbers.`

export const captionVote = `Read both exact captions independently against code. Select edit only if it
fixes a factual error without introducing another or dropping original responsibilities. Verify event
conditions, early exits, modifiers and which quantity changes. Keep original when correct. Never reword.
Return a JSON array of {"id":"...","pick":"edit","lines":[1,2]} for every target. Pick original, edit,
or pending if neither is supported. Cite L numbers, including the conditions and every action.`
