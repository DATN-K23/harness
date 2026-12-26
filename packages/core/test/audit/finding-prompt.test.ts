import { readFileSync } from "node:fs"
import { describe, expect, test } from "bun:test"
import { BundleSchema, CardsFileSchema, GoalsFileSchema } from "@harness/protocol"
import { buildFindingPrompt } from "../../src/audit/finding-prompt"

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"))

const cards = CardsFileSchema.parse(fixture("cards"))
const goal = GoalsFileSchema.parse(fixture("goals")).goals[0]!
const withdrawId = "src/Vault.sol:Vault.withdraw(address,uint256)"
const depositId = "src/Vault.sol:Vault.deposit()"
const bundle = BundleSchema.parse({
  goalId: "G-01",
  cards: [
    { id: withdrawId, why: [{ source: "focus" }] },
    { id: "src/Vault.sol:Vault#header", why: [{ source: "header" }] },
  ],
  stateTable: [{ stateVar: "Vault.balance", writers: [withdrawId], readers: [withdrawId] }],
  tokenEstimate: 85,
  tokenBudget: 4096,
})

describe("buildFindingPrompt", () => {
  test("carries the question, the steps, the state table and only the selected code", () => {
    const prompt = buildFindingPrompt(cards, { ...goal, targetSteps: [2] }, bundle)
    expect(prompt).toContain(goal.question)
    expect(prompt).toContain("- 1. lines 21-24 [AccessControl] Check withdrawal authorization")
    expect(prompt).toContain("* 2. lines 25-29 [StateWrite]")
    expect(prompt).toContain(`### ${withdrawId}\nModifiers: onlyOwner`)
    expect(prompt).toContain("- Vault.balance; written by: Vault.withdraw; read by: Vault.withdraw")
    expect(prompt).not.toContain(depositId)
    expect(prompt).not.toContain("## Warning")
  })

  test("numbers every code line as in the source file, for LF and CRLF", () => {
    for (const newline of ["\n", "\r\n"]) {
      const file = structuredClone(cards)
      file.cards.find((card) => card.id === withdrawId)!.code = ["function withdraw() {", "  balance = 0;", "}"].join(newline)
      expect(buildFindingPrompt(file, goal, bundle)).toContain("20: function withdraw() {\n21:   balance = 0;\n22: }\n")
    }
  })

  test("warns that modifier and state data are unreliable when the cards were cut as text", () => {
    expect(buildFindingPrompt({ ...cards, method: "text" }, goal, bundle)).toContain("## Warning")
  })

  test("refuses a bundle of another goal or with an unknown card", () => {
    expect(() => buildFindingPrompt(cards, goal, { ...bundle, goalId: "G-02" })).toThrow("does not belong")
    const unknown = { ...bundle, cards: [{ id: "src/Vault.sol:Vault.gone()", why: bundle.cards[0]!.why }] }
    expect(() => buildFindingPrompt(cards, goal, unknown)).toThrow("missing from cards.json")
  })
})
