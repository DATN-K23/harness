import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SnapshotManager } from "@harness/core"
import { runAuditJudge } from "../src/audit-judge"

const key = "test-key-0123456789"
const evidence = [{ filePath: "src/Wallet.sol", startLine: 3, endLine: 3, explanation: "sends" }]
const finding = {
  findingId: "F-01", goalIds: ["G-01"], title: "Balance is never reduced", severity: "HIGH", confidence: "HIGH",
  targetSymbols: ["Wallet.withdraw"], rootCause: "withdraw sends money without reducing a balance", attack: "Call it again.",
  impact: "Drained.", citesEvidence: evidence,
  reportMarkdown: "# Balance is never reduced\n\nTarget: Wallet.withdraw\nRoot cause: withdraw sends money without reducing a balance\nAttack scenario: Call it again.\nImpact: Drained.",
}
const verdict = {
  runId: "run", findingId: "F-01", validity: "unverified", verificationStatus: "UNVERIFIED", confidence: "MEDIUM",
  reasonCode: "UNRESOLVED", summary: "Not settled by the code.", reasoning: "The evidence is incomplete.", citesEvidence: evidence,
}
const replies = [
  "acknowledged",
  '{"reachability":"incomplete","explanation":"insufficient evidence"}',
  '{"reconstruction":"incomplete","explanation":"insufficient evidence"}',
  JSON.stringify(verdict),
]

let dir: string
let store: string
let server: ReturnType<typeof Bun.serve> | undefined
const requests: Record<string, unknown>[] = []

const serve = (contents: string[]) => {
  server = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    async fetch(request) {
      requests.push((await request.json()) as Record<string, unknown>)
      const content = contents[requests.length - 1]
      if (content === undefined) return Response.json({ error: { message: `bad key ${key}` } }, { status: 401 })
      return Response.json({
        id: "1", object: "chat.completion", created: 0, model: "fake", usage: { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10 },
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }],
      })
    },
  })
  return {
    DATABASE_URL: "postgresql://unused", PROVIDER_NAME: "openai", MODEL_BASE_URL: `http://127.0.0.1:${server.port}/v1`,
    MODEL_NAME: "fake", MODEL_API_KEY: key, MODEL_REASONING_EFFORT: "medium",
  }
}
const written = async () => JSON.parse(await fs.readFile(join(dir, "findings.json"), "utf8"))
const traces = async () => (await fs.readdir(dir)).filter((name) => name.startsWith("judge-F-01-"))

beforeEach(async () => {
  requests.length = 0
  dir = await fs.mkdtemp(join(tmpdir(), "audit-judge-test-"))
  store = join(dir, "snapshots")
  await fs.mkdir(join(dir, "repo/src"), { recursive: true })
  await fs.writeFile(join(dir, "repo/src/Wallet.sol"), "contract Wallet {\n  function withdraw(uint256 x) external {\n    payable(msg.sender).transfer(x);\n  }\n}\n")
  const { snapshotId } = await SnapshotManager.ingestRepository({ sourceDir: join(dir, "repo"), storageDir: store })
  await fs.writeFile(join(dir, "findings.json"), JSON.stringify({ schemaVersion: 1, runId: "run", snapshotId, repo: "wallet", producer: { stage: "hypo" }, findings: [finding] }))
})
afterEach(async () => {
  server?.stop(true)
  server = undefined
  await fs.rm(dir, { recursive: true, force: true })
})

describe("audit:judge", () => {
  test("sends the report, stores the label on the finding and does not pay for it twice", async () => {
    const env = serve(replies)
    const lines: string[] = []
    const result = await runAuditJudge({ dir, store }, env, (line) => lines.push(line))
    if (result.judged.length === 0) console.log(lines.join("\n"))
    expect(result).toMatchObject({ judged: [{ findingId: "F-01", verdict: "unverified" }], failed: [], skipped: [], totalTokens: 10 * requests.length })
    expect(JSON.stringify(requests)).toContain("withdraw sends money without reducing a balance")
    expect(JSON.stringify(requests)).toContain("Severity: HIGH")
    expect(requests[0]).toMatchObject({ model: "fake", reasoning_effort: "medium", max_tokens: 8192 })
    const { findings: [labelled] } = await written()
    expect(labelled).toMatchObject({ ...finding, judge: { verdict: "unverified" } })
    expect(await traces()).toEqual([`judge-F-01-${labelled.judge.runId}.json`])

    const sent = requests.length
    expect((await runAuditJudge({ dir, store }, env)).judged).toEqual([])
    expect(requests).toHaveLength(sent)
  })

  test("keeps the finding without a label when the provider refuses, and leaks no key", async () => {
    const before = await written()
    const lines: string[] = []
    const result = await runAuditJudge({ dir, store }, serve([]), (line) => lines.push(line))
    expect(result).toMatchObject({ judged: [], failed: ["F-01"] })
    expect(await written()).toEqual(before)
    expect(await fs.readFile(join(dir, (await traces())[0]!), "utf8")).not.toContain(key)
    expect(lines.join("\n")).not.toContain(key)
  })

  test("stops at once when the Judge cannot start", async () => {
    const env = { ...serve([]), MODEL_API_KEY: "" }
    await runAuditJudge({ dir, store }, env).then(() => { throw new Error("accepted") }, (error: Error) => expect(error.message).toContain("did not start"))
    expect(requests).toHaveLength(0)
  })
})
