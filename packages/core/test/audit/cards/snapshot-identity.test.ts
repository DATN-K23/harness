import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { buildCards } from "../../../src/audit/cards/card-builder"
import { resolveCardScope } from "../../../src/audit/cards/scope"
import { ingestCardSnapshot, loadVerifiedSnapshot } from "../../../src/audit/cards/snapshot"
import { SnapshotManager, type IngestRepositoryOptions } from "../../../src/source"

let temp: string, sourceDir: string, storageDir: string
const write = async (path: string, text = "contract A {}\n") => {
  await fs.mkdir(dirname(join(sourceDir, path)), { recursive: true })
  await fs.writeFile(join(sourceDir, path), text)
}
const ingest = (options: Partial<IngestRepositoryOptions> = {}) => SnapshotManager.ingestRepository({ sourceDir, storageDir, ...options })
/** What the card stage says about the repository as it is now. */
const decide = async (store: string, options: Partial<IngestRepositoryOptions> = {}) => {
  const { snapshotId, manifest } = await ingest({ storageDir: store, ...options })
  const verdict = await loadVerifiedSnapshot(store, snapshotId).then(() => "accepted", (error: Error) => error.message.includes("R2") ? "refused" : error.message)
  return { snapshotId, verdict, leftOut: (manifest.warnings ?? []).filter(({ reason }) => reason === "answer_left_out").length }
}

beforeEach(async () => {
  temp = await fs.mkdtemp(join(tmpdir(), "snapshot-identity-"))
  sourceDir = join(temp, "repo")
  storageDir = join(temp, "store")
  await write("src/A.sol")
  await write("foundry.toml", "[profile.default]\n")
})
afterEach(() => fs.rm(temp, { recursive: true, force: true }))

describe("one line, one path in a scope file (CARD-15)", () => {
  const files = ["src/A.sol", "src/B.sol"]
  const override = (scopeText: string) => resolveCardScope({ files, projects: [], scopeText, override: { digest: "sha256:x" } })

  it.each([
    "src/A.sol src/B.sol", "src/A.sol,src/B.sol", "src/A.sol; src/B.sol", "src/A.sol\tsrc/B.sol", "src/A.sol|src/B.sol", "src/A.sol:src/B.sol",
    "src/A.sol (12 lines)", "- src/A.sol", "`src/A.sol`", "src/A.sol # note", "src/A.sol 120", "[src/A.sol](x)", "src/A.solx",
  ])("an outside list with the line %p is refused", (line) => {
    expect(() => override(`src/B.sol\n${line}\n`)).toThrow("The scope file must list one .sol path per line; line 2 is something else")
  })

  it("an outside list of plain paths still works, with any line ends", () => {
    expect(override("# note\n./src/A.sol\r\n\r\nsrc/B.sol\r")).toMatchObject({ files, missing: [] })
  })

  it("a second path on a line of the snapshot's own scope.txt is reported, not lost", () => {
    const scope = resolveCardScope({ files, projects: [], scopeText: "src/A.sol src/B.sol\n" })
    expect(scope.files).toEqual(["src/A.sol"])
    expect(scope.missing).toEqual(["scope.txt dòng 1 (nhiều hơn một file)"])
    expect(scope.warnings.join("\n")).toContain("không phải 100%")
  })
})

describe("each file of the scope counts once (CARD-18)", () => {
  const files = ["src/A.sol", "src/B.sol"]
  const resolve = (scopeText: string, own = false) => resolveCardScope({ files, projects: [], scopeText, ...(own ? {} : { override: { digest: "sha256:x" } }) })

  it("in an outside list, by its first line", () => {
    expect(resolve("src/A.sol\nsrc/C.sol\nsrc/C.sol\n")).toMatchObject({ files: ["src/A.sol"], missing: ["file scope dòng 2"] })
    expect(resolve("src/A.sol\nsrc/C.sol\n./src/C.sol\nsrc//C.sol\nsrc/x/../C.sol\nsrc/D.sol\n").missing).toEqual(["file scope dòng 2", "file scope dòng 6"])
    expect(resolve("src/A.sol\n./src/A.sol\nsrc//B.sol\n")).toMatchObject({ files, missing: [] })
  })

  it("in the snapshot's own scope.txt", () => {
    expect(resolve("src/A.sol\nsrc/C.sol\n- `src//C.sol` (3 lines)\nsome note\nsome note\n", true).missing).toEqual(["scope.txt dòng 4", "src/C.sol"])
    expect(resolve("src/A.sol src/C.sol\nsrc/A.sol, src/C.sol\n", true).missing).toEqual(["scope.txt dòng 1 (nhiều hơn một file)"])
    expect(resolve("src/A.sol (see src/A.sol)\nsrc/A.sol src/B.sol\nsrc/B.sol\n", true)).toMatchObject({ files, missing: [] })
    expect(resolve("src/A.sol, see also src/B.sol.\n", true).missing).toEqual(["scope.txt dòng 1 (nhiều hơn một file)"])
  })
})

