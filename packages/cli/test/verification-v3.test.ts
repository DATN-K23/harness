import { expect, test } from "bun:test"
import * as review from "../src/architecture/verification-v3"

const inputs = [{ id: "1N1", subject: "Contract", text: "Nhận tài sản", sources: [2, 3] }]
const lines = [{ card: 1, line: 12, code: "receive()" }, { card: 2, line: 13, code: "send()" }]
const edit = { id: "1N1", issue: "Sai bên nhận", text: "Gửi tài sản", lines: [2] }
const pick = { id: "1N1", pick: "original", lines: [1] }
test("original stays byte identical and keeps all sources plus new evidence", () => {
  expect(review.finish([pick], inputs, [edit], lines)[0]).toMatchObject({ text: "Nhận tài sản", sources: [1, 2, 3] })
})
test("only approved wording is published, and the judge cannot introduce prose", () => {
  const select = { ...pick, pick: "edit" }
  expect(review.finish([select], inputs, [edit], lines)[0]).toMatchObject({ text: "Gửi tài sản", sources: [1, 2, 3] })
  expect(() => review.finish([{ ...select, text: "Khác" }], inputs, [edit], lines)).toThrow()
})
test("no defect means no rewording, and references must exist", () => {
  expect(() => review.edits([{ ...edit, issue: "" }], inputs, lines)).toThrow()
  expect(() => review.edits([{ ...edit, lines: [3] }], inputs, lines)).toThrow()
  expect(review.edits([{ ...edit, text: "", issue: "" }], inputs, lines)[0].text).toBe("")
})
test("missing, repeated or ungrounded votes fail and pending retains its place", () => {
  for (const votes of [[], [pick, pick], [{ ...pick, id: "1N2" }], [{ ...pick, lines: [] }], [{ ...pick, lines: [0] }]]) {
    expect(() => review.finish(votes, inputs, [edit], lines)).toThrow()
  }
  expect(review.finish([{ ...pick, pick: "pending", lines: [] }], inputs, [edit], lines)[0].pick).toBe("pending")
})

test("a rejected proposal cannot introduce unsupported sources", () => {
  const row = { ...inputs[0], sources: [3] }
  expect(review.finish([pick], [row], [edit], lines)[0].sources).toEqual([1, 3])
  const keep = { ...edit, text: "", issue: "" }
  expect(() => review.finish([{ ...pick, pick: "edit" }], [row], [keep], lines)).toThrow()
})

test("document glossary only links declared fields present on a cited line of the matching contract", () => {
  const cards = [
    { contract: "A", declaresState: ["A.token"] },
    { contract: "B", declaresState: ["B.token"] },
    { contract: "A", declaresState: [] },
  ]
  expect(review.glossary([{ card: 3, code: "token = value" }], cards)).toEqual([1])
  expect(review.glossary([{ card: 3, code: "newtoken = value" }], cards)).toEqual([])
})

test("arbitration can recover the first editor's wording without inheriting the rejected draft", () => {
  const second = { ...edit, text: "Khác", lines: [1] }
  const result = review.arbitrate([{ ...pick, pick: "first", lines: [2] }], inputs, [edit], [second], lines)
  expect(result[0].text).toBe("Gửi tài sản")
  expect(result[0].sources).toEqual([2, 3])
  expect(() => review.arbitrate([{ ...pick, pick: "first" }], inputs, [{ ...edit, text: "" }], [second], lines)).toThrow()
})

test("scope rendering retains closing braces without renumbering evidence", () => {
  const code = review.scopeCode([{ id: "A", startLine: 12, code: "receive()\n}\n" }], lines.slice(0, 1))
  expect(code).toContain("L1 receive()\n}")
})

test("an independent original-only check must identify a material defect before changing wording", () => {
  const approved = review.finish([{ ...pick, pick: "edit" }], inputs, [edit], lines)
  expect(review.preserve([{ id: "1N1", defect: "none" }], inputs, approved)[0].text).toBe(inputs[0].text)
  expect(review.preserve([{ id: "1N1", defect: "actor" }], inputs, approved)[0].text).toBe(edit.text)
  expect(() => review.preserve([], inputs, approved)).toThrow()
})


test("modifier definitions resolve only via explicit declarations", () => {
  const cards = [{ id: "method", modifiers: ["declared", "unknown"] }, { id: "declared", modifiers: [] }]
  expect(review.definitions([1], cards)).toEqual([2])
})

test("cross-view review considers disputed edits only when another view changed the same subject", () => {
  const approved = review.finish([{ ...pick, pick: "edit" }], inputs, [edit], lines)
  const kept = review.preserve([{ id: "1N1", defect: "none" }], inputs, approved)[0]
  const other = { ...kept, defect: "actor" as const, id: "2N1", pick: "edit" as const }
  expect(review.conflicts([kept, other], approved).map(r => r.id)).toEqual(["1N1"])
  expect(review.conflicts([kept, { ...other, subject: "Other" }], approved)).toEqual([])
  expect(review.conflicts([kept, { ...other, id: "1N2" }], approved)).toEqual([])
})






test("published Fjord review keeps all original subjects and references and uses real source locations", async () => {
  const { inventory, lineIndex } = await import("../src/architecture/verification-v2")
  const root = new URL("../../../docs/", import.meta.url)
  const document = await Bun.file(new URL("architecture/fjord-v3/architecture.md", root)).text()
  const before = await Bun.file(new URL("architecture/fjord-verified/architecture.json", root)).json()
  const cards = await Bun.file(new URL("audit/samples/2024-08-fjord.cards.json", root)).json()
  const locations = new Set(lineIndex(cards).map(l => l.card + "@" + l.line))
  const rows = document.split("\n").filter(l => /^\| \d[NE]\d+ /.test(l))
  const original = inventory(before.views)
  expect(rows.length).toBe(original.length)
  for (const [i, line] of rows.entries()) {
    const [, id, subject, text, pick, refs, anchors, extra] = line.split("|").map(v => v.trim())
    expect([id, subject]).toEqual([original[i].id, original[i].subject])
    if (pick !== "edit") expect(text).toBe(original[i].text)
    const sources = refs.split(", ").map(Number)
    for (const n of original[i].sources) expect(sources).toContain(n)
    for (const loc of anchors.split(", ")) {
      expect(locations.has(loc)).toBe(true)
      expect(sources).toContain(Number(loc.split("@")[0]))
    }
    for (const n of [...sources, ...(extra ? extra.split(", ").map(Number) : [])]) expect(cards.cards[n - 1]).toBeDefined()
  }
})
