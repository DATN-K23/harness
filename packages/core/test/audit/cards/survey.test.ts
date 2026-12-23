import { existsSync } from "node:fs"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { runCardSurvey } from "../../../src/audit/cards/survey-run"
import { cardToolchainDir, resolveCardPython, solcPath } from "../../../src/audit/cards/toolchain"

const toolchainDir = cardToolchainDir()
const ready = resolveCardPython(toolchainDir) !== undefined && existsSync(solcPath(toolchainDir, "0.8.19"))
let temp: string
let paths: { dataset: string; store: string; out: string }
const contest = async (slug: string, code: string) => {
  const src = join(paths.dataset, slug, "src")
  await fs.mkdir(join(src, "src"), { recursive: true })
  await fs.writeFile(join(src, "foundry.toml"), "[profile.default]\nsrc = 'src'\nsolc = '0.8.19'\n")
  await fs.writeFile(join(src, "src", "A.sol"), `pragma solidity ^0.8.0;\n${code}\n`)
}
const run = (signal?: AbortSignal) => runCardSurvey({ ...paths, toolchainDir, config: {}, signal })
const ids = async (slug: string) => (JSON.parse(await fs.readFile(join(paths.out, `${slug}.json`), "utf8")).cards as { id: string }[]).map(({ id }) => id)

beforeEach(async () => {
  temp = await fs.mkdtemp(join(tmpdir(), "cards-survey-"))
  paths = { dataset: join(temp, "ds"), store: join(temp, "store"), out: join(temp, "out") }
  await contest("2024-01-a", "contract Old {}")
})
afterEach(async () => { await fs.rm(temp, { recursive: true, force: true }) })

describe("runCardSurvey", () => {
  it("counts contests it did not reach, and removes their old results", async () => {
    await fs.mkdir(paths.out)
    await fs.writeFile(join(paths.out, "2024-01-a.json"), "old")
    const summary = await run(AbortSignal.abort())
    expect(summary).toMatchObject({ total: 1, succeeded: [], failed: [], pending: ["2024-01-a"] })
    expect(await fs.readdir(paths.out)).toEqual(["summary.json"])
  })

  it("the command exits with 1 when a contest fails", async () => {
    await fs.mkdir(join(paths.dataset, "2024-02-empty"))
    const script = join(import.meta.dir, "../../../src/audit/cards/survey.ts")
    const child = Bun.spawn([process.execPath, script, paths.dataset, paths.store, "--only", "empty"], { stdout: "pipe", stderr: "ignore" })
    expect(await new Response(child.stdout).text()).toContain('"summary":{"total":1,"succeeded":0,"failed":1')
    expect(await child.exited).toBe(1)
  })

  it.skipIf(!ready)("goes on after a failure and never leaves an old result behind", async () => {
    await contest("2024-02-b", "contract B {}")
    expect(await run()).toMatchObject({ total: 2, succeeded: ["2024-01-a", "2024-02-b"], failed: [], pending: [] })
    // The same store again: changed code must give new cards, and a contest that breaks must lose its file.
    await contest("2024-01-a", "contract New {}")
    await fs.rm(join(paths.dataset, "2024-02-b", "src"), { recursive: true })
    const summary = await run()
    expect(summary).toMatchObject({ succeeded: ["2024-01-a"], failed: [{ slug: "2024-02-b" }], pending: [] })
    expect(await ids("2024-01-a")).toEqual(["src/A.sol:New#header"])
    expect((await fs.readdir(paths.out)).sort()).toEqual(["2024-01-a.json", "summary.json"])
  }, 60_000)
})
