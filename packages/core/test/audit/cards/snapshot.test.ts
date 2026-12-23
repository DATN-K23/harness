import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { buildCards } from "../../../src/audit/cards/card-builder"
import { ingestCardSnapshot, isAnswerPath, loadVerifiedSnapshot } from "../../../src/audit/cards/snapshot"
import { SnapshotManager } from "../../../src/source"

let temp: string
let sourceDir: string
let storageDir: string
const write = async (dir: string, path: string, text: string) => {
  await fs.mkdir(join(dir, path, ".."), { recursive: true })
  await fs.writeFile(join(dir, path), text)
}
beforeEach(async () => {
  temp = await fs.mkdtemp(join(tmpdir(), "cards-snapshot-"))
  sourceDir = join(temp, "repo")
  storageDir = join(temp, "store")
  await write(sourceDir, "foundry.toml", "[profile.default]\nsrc = 'src'\n")
  await write(sourceDir, "remappings.txt", "dep/=lib/dep/src/\n")
  await write(sourceDir, "scope.txt", "src/A.sol\n")
  await write(sourceDir, "src/A.sol", "contract A {}\n")
  await write(sourceDir, "lib/dep/src/D.sol", "contract D {}\n")
})
afterEach(async () => { await fs.rm(temp, { recursive: true, force: true }) })

describe("dataset answers (R2)", () => {
  const answers = ["finding/H-01.sol", "findings/H-01.md", "src/finding/Exploit.sol", "report/a.sol", "judging/x.json", "ground-truth/x.txt",
    "findings.json", "cases.json", "CASES_LOG.md", "meta.json", "Report.md", "lib/dep/finding/H-01.sol"]

  it("knows answer names for every file type, and leaves library folders with common names alone", () => {
    expect(answers.filter((path) => !isAnswerPath(path))).toEqual([])
    for (const path of ["lib/openzeppelin-contracts/certora/reports/2021-10.pdf", "src/Reporter.sol", "src/FindingHelper.sol", "src/LabelStore.sol"])
      expect(isAnswerPath(path)).toBe(false)
  })

  it("refuses the repository before anything is copied", async () => {
    await write(sourceDir, "finding/H-01.sol", "contract Exploit {}\n")
    await expect(ingestCardSnapshot({ sourceDir, storageDir })).rejects.toThrow("R2")
    expect(await fs.readdir(storageDir).catch(() => [])).toEqual([])
  })

  it("refuses a snapshot made some other way, even when scope.txt lists the answer", async () => {
    await write(sourceDir, "finding/H-01.sol", "contract Exploit {}\n")
    await write(sourceDir, "scope.txt", "src/A.sol\nfinding/H-01.sol\n")
    const { snapshotId } = await SnapshotManager.ingestRepository({ sourceDir, storageDir })
    await expect(buildCards({ storageDir, snapshotId, repo: "x", runId: "r", toolchainDir: temp })).rejects.toThrow("R2")
  })
})

describe("loadVerifiedSnapshot", () => {
  const ingest = async () => (await ingestCardSnapshot({ sourceDir, storageDir })).snapshotId

  it("reads an untouched snapshot", async () => {
    const snapshot = await loadVerifiedSnapshot(storageDir, await ingest())
    expect(snapshot.files).toEqual(["foundry.toml", "lib/dep/src/D.sol", "remappings.txt", "scope.txt", "src/A.sol"])
    expect(snapshot.read("scope.txt")).toBe("src/A.sol\n")
  })

  it.each(["scope.txt", "foundry.toml", "remappings.txt", "src/A.sol", "lib/dep/src/D.sol"])("stops when %s was edited", async (file) => {
    const id = await ingest()
    await fs.appendFile(join(storageDir, id, file), " ")
    await expect(loadVerifiedSnapshot(storageDir, id)).rejects.toThrow(`Snapshot changed since ingestion: ${file} was edited`)
  })

  it("stops when a file was added, removed or replaced by a link", async () => {
    const id = await ingest()
    const root = join(storageDir, id)
    await write(root, "lib/dep/src/New.sol", "contract New {}\n")
    await expect(loadVerifiedSnapshot(storageDir, id)).rejects.toThrow("lib/dep/src/New.sol was added")
    await fs.rm(join(root, "lib/dep/src/New.sol"))
    await fs.rm(join(root, "lib/dep/src/D.sol"))
    await expect(loadVerifiedSnapshot(storageDir, id)).rejects.toThrow("lib/dep/src/D.sol is missing")
    await fs.symlink(join(sourceDir, "lib/dep/src/D.sol"), join(root, "lib/dep/src/D.sol"))
    await expect(loadVerifiedSnapshot(storageDir, id)).rejects.toThrow("symbolic link")
  })

  it("stops when the manifest was edited to match a changed file", async () => {
    const id = await ingest()
    const path = join(storageDir, id, "manifest.json")
    const manifest = JSON.parse(await fs.readFile(path, "utf8"))
    manifest.files["src/A.sol"].digest = manifest.files["scope.txt"].digest
    await fs.writeFile(path, JSON.stringify(manifest))
    await expect(loadVerifiedSnapshot(storageDir, id)).rejects.toThrow("tree digest")
  })
})
