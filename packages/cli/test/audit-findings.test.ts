import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SnapshotManager } from "@harness/core"
import { modelFrom, runAuditFindings } from "../src/audit-findings"

const source = "contract Wallet {\n  function withdraw(uint256 x) external {\n    payable(msg.sender).transfer(x);\n  }\n}\n"
const card = "src/Wallet.sol:Wallet.withdraw(uint256)"
const claim = {
  title: "Balance is never reduced", severity: "HIGH", confidence: "HIGH", targetSymbols: ["Wallet.withdraw"],
  rootCause: "withdraw sends money without reducing a balance", attack: "Call it again.", impact: "Drained.",
  citesEvidence: [{ filePath: "src/Wallet.sol", startLine: 3, endLine: 3, explanation: "sends" }],
}
const key = "test-key-0123456789"

let dir: string
let store: string
let server: ReturnType<typeof Bun.serve> | undefined
const requests: { body: Record<string, unknown> }[] = []

const serve = (messages: Record<string, unknown>[]) => {
  server = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    async fetch(request) {
      requests.push({ body: (await request.json()) as Record<string, unknown> })
      const message = messages[requests.length - 1]
      if (message === undefined) return Response.json({ error: { message: `bad key ${key}` } }, { status: 401 })
      return Response.json({
        id: "1", object: "chat.completion", created: 0, model: "fake", usage: { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10 },
        choices: [{ index: 0, finish_reason: message.tool_calls ? "tool_calls" : "stop", message: { role: "assistant", content: null, ...message } }],
      })
    },
  })
  return { MODEL_BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL_NAME: "fake", MODEL_API_KEY: key, MODEL_REASONING_EFFORT: "medium" }
}

beforeEach(async () => {
  requests.length = 0
  dir = await fs.mkdtemp(join(tmpdir(), "audit-findings-"))
  store = join(dir, "snapshots")
  await fs.mkdir(join(dir, "repo/src"), { recursive: true })
  await fs.writeFile(join(dir, "repo/src/Wallet.sol"), source)
  const { snapshotId } = await SnapshotManager.ingestRepository({ sourceDir: join(dir, "repo"), storageDir: store })
  const file = (stage: string, content: object) => JSON.stringify({ schemaVersion: 1, runId: "run", snapshotId, repo: "wallet", producer: { stage }, ...content })
  await fs.writeFile(join(dir, "cards.json"), file("card", { method: "slither", cards: [{
    id: card, kind: "function", symbol: "Wallet.withdraw", contract: "Wallet", file: "src/Wallet.sol", startLine: 2, endLine: 4,
    code: source.split("\n").slice(1, 4).join("\n"), tokenEstimate: 20 }] }))
  await fs.writeFile(join(dir, "goals.json"), file("goal", { goals: [{
    id: "G-01", entryCardId: card, question: "Is withdraw safe?", targetSteps: [1], focusCardIds: [card],
    steps: [{ n: 1, startLine: 3, endLine: 3, action: "Send the amount", kind: "TokenTransfer" }] }] }))
  await fs.writeFile(join(dir, "bundles.json"), file("gather", { bundles: [{ goalId: "G-01", cards: [{ id: card, why: [{ source: "focus" }] }], tokenEstimate: 20, tokenBudget: 4096 }] }))
})
afterEach(async () => {
  server?.stop(true)
  server = undefined
  await fs.rm(dir, { recursive: true, force: true })
})

