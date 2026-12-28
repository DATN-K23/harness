import { expect, test } from "bun:test"
import { readCards } from "../src/architecture/views"
import { certify, declarationRefs, inventory, lineIndex, proposals, decisions } from "../src/architecture/verification-v2"

const cards = readCards(await Bun.file(new URL("../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url)).json())
const input = await Bun.file(new URL("../../../docs/architecture/fjord-verified/architecture.json", import.meta.url)).json()
const rows = inventory(input.views)
const lines = lineIndex(cards)
const item = { id: rows[0].id, text: "Tạo phiên", sources: [11] }
const proof = { id: item.id, pick: "edit", parts: [{ fact: "Tạo phiên", lines: [1] }] }

test("preserve all 96 stable IDs and original order", () => {
  expect(new Set(rows.map(r => r.id)).size).toBe(96)
  expect(rows[0].id).toBe("1N1")
  expect(rows.at(-1)?.id).toBe("4E13")
})

test("require one response per claim and existing sources", () => {
  expect(() => proposals([item, item], rows.slice(0,1), 57)).toThrow()
  expect(() => proposals([{ ...item, sources: [58] }], rows.slice(0,1), 57)).toThrow()
  expect(() => decisions([], rows.slice(0,1), lines)).toThrow()
})

test("require real lines even for retained claims", () => {
  expect(() => decisions([{ ...proof, pick: "original", parts: [] }], rows.slice(0,1), lines)).toThrow()
  expect(() => decisions([{ ...proof, parts: [{ fact: "test", lines: [99999] }] }], rows.slice(0,1), lines)).toThrow()
  expect(decisions([proof], rows.slice(0,1), lines)[0].parts[0].lines).toEqual([1])
})


test("publication needs a literal match inside the specified card and preserves the file line", () => {
  const item = { id: "1N1", text: "Tạo phiên", parts: [{ fact: "Tạo phiên", refs: [[11,"new FjordAuction"]] }] }
  const [verified] = certify([item], rows.slice(0,1), lines)
  const anchor = verified.parts[0].refs[0]
  expect(anchor.card).toBe(11)
  expect(cards.cards[10].code.split("\n")[anchor.line - cards.cards[10].startLine]).toContain("new FjordAuction")
  item.parts[0].refs[0][0] = 10
  expect(() => certify([item], rows.slice(0,1), lines)).toThrow("quote")
})


test("recover specifically named declarations, never match substrings or ambiguous symbols", () => {
  expect(declarationRefs("unstakeVested hoàn tất", [44], cards).map(a => a.card)).toEqual([43])
  expect(declarationRefs("stake và bid", [1], cards)).toEqual([])
  expect(declarationRefs("_unstakeVested", [44], cards)).toEqual([])
  expect(declarationRefs("onlyOwner", [11], cards)).toEqual([])
  expect(declarationRefs("FJO", [26,40], cards).map(a => a.card)).toEqual([56])
})

test("Fjord V2 preserves nodes and endpoints and anchors every published clause in source", async () => {
  const result = await Bun.file(new URL("../../../docs/architecture/fjord-v2/architecture.json", import.meta.url)).json()
  const after = inventory(result.views)
  expect(after.map(({ id, subject }) => [id, subject])).toEqual(rows.map(({ id, subject }) => [id, subject]))
  expect(result.pending).toEqual([])
  expect(result.publication.length).toBe(rows.length)
  for (const row of after) {
    const claim = result.publication.find((item: { id: string }) => item.id === row.id)
    expect(claim.text).toBe(row.text)
    expect(claim.parts.length).toBeGreaterThan(0)
    for (const part of claim.parts) {
      expect(part.refs.length).toBeGreaterThan(0)
      for (const { card, line, quote } of part.refs) {
        const source = cards.cards[card - 1]
        expect(row.sources).toContain(card)
        expect(source.code.split("\n")[line - source.startLine]).toContain(quote)
      }
    }
  }
})
