import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SnapshotManager } from "@harness/core"
import { exportReport, history } from "../src/offline-report/storage"
import { runAudit, type AuditRunRecord } from "../src/audit-run"

const source = "contract Wallet {\n  function withdraw(uint256 x) external {\n    payable(msg.sender).transfer(x); paid += x;\n  }\n  uint256 paid;\n}\n"
const card = "src/Wallet.sol:Wallet.withdraw(uint256)"
const header = "src/Wallet.sol:Wallet#header"
const key = "test-key-0123456789"
const evidence = [{ filePath: "src/Wallet.sol", startLine: 3, endLine: 3, explanation: "sends" }]
const claim = {
  title: "Balance is never reduced", severity: "HIGH", confidence: "HIGH", targetSymbols: ["Wallet.withdraw"],
  rootCause: "withdraw sends money without reducing a balance", attack: "Call it again.", impact: "Drained.", citesEvidence: evidence,
}
const goal = (question: string) => ({
  question, targetSteps: [1], focusCardIds: [card], graphNames: ["SystemArchitecture"], scope: "single_step", priority: 7, rationale: "It moves funds.",
})
const questions = ["Can withdraw at step 1 be repeated to take more than was paid in?", "Does step 1 lock the ether of other callers when the transfer fails?",
  "Which accounting relationship between callers and the held ether does step 1 rely on?"]

/** Which step a request comes from, told by its instructions. */
const kinds = {
  review: "Check each claim against the code", draw: "additions to current view", discover: "neutral software architecture",
  steps: "break one execution path", goals: "propose investigation goals", rank: "You rank existing code nodes",
  find: "Answer the investigation question", refute: "Try to prove the report WRONG",
} as const
type Kind = keyof typeof kinds | "judge"
const kindOf = (text: string): Kind => (Object.entries(kinds).find(([, sentence]) => text.includes(sentence))?.[0] as Kind | undefined) ?? "judge"

const answers: Record<Exclude<Kind, "judge">, unknown> = {
  discover: [{ name: "SystemArchitecture", focus: "Components and relations" }],
  draw: { components: [{ id: "Wallet", title: "Holds ether", sources: [1, 2] }], links: [] },
  review: [{ i: 1, issue: "ok" }],
  steps: { steps: [{ n: 1, startLine: 3, endLine: 3, action: "Send the amount to the caller", kind: "TokenTransfer", stateReads: [], stateWrites: [], calls: [], guards: [] }] },
  goals: { goals: questions.map(goal) },
  rank: { rankedNodeIds: ["Wallet"] },
  find: { findings: [claim] },
  refute: { result: "holds", reason: "nothing stops it", guard: null },
}
const judgeAnswers = [
  "acknowledged",
  '{"reachability":"incomplete","explanation":"insufficient evidence"}',
  '{"reconstruction":"incomplete","explanation":"insufficient evidence"}',
  JSON.stringify({
    runId: "run", findingId: "F-01", validity: "unverified", verificationStatus: "UNVERIFIED", confidence: "MEDIUM",
    reasonCode: "UNRESOLVED", summary: "Not settled by the code.", reasoning: "The evidence is incomplete.", citesEvidence: evidence,
  }),
]

let root: string
let dir: string
let store: string
let snapshotId: string
let server: ReturnType<typeof Bun.serve> | undefined
let requests: Kind[]

/** `change` may replace the answer to one request; "refuse" makes the provider turn it down. */
const serve = (change: (kind: Kind, text: string) => unknown = () => undefined) => {
  server?.stop(true)
  requests = []
  server = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    async fetch(request) {
      const text = JSON.stringify(((await request.json()) as { messages: unknown }).messages)
      const kind = kindOf(text)
      requests.push(kind)
      const changed = await change(kind, text)
      if (changed instanceof Response) return changed
      if (changed === "refuse") return Response.json({ error: { message: `bad key ${key}` } }, { status: 401 })
      const judged = requests.filter((entry) => entry === "judge").length
      const answer = changed ?? (kind === "judge" ? judgeAnswers[(judged - 1) % judgeAnswers.length] : answers[kind])
      return Response.json({
        id: "1", object: "chat.completion", created: 0, model: "fake", usage: { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10 },
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: typeof answer === "string" ? answer : JSON.stringify(answer) } }],
      })
    },
  })
  return {
    DATABASE_URL: "postgresql://unused", PROVIDER_NAME: "openai", MODEL_BASE_URL: `http://127.0.0.1:${server.port}/v1`,
    MODEL_NAME: "fake", MODEL_API_KEY: key, MODEL_REASONING_EFFORT: "medium",
  }
}
const count = (kind: Kind) => requests.filter((entry) => entry === kind).length
const readFile = async (name: string) => JSON.parse(await fs.readFile(join(dir, name), "utf8"))
const statuses = (record: AuditRunRecord) => Object.values(record.steps).map((step) => step.status)

