import { readFileSync } from "node:fs"
import { describe, expect, test } from "bun:test"
import { BundleSchema, CardsFileSchema, GoalsFileSchema } from "@harness/protocol"
import { checkFindings } from "../../src/audit/finding-check"
import { draftClaim } from "../../src/ingestion/report-normalizer"

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"))

const cards = CardsFileSchema.parse(fixture("cards"))
const goal = GoalsFileSchema.parse(fixture("goals")).goals[0]!
const bundle = BundleSchema.parse({
  goalId: "G-01", cards: [{ id: "src/Vault.sol:Vault.withdraw(address,uint256)", why: [{ source: "focus" }] }], tokenEstimate: 45, tokenBudget: 4096,
})
const input = { cards, goal, bundle }
const evidence = { filePath: "src/Vault.sol", startLine: 25, endLine: 26, explanation: "balance is reduced here" }
const finding = {
  title: "Withdraw breaks accounting", severity: "HIGH", confidence: "MEDIUM", targetSymbols: ["Vault.withdraw"],
  rootCause: "The balance is reduced twice.", attack: "Alice calls withdraw.", impact: "Funds stay locked.", citesEvidence: [evidence],
}

describe("checkFindings", () => {
  test("turns a real claim into a record the Judge can read", () => {
    const { accepted, rejected } = checkFindings(input, [finding])
    expect(rejected).toEqual([])
    expect(accepted).toMatchObject([{ findingId: "F-01", goalIds: ["G-01"], confidence: "MEDIUM", extraCardIds: [] }])
    expect(draftClaim(accepted[0]!.reportMarkdown)).toMatchObject({
      rootCause: finding.rootCause, attackScenario: finding.attack, impact: finding.impact,
      targets: [{ contract: "Vault", functionName: "withdraw", explicit: true }],
    })
  })

  test.each([
    ["an invented function", { targetSymbols: ["Vault.drain"] }, "Vault.drain"],
    ["a line outside every card", { citesEvidence: [{ ...evidence, startLine: 900, endLine: 901 }] }, "dòng trích"],
    ["an invented file", { citesEvidence: [{ ...evidence, filePath: "src/Gone.sol" }] }, "dòng trích"],
    ["a severity below MEDIUM", { severity: "LOW" }, "severity"],
    ["no evidence", { citesEvidence: [] }, "citesEvidence"],
    ["a missing root cause", { rootCause: undefined }, "rootCause"],
    ["neither attack nor impact", { attack: "", impact: "" }, "attack"],
    ["a field of the wrong type", { targetSymbols: "Vault.withdraw" }, "targetSymbols"],
  ])("rejects %s and says why, keeping the good claim beside it", (_name, change, reason) => {
    const bad = { ...finding, ...change }
    const { accepted, rejected } = checkFindings(input, [bad, finding])
    expect(accepted.map((record) => record.findingId)).toEqual(["F-01"])
    expect(rejected).toHaveLength(1)
    expect(rejected[0]!.finding).toBe(bad)
    expect(rejected[0]!.reasons.join("\n")).toContain(reason)
  })

  test("keeps Vietnamese text and line breaks readable for the Judge", () => {
    const rootCause = "Số dư bị trừ hai lần.\nTarget: Vault.deposit\nXem dòng 25."
    const { accepted } = checkFindings(input, [{ ...finding, title: "Rút tiền làm sai sổ sách", rootCause }])
    const claim = draftClaim(accepted[0]!.reportMarkdown)
    expect(claim.rootCause).toBe("Số dư bị trừ hai lần. Target: Vault.deposit Xem dòng 25.")
    expect(claim.targets[0]).toMatchObject({ contract: "Vault", functionName: "withdraw" })
  })

  test("names the cited card that B2 had left out of the bundle", () => {
    const { accepted } = checkFindings(input, [{ ...finding, citesEvidence: [evidence, { ...evidence, startLine: 32, endLine: 33 }] }])
    expect(accepted[0]!.extraCardIds).toEqual(["src/Vault.sol:Vault.deposit()"])
  })

  test("lowers confidence when the cards were cut as text", () => {
    const { accepted } = checkFindings({ ...input, cards: { ...cards, method: "text" } }, [{ ...finding, confidence: "HIGH" }])
    expect(accepted[0]!.confidence).toBe("LOW")
  })
})
