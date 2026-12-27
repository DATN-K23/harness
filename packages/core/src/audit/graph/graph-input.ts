import { CardsFileSchema, checkAuditArtifactLinks, type CardsFile } from "@harness/protocol"

export function readCards(raw: unknown): CardsFile {
  const input = CardsFileSchema.safeParse(raw)
  if (!input.success || !input.data.cards.length || checkAuditArtifactLinks({ cards: input.data }).length) {
    throw new Error("Invalid cards or references")
  }
  return input.data
}

export function graphCatalog(cards: CardsFile) {
  return cards.cards.map(({ id, kind }, index) => ({ n: index + 1, id, kind }))
}