const cardsFile = () => {
  const base = { kind: "function", contract: "Wallet", file: "src/Wallet.sol", tokenEstimate: 20 }
  return {
    schemaVersion: 1, runId: "run", snapshotId, repo: "wallet", producer: { stage: "card" }, method: "slither",
    cards: [
      { ...base, id: header, kind: "header", startLine: 1, endLine: 6, code: source.trimEnd(), declaresState: ["Wallet.paid"] },
      { ...base, id: card, symbol: "Wallet.withdraw", visibility: "external", writesState: ["Wallet.paid"], startLine: 2, endLine: 4, code: source.split("\n").slice(1, 4).join("\n") },
    ],
  }
}
// Slither is not installed where the tests run, so this step alone is replaced; the others are the real ones.
const steps = {
  card: async () => {
    await fs.writeFile(join(dir, "cards.json"), JSON.stringify(cardsFile()))
    return 0
  },
}
const run = (env: Record<string, string | undefined>, deps: Parameters<typeof runAudit>[2] = {}) =>
  runAudit({ dir, store, snapshotId, repo: "wallet" }, env, { ...deps, steps: { ...steps, ...deps.steps } })
const refused = async (promise: Promise<unknown>, message: string) =>
  promise.then(() => { throw new Error("accepted") }, (error: Error) => expect(error.message).toContain(message))

beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), "audit-run-"))
  dir = join(root, "runs", "run")
  store = join(root, "snapshots")
  await fs.mkdir(join(root, "repo/src"), { recursive: true })
  await fs.writeFile(join(root, "repo/src/Wallet.sol"), source)
  snapshotId = (await SnapshotManager.ingestRepository({ sourceDir: join(root, "repo"), storageDir: store })).snapshotId
})
afterEach(async () => {
  server?.stop(true)
  server = undefined
  await fs.rm(root, { recursive: true, force: true })
})

