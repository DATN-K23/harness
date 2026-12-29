import { readFileSync } from "node:fs"
import { describe, expect, test } from "bun:test"
import { BundleSchema, CardsFileSchema, GoalsFileSchema } from "@harness/protocol"
import { checkFindings } from "../../src/audit/finding-check"
import { refuteFindings } from "../../src/audit/finding-refute"
import { ProductionContextEngine, createO200kTokenizer } from "../../src/context"
import { MultiTurnRunner } from "../../src/runner/multi-turn-runner"
import {
  FakeClock, InMemoryRunStore, InMemorySnapshot, ScriptedModelGateway, errorResponse, textResponse, toolCallResponse,
  type ScriptedModelEntry,
} from "../../src/testing"
import { ToolRegistry } from "../../src/tool/registry"

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"))

const cards = CardsFileSchema.parse(fixture("cards"))
const goal = GoalsFileSchema.parse(fixture("goals")).goals[0]!
const bundle = BundleSchema.parse({
  goalId: "G-01", cards: [{ id: "src/Vault.sol:Vault.withdraw(address,uint256)", why: [{ source: "focus" }] }], tokenEstimate: 45, tokenBudget: 4096,
})
const claim = {
  title: "Withdraw breaks accounting", severity: "HIGH", confidence: "HIGH", targetSymbols: ["Vault.withdraw"],
  rootCause: "The balance is reduced twice.", attack: "Alice calls withdraw.", impact: "Funds stay locked.",
  citesEvidence: [
    { filePath: "src/Vault.sol", startLine: 25, endLine: 26, explanation: "first reduction" },
    { filePath: "src/Vault.sol", startLine: 32, endLine: 33, explanation: "outside the bundle" },
  ],
}
const { accepted } = checkFindings({ cards, goal, bundle }, [claim])
const guard = { filePath: "src/Vault.sol", startLine: 14, endLine: 16 }
const reply = (value: unknown) => textResponse(JSON.stringify(value))

const refute = async (script: ScriptedModelEntry[], findings = accepted) => {
  const clock = new FakeClock()
  const gateway = new ScriptedModelGateway(script)
  const snapshot = new InMemorySnapshot({ snapshotId: cards.snapshotId, files: { "src/Vault.sol": "contract Vault {}" } })
  const runner = new MultiTurnRunner({
    store: new InMemoryRunStore({ clock }), gateway, snapshot, clock,
    registry: new ToolRegistry({ snapshot, snapshotId: cards.snapshotId }),
    contextEngine: new ProductionContextEngine(createO200kTokenizer()),
  })
  const results = await refuteFindings({ cards, bundle }, findings, runner, {
    providerProfile: { outputTokensField: "max_tokens", maxContextTokens: 128_000, maxOutputTokens: 8_192 },
  })
  return { results, gateway }
}

describe("refuteFindings", () => {
  test("sends the claim, the bundle and the cited card B2 missed, but no severity or confidence", async () => {
    const { gateway } = await refute([reply({ result: "holds", reason: "", guard: null })])
    const prompt = gateway.calls[0]!.items.find((item) => item.type === "candidate_finding")!.content
    expect(prompt).toContain("prove the report WRONG")
    expect(prompt).toContain("Root cause: The balance is reduced twice.")
    expect(prompt).toContain("### src/Vault.sol:Vault.withdraw(address,uint256)")
    expect(prompt).toContain("### src/Vault.sol:Vault.deposit()")
    expect(prompt).not.toContain("### src/Vault.sol:Vault.setFee(uint256)")
    expect(prompt).not.toContain(goal.question)
    expect(prompt).not.toMatch(/HIGH|MEDIUM/)
    expect(gateway.calls[0]!.tools?.length).toBeGreaterThan(0)
  })

  test("starts every claim from an empty history", async () => {
    const { results, gateway } = await refute([
      toolCallResponse([{ id: "c1", name: "read_file", arguments: { path: "src/Vault.sol" } }]),
      reply({ result: "holds", reason: "nothing stops it", guard: null }),
      reply({ result: "refuted", reason: "only the owner", guard }),
    ], [accepted[0]!, { ...accepted[0]!, findingId: "F-02" }])
    expect(gateway.calls.map((call) => call.items.filter((item) => item.type === "tool_result").length)).toEqual([0, 1, 0])
    expect(results.map(({ finding, result }) => [finding.findingId, result])).toEqual([["F-01", "holds"], ["F-02", "refuted"]])
  })

  test("keeps the confidence of a claim that holds and cites the lines that refute one", async () => {
    expect((await refute([reply({ result: "holds", reason: "ok", guard: null })])).results[0]!.finding.confidence).toBe("HIGH")
    expect((await refute([reply({ result: "refuted", reason: "only the owner", guard })])).results[0])
      .toMatchObject({ result: "refuted", reason: "src/Vault.sol:14-16 only the owner" })
  })

  test.each([
    ["the model is unsure", reply({ result: "unsure", reason: "cannot tell", guard: null })],
    ["it is refuted without a line", reply({ result: "refuted", reason: "seems fine", guard: null })],
    ["it is refuted by an invented line", reply({ result: "refuted", reason: "x", guard: { ...guard, startLine: 900, endLine: 901 } })],
    ["the reply is not usable", textResponse("I think it is fine.")],
    ["the run fails", errorResponse({ isRetryable: false, category: "authentication", message: "bad key" })],
  ])("keeps the claim at LOW confidence when %s", async (_name, entry) => {
    expect((await refute([entry])).results[0]).toMatchObject({ result: "unsure", finding: { findingId: "F-01", confidence: "LOW" } })
  })
})
