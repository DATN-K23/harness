import type { Entry } from "./verification-v2"
import { captionEdits, edits, finish, arbitrate, preserve, conflicts } from "./verification-v3"

export type VerificationAsk = <T>(phase: string, step: number, data: unknown, parse: (raw: unknown) => T) => Promise<T>

export async function verifyViewsV3(rows: Entry[], lines: Parameters<typeof finish>[3],
  settings: { batchSize: number, concurrency: number }, ask: VerificationAsk) {
  const context = rows.map(({ id, subject, text }) => ({ id, subject, text }))
  const alternativesById = new Map<string, ReturnType<typeof finish>[number]>()
  async function check(batch: Entry[], index: number) {
    const suggestions = await ask("edit", index * 3, { targets: batch, context }, raw => edits(raw, batch, lines))
    // A second editor may correct omissions, but the final vote has no free text.
    const targets = batch.map((row, i) => ({ ...row, suggestion: suggestions[i].text }))
    const candidates = await ask("review", index * 3 + 1, { targets, context }, raw => edits(raw, batch, lines))
    const choices = batch.map(({ id, subject, text, sources }, i) => ({
      id, subject, original: text, sources, edit: candidates[i].text,
    }))
    const preliminary = await ask("choose", index * 3 + 2, { targets: choices }, raw => finish(raw, batch, candidates, lines))
    const alternatives = batch.map(({ id, subject, text }, i) => ({
      id, subject, original: text, first: suggestions[i].text, second: candidates[i].text,
    }))
    const final = await ask("arbitrate", batches.length * 3 + index, { targets: alternatives },
      raw => arbitrate(raw, batch, suggestions, candidates, lines))
    const reviewed = final.map((row, i) => {
      const prior = preliminary[i]
      if (row.text !== prior.text || prior.pick === "pending") return row
      const anchors = [...new Set([...row.anchors, ...prior.anchors])]
      const sources = [...new Set([...row.sources, ...prior.sources])].sort((a, b) => a - b)
      return { ...row, anchors, sources }
    })
    for (const option of reviewed) alternativesById.set(option.id, option)
    const captions = batch.map(({ id, subject, text }) => ({ id, subject, text }))
    return ask("original", batches.length * 4 + index, { targets: captions }, raw => preserve(raw, batch, reviewed))
  }
  const checked: ReturnType<typeof preserve> = []
  const batches = Array.from({ length: Math.ceil(rows.length / settings.batchSize) }, (_, i) =>
    rows.slice(i * settings.batchSize, (i + 1) * settings.batchSize))
  for (let i = 0; i < batches.length; i += settings.concurrency) {
    const group = await Promise.allSettled(batches.slice(i, i + settings.concurrency).map((b, j) => check(b, i + j)))
    for (const item of group) {
      if (item.status === "rejected") throw item.reason
      checked.push(...item.value)
    }
  }
  const disputed = conflicts(checked, [...alternativesById.values()])
  const peers = checked.filter(r => r.pick === "edit")
  for (let i = 0; i < disputed.length; i += settings.batchSize) {
    const batch = disputed.slice(i, i + settings.batchSize)
    const options = batch.map(row => alternativesById.get(row.id)!)
    const targets = batch.map(({ id, subject, text }, j) => ({
      id, subject, original: text, edit: options[j].text,
      related: peers.filter(t => t.subject === subject && t.id[0] !== id[0]).map(t => t.text),
    }))
    const editsForVote = options.map(o => ({ id: o.id, issue: "cross-view", text: o.text, lines: [] }))
    const resolved = await ask("conflict", batches.length * 5 + i, { targets },
      raw => finish(raw, batch, editsForVote, lines))
    for (const row of resolved) {
      const index = checked.findIndex(t => t.id === row.id)
      const anchors = [...new Set([...checked[index].anchors, ...row.anchors])]
      checked[index] = row.pick === "original"
        ? { ...row, anchors, pick: "original", defect: "none" }
        : { ...row, anchors, defect: "other" }
    }
  }
  return checked
}

// All comparisons use the same immutable set of captions, independent of batch order.
export async function crossCheckCaptions(rows: ReturnType<typeof preserve>, lines: Parameters<typeof finish>[3],
  batchSize: number, ask: VerificationAsk, startStep = 0, baseline: Entry[] = rows) {
  const validated = [...rows]
  const context = rows.map(({ id, subject, text }) => ({ id, subject, text }))
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize)
    const targets = batch.map(({ id, subject, text, sources }) => {
      const names = subject.split(" → ")
      const peers = context.filter(t => t.id !== id && (t.subject === subject ||
        (t.id[1] !== id[1] && t.subject.split(" → ").some(name => names.includes(name)))))
      const related = peers.map(({ subject, text }) => ({ subject, text }))
      return { id, subject, text, sources, related }
    })
    const step = startStep + 2 * (i / batchSize)
    const drafts = await ask("captions", step, { targets, requiredIds: batch.map(t => t.id) }, raw => captionEdits(raw, batch, lines))
    const proposals = drafts.filter((d, j) => d.text && d.text !== batch[j].text && batch[j].pick !== "pending")
    if (!proposals.length) continue
    const originals = proposals.map(p => batch.find(r => r.id === p.id)!)
    const choices = originals.map(({ id, subject, text }, j) => ({ id, subject, original: text, edit: proposals[j].text }))
    const decisions = await ask("caption-vote", step + 1, { targets: choices },
      raw => finish(raw, originals, proposals, lines))
    for (const decision of decisions) {
      if (decision.pick === "original") continue
      const index = rows.findIndex(r => r.id === decision.id)
      const prior = rows[index]
      if (decision.pick === "pending") decision.text = baseline[index].text
      validated[index] = { ...decision, defect: "other",
        anchors: [...new Set([...prior.anchors, ...decision.anchors])] }
    }
  }
  return validated
}