describe("audit:run", () => {
  test("S01 goes from Card to Judge and records every step", async () => {
    const lines: string[] = []
    const record = await run(serve(), { print: (line) => lines.push(line) })
    if (record.status !== "completed") console.log(lines.join("\n"))
    expect(record.status).toBe("completed")
    expect(statuses(record)).toEqual(["done", "done", "done", "done", "done", "done"])
    expect(record.steps.hypo.counts).toMatchObject({ failed: 0, findings: 1 })
    expect(record.steps.judge.counts).toEqual({ total: 1, ok: 1, failed: 0, valid: 0, invalid: 0, unverified: 1 })
    // Every request is paid by exactly one step.
    expect(Object.values(record.steps).reduce((sum, step) => sum + step.tokens!, 0)).toBe(10 * requests.length)
    expect(await readFile("run.json")).toEqual(JSON.parse(JSON.stringify(record)))
    const callsBeforeReport = requests.length
    const report = await exportReport(dir, join(root, "reports"))
    expect(requests).toHaveLength(callsBeforeReport)
    expect(report.status).toBe("complete")
    expect(report.session?.sessionId).toBe(record.sessionId)
    expect(report.labels?.unverified).toBe(1)
    expect(report.totals.totalTokens.value).toBe(10 * callsBeforeReport)
    expect(JSON.stringify(report)).not.toContain(key)
    expect((await readFile("findings.json")).findings).toMatchObject([{ findingId: "F-01", judge: { verdict: "unverified" } }])
    expect(Object.keys(await readFile("config.json"))).toEqual(expect.arrayContaining(["graph", "hypo"]))
    expect((await fs.readdir(dir)).filter((name) => /\.tmp$|architecture-export/.test(name))).toEqual([])
  })

  test("S02 no finding is a complete run in which the Judge does not apply", async () => {
    const record = await run(serve((kind) => (kind === "find" ? { findings: [] } : undefined)))
    expect(record.status).toBe("completed")
    expect(record.steps.hypo).toMatchObject({ status: "done", counts: { failed: 0, findings: 0 } })
    expect(record.steps.judge).toEqual({ status: "not_applicable" })
    expect(count("judge")).toBe(0)
    const report = await exportReport(dir, join(root, "reports"))
    expect(report.stages[5].state).toBe("not_applicable")
    expect(report.status).toBe("complete")
  })

  test("a run without a goal has examined nothing, so it is not complete", async () => {
    const record = await run(serve((kind) => (kind === "goals" ? { goals: [] } : undefined)))
    expect(record.status).not.toBe("completed")
    expect(count("find")).toBe(0)
  })

  test("S03 one unanswered goal and no finding is a partial run", async () => {
    const record = await run(serve((kind, text) => (kind !== "find" ? undefined : text.includes(questions[1]!) ? "refuse" : { findings: [] })))
    expect(record.status).toBe("partial")
    expect(record.steps.hypo).toMatchObject({ status: "partial", counts: { total: 3, ok: 2, failed: 1, findings: 0 } })
    const report = await exportReport(dir, join(root, "reports"))
    expect(report.status).toBe("partial")
    expect(report.stages[4].counts?.failed).toBe(1)
  })

  test("S04 a step in which everything fails ends the run, which still leaves its record", async () => {
    const record = await run(serve((kind) => (kind === "find" ? "refuse" : undefined)))
    expect(statuses(record)).toEqual(["done", "done", "done", "done", "failed", "pending"])
    expect((await readFile("run.json")).status).toBe("failed")
  })

  test("S05 counts a missing label apart from the label `unverified`", async () => {
    const other = { ...claim, title: "Transfer can fail", rootCause: "a contract without receive function cannot be paid" }
    let judged = 0
    const env = serve((kind) => {
      if (kind === "find") return { findings: [claim, other] }
      if (kind === "judge" && ++judged > judgeAnswers.length) return "refuse"
    })
    const record = await run(env)
    expect(record.status).toBe("partial")
    expect(record.steps.judge).toMatchObject({ status: "partial", counts: { total: 2, ok: 1, failed: 1, unverified: 1 } })

    // The next session pays only for the label that is missing.
    const again = await run(serve())
    expect(new Set(requests)).toEqual(new Set(["judge"]))
    expect(again).toMatchObject({ status: "completed", steps: { goal: { reused: true }, judge: { counts: { unverified: 2, failed: 0 } } } })
  })

  test("S06 a second session in the same folder keeps the record of the first and pays for nothing", async () => {
    const first = await run(serve())
    const out = join(root, "reports")
    const a = await exportReport(dir, out)
    const second = await run(serve())
    const b = await exportReport(dir, out)
    expect(a.reportId).not.toBe(b.reportId)
    expect(b.totals.totalTokens.value).toBe(0)
    expect(await history(out, first.runId)).toHaveLength(2)
    expect(requests).toEqual([])
    expect(second.sessionId).not.toBe(first.sessionId)
    expect(second.steps.hypo).toMatchObject({ status: "done", reused: true, counts: first.steps.hypo.counts! })
    expect(await readFile(`run-${first.sessionId}.json`)).toEqual(JSON.parse(JSON.stringify(first)))
  })

  test("S07 refuses files or settings that do not belong together, before any call", async () => {
    const env = serve()
    await run(env)
    const paid = requests.length
    const goals = await readFile("goals.json")
    await fs.writeFile(join(dir, "goals.json"), JSON.stringify({ ...goals, snapshotId: "other" }))
    await refused(run(env), "do not belong together")
    await fs.writeFile(join(dir, "goals.json"), "{")
    await refused(run(env), "goals.json cannot be used")
    await fs.writeFile(join(dir, "goals.json"), JSON.stringify(goals))
    await refused(runAudit({ dir, store, repo: "other" }, env), "cards.json says wallet")
    await refused(runAudit({ dir, store: join(root, "empty") }, env), "cannot be opened")
    await fs.rename(dir, join(root, "runs", "renamed"))
    await refused(runAudit({ dir: join(root, "runs", "renamed"), store }, env), "must be named run")
    expect(requests).toHaveLength(paid)
  })

  for (const [kind, step, file] of [["draw", "graph", "graphs.json"], ["steps", "goal", "goals.json"], ["rank", "gather", "bundles.json"],
    ["find", "hypo", "findings.json"]] as const)
    test(`S08 cancelled during ${step}: says so, writes no half result and can go on later`, async () => {
      const controller = new AbortController()
      const env = serve((current) => { if (current === kind) controller.abort() })
      const record = await run(env, { signal: controller.signal })
      expect(record.status).toBe("cancelled")
      expect(record.steps[step].status).toBe("cancelled")
      expect(record.steps.judge.status).toBe("pending")
      expect(await fs.readdir(dir)).not.toContain(file)
      expect((await run(serve())).status).toBe("completed")
    })

  test("S08 cancelled during the Judge stops the remaining findings too", async () => {
    const controller = new AbortController()
    const other = { ...claim, title: "Transfer can fail", rootCause: "a contract without receive function cannot be paid" }
    const env = serve((kind) => {
      if (kind === "judge") controller.abort()
      return kind === "find" ? { findings: [claim, other] } : undefined
    })
    const record = await run(env, { signal: controller.signal })
    expect(record).toMatchObject({ status: "cancelled", steps: { hypo: { status: "done" }, judge: { status: "cancelled" } } })
    expect(count("judge")).toBe(1)
  })

  test("S09 a killed session leaves a record that says running and names the step", async () => {
    let seen: AuditRunRecord | undefined
    await run(serve(), { steps: { gather: async () => {
      seen = await readFile("run.json")
      throw new Error("stop here")
    } } })
    expect(seen).toMatchObject({ status: "running", steps: { goal: { status: "done" }, gather: { status: "running" }, hypo: { status: "pending" } } })
    expect(seen!.endedAt).toBeUndefined()
  })

  test("S12 keeps keys and local paths out of run.json and the printed lines", async () => {
    const lines: string[] = []
    const record = await run(serve(), {
      print: (line) => lines.push(line),
      steps: { graph: async () => { throw new Error(`cannot write ${join(dir, "graphs.json")} from ${store} with ${key}`) } },
    })
    const text = (await fs.readFile(join(dir, "run.json"), "utf8")) + lines.join("\n")
    expect(record.steps.graph.error).toContain("cannot write <run>")
    for (const secret of [key, root, JSON.stringify(root).slice(1, -1)]) expect(text).not.toContain(secret)
  })

  test("failed Graph records HTTP status, partial usage and latency without provider text", async () => {
    const env = serve(kind => kind === "review"
      ? Response.json({ error: { message: "PRIVATE_PROVIDER_MESSAGE " + key } }, { status: 503 })
      : undefined)
    const session = await run(env)
    const saved: AuditRunRecord = await readFile("run.json")
    expect(session.status).toBe("failed")
    const graph = saved.steps.graph
    expect(graph.tokens).toBeNull()
    const failure = graph.failure!
    expect(failure).toMatchObject({
      stopReason: "provider_error", calls: requests.length, unknownUsageCalls: 1, checkpointHits: 0,
      knownUsage: { totalTokens: 10 * (requests.length - 1) },
    })
    expect(failure.attempts.at(-1)).toMatchObject({
      phase: "review", finishReason: "error", statusCode: 503, errorCategory: "transport", usage: null,
    })
    expect(failure.attempts.at(-1)?.isTimeout).toBeUndefined()
    expect(failure.modelMs).toBe(failure.attempts.reduce((ms, a) => ms + a.latencyMs, 0))
    const out = join(root, "reports")
    const report = await exportReport(dir, out)
    expect(report.session?.graphFailure).toEqual(failure)
    expect(report.stages[1].totalTokens).toBeNull()
    expect(report.totals.totalTokens.value).toBeNull()
    expect(report.totals.totalTokens.minimumTokens).toBe(failure.knownUsage.totalTokens)
    const md = await fs.readFile(join(out, report.reportId, "report.md"), "utf8")
    expect(md).toContain("503")
    expect(md).toContain("≥ " + failure.knownUsage.totalTokens)
    for (const secret of [key, root, "PRIVATE_PROVIDER_MESSAGE"]) {
      expect(JSON.stringify({ saved, report }) + md).not.toContain(secret)
    }
    expect(await history(out)).toHaveLength(1)
    const before = requests.length
    const next = (await run(env)).steps.graph.failure!
    expect(next.checkpointHits).toBeGreaterThan(0)
    expect(next.calls).toBe(requests.length - before)
    expect(next.knownUsage.totalTokens).toBe(10 * (next.calls - 1))
    expect(next.unknownUsageCalls).toBe(1)
  })

  test("a length stop keeps all reported usage, including unsuccessful attempts", async () => {
    const session = await run(serve(kind => kind === "review" ? Response.json({
      id: "1", object: "chat.completion", created: 0, model: "fake",
      usage: { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10 },
      choices: [{ index: 0, finish_reason: "length", message: { role: "assistant", content: "PRIVATE_FRAGMENT" } }],
    }) : undefined))
    const { failure, tokens } = session.steps.graph
    expect(failure?.stopReason).toBe("repair_exhausted")
    expect(failure?.attempts.at(-1)).toMatchObject({ phase: "review", finishReason: "length", errorCategory: "format_error" })
    expect(failure?.unknownUsageCalls).toBe(0)
    expect(tokens).toBe(requests.length * 10)
    expect(JSON.stringify(session)).not.toContain("PRIVATE_FRAGMENT")
    const report = await exportReport(dir, join(root, "reports"))
    expect(report.totals.totalTokens.value).toBe(tokens!)
    expect(report.totals.totalTokens.minimumTokens).toBeUndefined()
  })

  test("asks for what it needs to build cards.json", async () => {
    await refused(runAudit({ dir, store }, serve()), "--snapshot and --repo")
    await refused(runAudit({ dir, store, snapshotId, repo: "wallet" }, { ...serve(), MODEL_API_KEY: "" }), "MODEL_API_KEY")
    expect(await fs.stat(dir).catch(() => undefined)).toBeUndefined()
  })
})