describe("file names a card ID cannot hold (CARD-19)", () => {
  const refused = 'Card IDs (schema v1) cannot hold a file path with white space, `:` or `\\`; rename these files, or leave them out with a --scope list: '
  const sources: Record<string, Partial<Parameters<typeof resolveCardScope>[0]>> = {
    "scope.txt": { scopeText: "src/A.sol\nsrc/My File.sol\n" }, "scope.txt with a mark and a note": { scopeText: "- `./src/My File.sol` (12 lines)\n" },
    override: { scopeText: "./src/My File.sol\n", override: { digest: "sha256:x" } }, inferred: {}, config: { roots: ["src"] },
  }
  it.each(Object.entries(sources))("are refused with the reason (%s)", (_name, input) => {
    expect(() => resolveCardScope({ files: ["src/A.sol", "src/My File.sol"], projects: [{ path: "", src: "src" }], ...input })).toThrow(`${refused}"src/My File.sol"`)
  })

  it.each(["src/A:B.sol", "src/A\\B.sol", "src/A\tB.sol", "src/A\u00a0B.sol", "my src/A.sol"])("covers %j", (file) => {
    expect(() => resolveCardScope({ files: [file], projects: [], roots: [""] })).toThrow(`${refused}${JSON.stringify(file)}`)
  })

  it("do not matter outside the scope", () => {
    const files = ["src/A.sol", "src/My File.sol", "test/My Test.sol"]
    expect(resolveCardScope({ files, projects: [], scopeText: "src/A.sol\n" }).files).toEqual(["src/A.sol"])
    expect(resolveCardScope({ files: ["src/A.sol", "test/My Test.sol"], projects: [{ path: "", src: "src" }] }).files).toEqual(["src/A.sol"])
  })

  it("stop the whole build before any tool is needed", async () => {
    await write("src/My File.sol", "contract B {}\n")
    const { snapshotId } = await ingestCardSnapshot({ sourceDir, storageDir })
    const scopeFile = join(temp, "scope-list.txt")
    await fs.writeFile(scopeFile, "src/My File.sol\n")
    const options = { storageDir, snapshotId, repo: "fixture", runId: "run", toolchainDir: join(temp, "no-tools") }
    for (const extra of [{}, { scopeFile }]) await expect(buildCards({ ...options, ...extra })).rejects.toThrow(`${refused}"src/My File.sol"`)
  })
})

it("keeps contracts that sit right beside foundry.toml", async () => {
  await write("Root.sol")
  await write("notes/Loose.txt")
  expect(Object.keys((await ingestCardSnapshot({ sourceDir, storageDir })).manifest.files).sort()).toEqual(["Root.sol", "foundry.toml", "notes/Loose.txt", "src/A.sol"])
})

it("a configured folder without code of its own is reported, not lost", () => {
  const files = ["pkg/a/A.sol", "pkg/b/test/T.sol"]
  expect(resolveCardScope({ files, projects: [], roots: ["pkg/a"] }).missing).toEqual([])
  expect(resolveCardScope({ files, projects: [], roots: ["pkg/a", "pkg/b", "pkg/typo"] }).missing).toEqual(["pkg/b", "pkg/typo"])
})

