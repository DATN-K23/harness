import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describeAnswerFiles, DiskSourceSnapshot, SnapshotManager } from "../../src/source"
import { ToolRegistry } from "../../src/tool/registry"
import { digestOf } from "../../src/util/digest"

let temp: string, sourceDir: string, storageDir: string
const write = async (root: string, path: string, text: string) => {
  await fs.mkdir(dirname(join(root, path)), { recursive: true })
  await fs.writeFile(join(root, path), text)
}
const ingest = () => SnapshotManager.ingestRepository({ sourceDir, storageDir })
const load = (id: string) => SnapshotManager.loadSnapshotManifest(storageDir, id)
const read = (id: string) => new DiskSourceSnapshot({ storageDir, snapshotId: id }).readLines({ snapshotId: id, path: "src/A.sol", startLine: 1, endLine: 1 })

beforeEach(async () => {
  temp = await fs.mkdtemp(join(tmpdir(), "snapshot-answers-"))
  sourceDir = join(temp, "repo")
  storageDir = join(temp, "snapshots")
  await write(sourceDir, "src/A.sol", "contract A {}\n")
})
afterEach(() => fs.rm(temp, { recursive: true, force: true }))

const answers = [
  "finding/H-01.md", "finding/H-02.sol", "finding/valid/cases.json", "findings/a.ts", "report/x.md", "judging/a.md", "labels/a.json",
  "cases.json", "CASES_LOG.md", "CRAWL_LOG.md", "meta.json", "bot-report.md", "bot-report.json", "src/vault/test/findings/a.ts",
]

describe("dataset answers and the Judge (R2)", () => {
  it("never copies them, records them, and no tool can find them", async () => {
    for (const path of answers) await write(sourceDir, path, "ANSWER-TEXT")
    const { snapshotId, manifest } = await ingest()
    expect(Object.keys(manifest.files)).toEqual(["src/A.sol"])
    expect(manifest.skipped?.filter(({ reason }) => reason === "denied").map(({ path }) => path).toSorted()).toEqual(answers.toSorted())
    expect(manifest.warnings?.map(({ path, reason }) => `${reason} ${path}`).toSorted()).toEqual(answers.map((path) => `answer_left_out ${path}`).toSorted())
    const tools = new ToolRegistry({ snapshot: new DiskSourceSnapshot({ storageDir, snapshotId }), snapshotId })
    const call = (toolName: string, args: Record<string, unknown>) => tools.execute({ runId: "r", callId: "c", toolName, arguments: args })
    expect((await call("grep", { pattern: "contract" })).content).toContain("src/A.sol")
    expect((await call("grep", { pattern: "ANSWER-TEXT" })).content).toContain("No matches")
    expect((await call("read_file", { path: "finding/H-01.md" })).isError).toBe(true)
  })

  it("keeps code whose name only resembles an answer", async () => {
    const code = ["src/A.sol", "src/FindingHelper.sol", "src/Judge.sol", "src/LabelStore.sol", "src/Report.sol", "src/Reporter.sol", "src/Score.sol"]
    for (const path of code) await write(sourceDir, path, "contract C {}\n")
    expect(Object.keys((await ingest()).manifest.files).toSorted()).toEqual(code)
  })

  it("says nothing about answers outside the include roots", async () => {
    await write(sourceDir, "meta.json", "{}")
    const { manifest } = await SnapshotManager.ingestRepository({ sourceDir, storageDir, includeRoots: ["src"] })
    expect(manifest.warnings).toBeUndefined()
  })

  it("gives a clean repository the same id as before", async () => {
    const { snapshotId } = await ingest()
    expect(snapshotId).toBe(`snap_${digestOf(`src/A.sol:${digestOf("contract A {}\n")}`).slice(7, 19)}`)
  })

  it("refuses an old snapshot that already holds answers, without naming the finding", async () => {
    const { snapshotId, manifest } = await ingest()
    await write(join(storageDir, snapshotId), "finding/H-01-owner-can-drain.md", "ANSWER-TEXT")
    manifest.files["finding/H-01-owner-can-drain.md"] = { ...manifest.files["src/A.sol"]!, digest: digestOf("ANSWER-TEXT") }
    manifest.treeDigest = digestOf(Object.keys(manifest.files).sort().map((path) => `${path}:${manifest.files[path]!.digest}`).join("\n"))
    await fs.writeFile(join(storageDir, snapshotId, "manifest.json"), JSON.stringify(manifest))
    const error: Error = await load(snapshotId).then(() => { throw new Error("accepted") }, (reason) => reason)
    expect(error.message).toContain("R2")
    expect(error.message).not.toContain("drain")
    await expect(read(snapshotId)).rejects.toThrow("R2")
  })

  it("names folders, not findings, in messages", () => {
    expect(describeAnswerFiles(["finding/valid/H-01-x.md", "finding/H-02-y.md", "cases.json"])).toBe("3 file(s) in cases.json, finding/")
  })
})

describe("a snapshot changed after ingestion", () => {
  it("is refused when code and its digest were edited together, also when ingested again", async () => {
    const { snapshotId, manifest } = await ingest()
    await write(join(storageDir, snapshotId), "src/A.sol", "contract EDITED {}\n")
    manifest.files["src/A.sol"]!.digest = digestOf("contract EDITED {}\n")
    await fs.writeFile(join(storageDir, snapshotId, "manifest.json"), JSON.stringify(manifest))
    await expect(load(snapshotId)).rejects.toThrow("tree digest")
    await expect(read(snapshotId)).rejects.toThrow("tree digest")
    await expect(ingest()).rejects.toThrow("already exists with different content")
  })

  it("is refused when the manifest or the folder became a symbolic link", async () => {
    const { snapshotId, snapshotDir } = await ingest()
    const manifestPath = join(snapshotDir, "manifest.json")
    await fs.rename(manifestPath, join(temp, "m.json"))
    await fs.symlink(join(temp, "m.json"), manifestPath)
    await expect(load(snapshotId)).rejects.toThrow("not a plain file")
    await fs.rm(manifestPath)
    await fs.rename(join(temp, "m.json"), manifestPath)
    await load(snapshotId)
    await fs.rename(snapshotDir, join(temp, "moved"))
    await fs.symlink(join(temp, "moved"), snapshotDir)
    await expect(load(snapshotId)).rejects.toThrow("not a plain folder")
  })

  it("can still be deleted", async () => {
    const { snapshotId, snapshotDir } = await ingest()
    await fs.writeFile(join(snapshotDir, "manifest.json"), "{}")
    await SnapshotManager.deleteSnapshot(storageDir, snapshotId, { isInUse: async () => false })
    await expect(load(snapshotId)).rejects.toThrow("not found")
  })
})
