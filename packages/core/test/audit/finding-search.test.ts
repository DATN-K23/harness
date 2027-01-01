import { readFileSync } from "node:fs"
import { describe, expect, test } from "bun:test"
import { BundleSchema, CardsFileSchema, GoalsFileSchema } from "@harness/protocol"
import { searchFindings } from "../../src/audit/finding-search"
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
const claim = { title: "Reentrancy in withdraw", severity: "HIGH", targetSymbols: ["Vault.withdraw"] }
const reply = JSON.stringify({ findings: [claim] })
const providerProfile = { outputTokensField: "max_tokens" as const, maxContextTokens: 128_000, maxOutputTokens: 8_192 }

const setup = (script: ScriptedModelEntry[], hookSource = "contract Hook { uint256 x; }") => {
  const clock = new FakeClock()
  const store = new InMemoryRunStore({ clock })
  const gateway = new ScriptedModelGateway(script)
  const snapshot = new InMemorySnapshot({ snapshotId: cards.snapshotId, files: { "src/Hook.sol": hookSource } })
  const runner = new MultiTurnRunner({
    store, gateway, snapshot, clock,
    registry: new ToolRegistry({ snapshot, snapshotId: cards.snapshotId }),
    contextEngine: new ProductionContextEngine(createO200kTokenizer()),
  })
  return { store, gateway, runner }
}
const readHook = (id: string) => toolCallResponse([{ id, name: "read_file", arguments: { path: "src/Hook.sol" } }])

describe("searchFindings", () => {
  test("lets the model read a missing file, then returns the vulnerabilities it claims", async () => {
    const { gateway, runner } = setup([readHook("c1"), textResponse(reply)])
    const result = await searchFindings({ cards, goal, bundle }, runner, { providerProfile })
    expect(result).toMatchObject({ status: "ok", findings: [claim], run: { stepsExecuted: 2, toolCallsExecuted: 1 } })
    expect(gateway.calls[1]!.items.find((item) => item.type === "tool_result")?.content).toContain("contract Hook")
  })

  test("still redacts secrets from the prompt", async () => {
    const { gateway, runner } = setup([textResponse(reply)])
    await searchFindings({ cards, goal: { ...goal, question: "Is TOPSECRET123 safe?" }, bundle }, runner, { providerProfile, secrets: ["TOPSECRET123"] })
    expect(JSON.stringify(gateway.calls)).not.toContain("TOPSECRET123")
  })

  test("has room for several file reads, unlike the runner's default window, and records the window used", async () => {
    const source = Array.from({ length: 90 }, (_, i) => `uint256 v${i} = ${i * 7919}; // ${"padding ".repeat(30)}`).join("\n")
    const read = (startLine: number) => toolCallResponse([{ id: `c${startLine}`, name: "read_file", arguments: { path: "src/Hook.sol", startLine } }])
    const script = () => [read(1), read(2), read(3), textResponse(reply)]
    const wide = setup(script(), source)
    const result = await searchFindings({ cards, goal, bundle }, wide.runner, { providerProfile })
    expect(result.status).toBe("ok")
    const started = (await wide.store.loadEvents({ runId: result.run.runId })).find((event) => event.type === "run.started")
    expect(started?.payload).toMatchObject({ snapshot: { contextPolicy: { windowLimitTokens: 131_072 } } })
    const narrow = setup(script(), source)
    expect(await searchFindings({ cards, goal, bundle }, narrow.runner, { providerProfile, windowLimitTokens: 16_384 }))
      .toMatchObject({ status: "run_failed", run: { terminalReason: "context_budget" } })
  })

  test("accepts an empty list as an answer", async () => {
    const { runner } = setup([textResponse('```json\n{"findings":[]}\n```')])
    expect(await searchFindings({ cards, goal, bundle }, runner, { providerProfile })).toMatchObject({ status: "ok", findings: [] })
  })

  test.each(["No bugs here.", '{"answer":[]}', '{"findings":["a string"]}'])("reports an unusable reply instead of no findings: %s", async (text) => {
    const { runner } = setup([textResponse(text)])
    expect((await searchFindings({ cards, goal, bundle }, runner, { providerProfile })).status).toBe("invalid_reply")
  })

  test("reports a failed run instead of no findings", async () => {
    const { runner } = setup([errorResponse({ isRetryable: false, category: "authentication", message: "bad key" })])
    expect((await searchFindings({ cards, goal, bundle }, runner, { providerProfile })).status).toBe("run_failed")
  })
})