describe("ids chosen by the caller (CARD-16)", () => {
  it.each(["snaps_custom", "snapr_custom", "snap_cli_test", "fixture-1"])("%s can be made, read and made again", async (snapshotId) => {
    for (const identity of ["files", "files-and-skipped"] as const) {
      expect((await ingest({ snapshotId, identity })).snapshotId).toBe(snapshotId)
      expect((await SnapshotManager.loadSnapshotManifest(storageDir, snapshotId)).snapshotId).toBe(snapshotId)
      expect((await loadVerifiedSnapshot(storageDir, snapshotId)).gapsVerified).toBe(false)
    }
  })

  it.each(["snap_0123456789ab", "snaps_0123456789abcdef", "snapr_0123456789abcdef"])("%s looks generated, so nothing is stored under it", async (snapshotId) => {
    await expect(ingest({ snapshotId })).rejects.toThrow("choose another ID")
    expect(await fs.readdir(storageDir)).toEqual([])
  })

  it("accepts the id the system would have given", async () => {
    for (const identity of ["files", "files-and-skipped"] as const) {
      const { snapshotId } = await ingest({ identity })
      expect((await ingest({ snapshotId, storageDir: join(temp, "store-2") })).snapshotId).toBe(snapshotId)
      await loadVerifiedSnapshot(join(temp, "store-2"), snapshotId)
    }
  })
})

describe("answers that come and go in the repository (CARD-17)", () => {
  // A finding, and a Solidity file that is never copied but whose name would show up in a warning.
  const changes = {
    "an answer file": { add: () => write("finding/H-01.md", "ANSWER"), remove: () => fs.rm(join(sourceDir, "finding"), { recursive: true }) },
    "a linked file named like an answer": {
      add: () => fs.symlink(join(sourceDir, "src/A.sol"), join(sourceDir, "src/Score.sol")), remove: () => fs.rm(join(sourceDir, "src/Score.sol")),
    },
  }
  for (const identity of ["files", "files-and-skipped"] as const) {
    it.each(Object.entries(changes))(`%s gives the same decision in every store (${identity})`, async (_name, { add, remove }) => {
      const clean = await decide(storageDir, { identity })
      expect(clean).toMatchObject({ verdict: "accepted", leftOut: 0 })
      await add()
      const reused = await decide(storageDir, { identity })
      const second = join(temp, "store-2")
      expect(reused).toMatchObject({ verdict: "refused", leftOut: 1 })
      expect(await decide(second, { identity })).toEqual(reused)
      await remove()
      expect(await decide(second, { identity })).toEqual(clean)
      expect(await decide(storageDir, { identity })).toEqual(clean)
      // Neither snapshot was changed by the other.
      await expect(loadVerifiedSnapshot(storageDir, reused.snapshotId)).rejects.toThrow("R2")
    })
  }

  it("does not let one custom id stand for both", async () => {
    await ingest({ snapshotId: "mine" })
    await write("finding/H-01.md", "ANSWER")
    await expect(ingest({ snapshotId: "mine" })).rejects.toThrow("already exists with different content")
  })

  it("stops when the warning, or everything but the id, was edited", async () => {
    await write("finding/H-01.md", "ANSWER")
    const { snapshotId, snapshotDir, manifest } = await ingest()
    await fs.writeFile(join(snapshotDir, "manifest.json"), JSON.stringify({ ...manifest, warnings: [] }))
    await expect(SnapshotManager.loadSnapshotManifest(storageDir, snapshotId)).rejects.toThrow("does not match the snapshot id")

    await fs.rm(join(sourceDir, "finding"), { recursive: true })
    const clean = await ingest()
    await write("src/A.sol", "contract Edited {}\n")
    const edited = await ingest()
    await fs.cp(edited.snapshotDir, clean.snapshotDir, { recursive: true, force: true })
    await fs.writeFile(join(clean.snapshotDir, "manifest.json"), JSON.stringify({ ...edited.manifest, snapshotId: clean.snapshotId }))
    await expect(SnapshotManager.loadSnapshotManifest(storageDir, clean.snapshotId)).rejects.toThrow("does not match the snapshot id")
  })

  it("reports what this run skipped even when the snapshot is an earlier one", async () => {
    const first = await ingest()
    await fs.symlink(join(sourceDir, "src/A.sol"), join(sourceDir, "src/Link.sol"))
    const again = await ingest()
    expect(again.snapshotId).toBe(first.snapshotId)
    expect(again.seen.skipped).toEqual([{ path: "src/Link.sol", reason: "symlink" }])
  })
})
