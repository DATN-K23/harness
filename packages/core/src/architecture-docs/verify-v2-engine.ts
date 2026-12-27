import type { CardsFile } from "@harness/protocol"
import type { View } from "./views"
import { certify, decisions, declarationRefs, inventory, proposals, validate, type lineIndex } from "./verification-v2"
import type { VerificationAsk } from "./verify-v3-engine"

export async function verifyViewsV2(views: View[], cards: CardsFile, lines: ReturnType<typeof lineIndex>,
  settings: { batchSize: number, concurrency: number }, ask: VerificationAsk) {
  const rows = inventory(views)
  // Keep related statements from separate views together, while retaining their source IDs.
  const sorted = [...rows].sort((a,b) => a.subject.localeCompare(b.subject, "en"))
  const batches = Array.from({length: Math.ceil(rows.length / settings.batchSize)}, (_, i) =>
    sorted.slice(i * settings.batchSize, (i+1) * settings.batchSize))
  const catalog = rows.map(({id,subject,text}) => ({id,subject,text}))
  async function runBatch(i: number) {
    const batch = batches[i]
    const edits = await ask("edit", 2*i, { targets: batch, crossViewContext: catalog },
      raw => proposals(raw, batch, cards.cards.length))
    const targets = batch.map(({id,subject,text,sources}, j) => ({id,subject,original: {text,sources}, edit: edits[j]}))
    const checked = await ask("judge", 2*i+1, { targets, crossViewContext: catalog },
      raw => decisions(raw, batch, lines))
    return checked.map((choice,j) => ({ ...choice, proposal: edits[j] }))
  }
  const completed: Awaited<ReturnType<typeof runBatch>> = []
  for (let i = 0; i < batches.length; i += settings.concurrency) {
    const group = await Promise.allSettled(batches.slice(i, i+settings.concurrency).map((_,j) => runBatch(i+j)))
    for (const result of group) {
      if (result.status === "rejected") throw result.reason
      completed.push(...result.value)
    }
  }
  const revised = structuredClone(views)
  const items = revised.flatMap(v => [...v.components, ...v.links])
  const audit = rows.map((row, i) => {
    const decision = completed.find(x => x.id === row.id)!
    const item = items[i]
    const parts = decision.parts.map(p => ({ fact: p.fact, anchors: p.lines.map(n => {
      const { card, line } = lines[n-1]
      return { card, line }
    }) }))
    if (decision.pick !== "unresolved") {
      const text = decision.pick === "edit" ? decision.proposal.text : row.text
      if ("title" in item) item.title = text
      else item.relation = text
      item.sources = [...new Set(parts.flatMap(p => p.anchors.map(a => a.card)))].sort((a,b) => a-b)
    }
    return { id: row.id, before: row, proposal: decision.proposal, pick: decision.pick, parts }
  })
  validate(revised, cards.cards.length)
  const drafts = inventory(revised)
  const publication: ReturnType<typeof certify> = []
  async function publish(batch: typeof rows, step: number): Promise<ReturnType<typeof certify>> {
      const targets = batch.map(row => ({ ...row, draft: drafts.find(x => x.id === row.id) }))
      const crossViewContext = drafts.map(({id,subject,text}) => ({id,subject,text}))
      try {
        return await ask("publish", step, { targets, crossViewContext }, raw => certify(raw, batch, lines))
      } catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith("Verification failed at") || batch.length === 1) throw error
        const mid = Math.ceil(batch.length / 2)
        const left = await publish(batch.slice(0, mid), step * 2)
        return [...left, ...await publish(batch.slice(mid), step * 2 + 1)]
      }
  }
  for (let i = 0; i < batches.length; i += settings.concurrency) {
    const group = await Promise.allSettled(batches.slice(i, i+settings.concurrency).map((batch, j) =>
      publish(batch, batches.length * 2 + i+j)))
    for (const response of group) {
      if (response.status === "rejected") throw response.reason
      publication.push(...response.value)
    }
  }
  const pending: string[] = []
  const supplemental = []
  for (const [i, item] of items.entries()) {
    const checked = publication.find(p => p.id === rows[i].id)!
    if (!checked.text) {
      pending.push(checked.id)
      continue
    }
    if ("title" in item) item.title = checked.text
    else item.relation = checked.text
    item.sources = [...new Set(checked.parts.flatMap(p => p.refs.map(a => a.card)))].sort((a,b) => a-b)
    const refs = declarationRefs(checked.text, item.sources, cards)
    if (refs.length) {
      supplemental.push({ id: checked.id, refs })
      item.sources = [...new Set([...item.sources, ...refs.map(ref => ref.card)])].sort((a,b) => a-b)
    }
  }
  validate(revised, cards.cards.length)
  return { revised, audit, publication, supplemental, pending }
}
