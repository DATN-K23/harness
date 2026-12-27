import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "bun:test"
import { freeFunctions, textCards } from "../../../src/audit/cards/text-cards"
import { blankSource } from "../../../src/audit/cards/source-text"

const load = (path: string) => {
  const raw = readFileSync(join(import.meta.dir, "fixtures", path))
  return { file: path, raw, text: raw.toString("utf8") }
}
const broken = load("broken/src/Broken.sol")

describe("textCards", () => {
  const { drafts, expected, unresolvedTypes } = textCards([broken])
  const cards = new Map(drafts.map(({ card }) => [card.id.split(":")[1], card]))

  it("cuts every member, ignoring comments, strings and function-typed variables", () => {
    expect([...cards.keys()]).toEqual([
      "Broken#header", "Broken.constructor(address)", "Broken.only",
      "Broken.fill((uint8,uint256),Missing,uint256[2])", "Broken.hook()", "Broken.fallback()",
    ])
    expect(expected).toEqual({ members: 5, interfaces: 0 })
  })

  it("reads visibility and modifiers from the signature", () => {
    expect(cards.get("Broken.fill((uint8,uint256),Missing,uint256[2])")).toMatchObject({
      visibility: "external", mutability: "payable", modifierNames: ["only", "outer"], modifiers: ["broken/src/Broken.sol:Broken.only"],
    })
    // The base constructor is not a modifier, and an abstract contract's constructor is internal.
    expect(cards.get("Broken.constructor(address)")).toMatchObject({ visibility: "internal", modifierNames: [] })
  })

  it("reports types it cannot turn into ABI form, unless another file declares them", () => {
    expect(unresolvedTypes).toEqual(["Missing"])
    const known = textCards([broken], [Buffer.from("contract Missing {}")])
    expect(known.unresolvedTypes).toEqual([])
    expect(known.drafts.map(({ card }) => card.symbol && card.id.split(".sol:")[1])).toContain("Broken.fill((uint8,uint256),address,uint256[2])")
  })

  it("reports a type name that is declared in two different ways", () => {
    const raw = Buffer.from("contract A { struct P { uint256 x; } function f(P memory p) external {} } contract B { struct P { bool y; } }")
    expect(textCards([{ file: "A.sol", raw, text: raw.toString() }]).unresolvedTypes).toEqual(["P"])
  })

  it("keeps an interface in one card", () => {
    const source = load("main/src/IVault.sol")
    const result = textCards([source])
    expect(result.expected).toEqual({ members: 0, interfaces: 1 })
    expect(result.drafts).toHaveLength(1)
    expect(result.drafts[0].card).toMatchObject({ startLine: 4, endLine: 9 })
  })

  const cutText = (text: string) => textCards([{ file: "A.sol", raw: Buffer.from(text), text }])

  it("does not count Yul functions or function-typed parameters as members", () => {
    const { drafts, expected } = cutText(`contract A {
  function f() external { assembly ("memory-safe") { function g(a) -> b { b := a } let x := g(1) } }
  function h(function(uint) external returns (uint) c, function() internal d) internal { function() internal z = d; z(); }
  function () external payable only(1) { }
}
function free() { assembly { function inner() {} } }`)
    expect(drafts.map(({ card }) => card.symbol)).toEqual([undefined, "A.f", "A.h", "A.fallback"])
    expect(expected.members).toBe(3)
    expect(freeFunctions("function free() { assembly { function inner() {} } }")).toEqual(["free"])
  })

  it("names the file when brackets do not match", () => {
    expect(() => cutText("contract A { function f() external {")).toThrow("A.sol cannot be cut by text: Unbalanced")
  })

  it("lists functions outside contracts", () => {
    expect(freeFunctions(blankSource(broken.raw))).toEqual(["freeHelper"])
  })
})
