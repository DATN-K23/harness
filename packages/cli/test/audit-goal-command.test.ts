import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseGoalSets, runAuditGoalCommand, runAuditGoalScoreCommand, runCli } from "../src/index"
import { FakeGoalGateway } from "../../core/test/audit/goal/helpers"
import { vaultCardsFile, vaultGraphsFile } from "../../core/test/audit/goal/fixtures/vault"

const dirs: string[] = []
const runDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "audit-goal-"))
  dirs.push(dir)
  writeFileSync(join(dir, "cards.json"), JSON.stringify(vaultCardsFile()))
  writeFileSync(join(dir, "graphs.json"), JSON.stringify(vaultGraphsFile()))
  return dir
}
const io = () => {
  const out: string[] = []
  const err: string[] = []
  return { out, err, stdout: (m: string) => out.push(m), stderr: (m: string) => err.push(m) }
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

describe("cli audit-goal", () => {
  test("--set đổi kiểu theo mặc định, khoá lạ báo lỗi", () => {
    expect(parseGoalSets(["maxGoalsTotal=5", "useGraphs=false", "targeting=function,flow", "goalLanguage=vi"])).toEqual({
      maxGoalsTotal: 5,
      useGraphs: false,
      targeting: ["function", "flow"],
      goalLanguage: "vi",
    })
    expect(() => parseGoalSets(["nope=1"])).toThrow("unknown key")
    expect(() => parseGoalSets(["maxFlows=abc"])).toThrow("number")
  })

  test("--dry-run không cần model và không ghi file", async () => {
    const dir = runDir()
    const r = io()
    expect(await runCli(["audit-goal", "--run", dir, "--dry-run"], { ...r, env: {} })).toBe(0)
    expect(JSON.parse(r.out[0]!).estimate.modelCalls).toBeGreaterThan(0)
    expect(existsSync(join(dir, "goals.json"))).toBe(false)
  })

  test("chạy với gateway giả: ghi goals.json + trace, rồi chấm được", async () => {
    const dir = runDir()
    const r = io()
    const code = await runAuditGoalCommand(["--run", dir, "--set", "maxGoalsTotal=4"], { ...r, env: {}, gatewayFactory: () => new FakeGoalGateway() })
    expect(r.err).toEqual([])
    expect(code).toBe(0)
    const goals = JSON.parse(readFileSync(join(dir, "goals.json"), "utf8"))
    expect(goals.producer.flags.maxGoalsTotal).toBe(4)
    expect(existsSync(join(dir, "trace", "goal", "calls.json"))).toBe(true)

    const cases = join(dir, "cases.json")
    writeFileSync(cases, JSON.stringify([{ id: "c1", target_entrypoint: "Vault.deposit", required_functions: ["Vault.deposit"] }]))
    const s = io()
    expect(runAuditGoalScoreCommand(["--run", dir, "--cases", cases], s)).toBe(0)
    expect(JSON.parse(s.out[0]!).selectionCeiling).toBe(1)
    expect(existsSync(join(dir, "eval", "goal-eval.json"))).toBe(true)
  })

  test("thiếu MODEL_* thì báo lỗi, không in key", async () => {
    const dir = runDir()
    const r = io()
    expect(await runCli(["audit-goal", "--run", dir], { ...r, env: { MODEL_API_KEY: "sk-secret-123" } })).toBe(1)
    expect(r.err.join("")).not.toContain("sk-secret-123")
  })
})