describe("audit:findings", () => {
  test("reads the run folder, talks to the provider and writes findings.json with its trace", async () => {
    const env = serve([
      { tool_calls: [{ id: "c1", type: "function", function: { name: "read_file", arguments: '{"path":"src/Wallet.sol"}' } }] },
      { content: JSON.stringify({ findings: [claim] }) },
      { content: JSON.stringify({ result: "holds", reason: `nothing stops it ${key}`, guard: null }) },
    ])
    await runAuditFindings({ dir, store }, env)
    const written = JSON.parse(await fs.readFile(join(dir, "findings.json"), "utf8"))
    expect(written.findings).toMatchObject([{ findingId: "F-01", title: claim.title }])
    expect(requests[0]!.body).toMatchObject({ model: "fake", reasoning_effort: "medium" })
    expect(JSON.stringify(requests[1]!.body.messages)).toContain("contract Wallet")
    const trace = JSON.parse(await fs.readFile(join(dir, "findings.trace.json"), "utf8"))
    expect(trace).toHaveLength(2)
    expect(JSON.parse(trace[0].output)).toEqual({ findings: [claim] })
    expect(JSON.parse(trace[1].output)).toMatchObject({ result: "holds", reason: expect.stringContaining("nothing stops it") })
    expect(JSON.stringify(trace)).not.toContain(key)
    await runAuditFindings({ dir, store }, env).then(() => { throw new Error("accepted") }, (error: Error) => expect(error.message).toContain("already exists"))
    expect(requests).toHaveLength(3)
  })

  test("records an unanswered goal when the provider refuses, without leaking the key", async () => {
    const result = await runAuditFindings({ dir, store }, serve([]))
    expect(result.diagnostics.goals[0]!.status).toBe("run_failed")
    expect(await fs.readFile(join(dir, "findings.json"), "utf8")).toContain('"unansweredGoals": 1')
    expect(await fs.readFile(join(dir, "findings.trace.json"), "utf8")).not.toContain(key)
  })

  test("adds its settings to config.json before the first call and keeps the other steps", async () => {
    const { runId, snapshotId, repo } = JSON.parse(await fs.readFile(join(dir, "cards.json"), "utf8"))
    const others = { runId, snapshotId, repo, graph: { rounds: 2 }, digest: "sha256:graph" }
    await fs.writeFile(join(dir, "config.json"), JSON.stringify(others))
    await runAuditFindings({ dir, store, maxTokens: 50_000 }, serve([]))
    const text = await fs.readFile(join(dir, "config.json"), "utf8")
    expect(JSON.parse(text)).toEqual({ ...others, hypo: {
      model: "fake", endpointHost: `127.0.0.1:${server!.port}`, reasoningEffort: "medium",
      maxStageTokens: 50_000, maxRunTokens: 200_000, maxSteps: 10, maxToolCalls: 20, searchRepairAttempts: 1,
      windowLimitTokens: 131_072, attemptTimeoutMs: 300_000, runTimeoutMs: 1_800_000, pricing: null,
      promptDigests: { find: expect.stringMatching(/^sha256:/), refute: expect.stringMatching(/^sha256:/) },
    } })
    expect(text).not.toContain(key)
  })

  test("only enables USD pricing when both non-negative rates are configured", () => {
    const base = { MODEL_BASE_URL: "http://127.0.0.1:1/v1", MODEL_NAME: "m", MODEL_API_KEY: "k" }
    expect(modelFrom({ ...base, MODEL_INPUT_COST_PER_MTOK: "0.5", MODEL_OUTPUT_COST_PER_MTOK: "1.5" }))
      .toMatchObject({ inputCostPerMTok: 0.5, outputCostPerMTok: 1.5 })
    expect(() => modelFrom({ ...base, MODEL_INPUT_COST_PER_MTOK: "0.5" })).toThrow("both")
    expect(() => modelFrom({ ...base, MODEL_INPUT_COST_PER_MTOK: "-1", MODEL_OUTPUT_COST_PER_MTOK: "1" })).toThrow("non-negative")
    expect(() => modelFrom({ ...base, MODEL_OUTPUT_COST_PER_MTOK: "NaN" })).toThrow("finite")
  })

  test("stores confirmed pricing and records priced cost in findings and trace", async () => {
    const env = {
      ...serve([
        { content: JSON.stringify({ findings: [claim] }) },
        { content: JSON.stringify({ result: "holds", reason: "nothing stops it", guard: null }) },
      ]),
      MODEL_INPUT_COST_PER_MTOK: "2", MODEL_OUTPUT_COST_PER_MTOK: "8",
    }
    const result = await runAuditFindings({ dir, store }, env)
    const perCall = (8 * 2 + 2 * 8) / 1_000_000
    expect(result.diagnostics.costUsd).toBeCloseTo(perCall * 2, 12)
    const config = JSON.parse(await fs.readFile(join(dir, "config.json"), "utf8"))
    expect(config.hypo.pricing).toEqual({ inputCostPerMTok: 2, outputCostPerMTok: 8 })
    const trace = JSON.parse(await fs.readFile(join(dir, "findings.trace.json"), "utf8"))
    const attempt = trace[0].events.find((e: { type: string }) => e.type === "provider.attempted")
    expect(attempt.payload).toMatchObject({ costUsd: perCall, usage: { pricing: "priced" } })
  })

  test("refuses the config.json of another run before any call and leaves it alone", async () => {
    const other = JSON.stringify({ runId: "other" })
    await fs.writeFile(join(dir, "config.json"), other)
    await runAuditFindings({ dir, store }, serve([])).then(() => { throw new Error("accepted") }, (error: Error) => expect(error.message).toContain("another run"))
    expect(requests).toHaveLength(0)
    expect(await fs.readFile(join(dir, "config.json"), "utf8")).toBe(other)
  })

  test("a token cap too small for one prompt costs nothing and shows in findings.json", async () => {
    const { diagnostics } = await runAuditFindings({ dir, store, maxTokens: 100 }, serve([{ content: '{"findings":[]}' }]))
    expect(requests).toHaveLength(0)
    expect(diagnostics).toMatchObject({ truncated: true, totalTokens: 0, goals: [{ status: "run_failed" }] })
    const { producer } = JSON.parse(await fs.readFile(join(dir, "findings.json"), "utf8"))
    expect(producer.flags).toMatchObject({ maxStageTokens: 100, truncated: true, unansweredGoals: 1 })
  })

  test("refuses a token cap that is not a positive whole number", async () => {
    for (const maxTokens of [0, -1, 1.5, Number.NaN])
      await runAuditFindings({ dir, store, maxTokens }, serve([])).then(() => { throw new Error("accepted") }, (error: Error) => expect(error.message).toContain("--max-tokens"))
    expect(existsSync(join(dir, "config.json"))).toBe(false)
  })

  test("names the missing setting before doing anything", async () => {
    const env = { ...serve([]), MODEL_API_KEY: " " }
    await runAuditFindings({ dir, store }, env).then(() => { throw new Error("accepted") }, (error: Error) => expect(error.message).toBe("Missing in .env: MODEL_API_KEY"))
    expect(requests).toHaveLength(0)
    expect(existsSync(join(dir, "findings.json"))).toBe(false)
  })
})
