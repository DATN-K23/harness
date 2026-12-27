import { existsSync } from "node:fs"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { findCardProjects, resolveCardScope } from "../../../src/audit/cards/scope"
import { readScopeOverride } from "../../../src/audit/cards/scope-file"
import { ingestCardSnapshot, isAnswerPath, loadVerifiedSnapshot } from "../../../src/audit/cards/snapshot"
import { bytesSha256 } from "../../../src/audit/cards/toolchain"
import { SnapshotManager } from "../../../src/source"

let temp: string
let sourceDir: string
let storageDir: string
const write = async (dir: string, path: string, text: string) => {
  await fs.mkdir(join(dir, path, ".."), { recursive: true })
  await fs.writeFile(join(dir, path), text)
}
beforeEach(async () => {
  temp = await fs.mkdtemp(join(tmpdir(), "cards-hardening-"))
  sourceDir = join(temp, "repo")
  storageDir = join(temp, "store")
  await write(sourceDir, "foundry.toml", "[profile.default]\nsrc = 'src'\n")
  await write(sourceDir, "src/A.sol", "contract A {}\n")
  await write(sourceDir, "src/B.sol", "contract B {}\n")
})
afterEach(async () => { await fs.rm(temp, { recursive: true, force: true }) })
const ingest = (store = storageDir) => ingestCardSnapshot({ sourceDir, storageDir: store })

describe("answers inside library folders (CARD-10)", () => {
  const hidden = ["lib/dep/report/H-01.md", "lib/dep/reports/scores.json", "lib/dep/labels/a.json", "lib/dep/meta.json", "lib/dep/scores/a.txt", "lib/dep/report.sol"]

  it.each(hidden)("refuses %s in a repository and in a snapshot", async (path) => {
    expect(isAnswerPath(path)).toBe(true)
    await write(sourceDir, path, "H-01 reentrancy")
    await expect(ingest()).rejects.toThrow("R2")
    const { snapshotId } = await SnapshotManager.ingestRepository({ sourceDir, storageDir })
    await expect(loadVerifiedSnapshot(storageDir, snapshotId)).rejects.toThrow("R2")
  })

  it("never copies what the shared filter already drops, such as a scoring folder", async () => {
    expect(isAnswerPath("lib/dep/scoring/a.txt")).toBe(true)
    await write(sourceDir, "lib/dep/scoring/a.txt", "H-01 reentrancy")
    const { snapshotId } = await ingest()
    expect((await loadVerifiedSnapshot(storageDir, snapshotId)).files).toEqual(["foundry.toml", "src/A.sol", "src/B.sol"])
  })

  it("refuses other content behind the name of a reviewed library file", async () => {
    const path = "lib/account-abstraction/reports/gas-checker.txt"
    expect(isAnswerPath(path)).toBe(false)
    await write(sourceDir, path, "H-01 reentrancy")
    await expect(ingest()).rejects.toThrow("R2")
    const { snapshotId } = await SnapshotManager.ingestRepository({ sourceDir, storageDir })
    await expect(loadVerifiedSnapshot(storageDir, snapshotId)).rejects.toThrow("R2")
  })
})

describe("scope file from outside the snapshot (CARD-11)", () => {
  it("is refused in an answer folder, also behind a link, without repeating its text", async () => {
    await write(temp, "ds/finding/scope.txt", "SECRET-ANSWER.sol\n")
    await fs.symlink(join(temp, "ds/finding/scope.txt"), join(temp, "innocent.txt"))
    for (const path of ["ds/finding/scope.txt", "innocent.txt"]) {
      const error: Error = await readScopeOverride(join(temp, path)).then(() => { throw new Error("accepted") }, (reason) => reason)
      expect(error.message).toContain("R2")
      expect(error.message).not.toContain("SECRET")
    }
  })

  it("must match the expected digest", async () => {
    await write(temp, "scope.txt", "src/A.sol\n")
    const digest = `sha256:${bytesSha256(Buffer.from("src/A.sol\n"))}`
    expect(await readScopeOverride(join(temp, "scope.txt"), digest)).toEqual({ text: "src/A.sol\n", digest })
    await fs.appendFile(join(temp, "scope.txt"), "src/B.sol\n")
    await expect(readScopeOverride(join(temp, "scope.txt"), digest)).rejects.toThrow("expected sha256:")
  })

  const files = ["scope.txt", "foundry.toml", "src/A.sol"]
  const resolveOverride = (scopeText: string) => resolveCardScope({ files, projects: findCardProjects(files, () => ""), scopeText, override: { digest: "sha256:abc" } })

  it("is recorded as an override, and unknown entries appear by line number only", () => {
    const scope = resolveOverride("src/A.sol\nSECRET-ANSWER.sol\n")
    expect(scope).toMatchObject({ source: "override", files: ["src/A.sol"], missing: ["file scope dòng 2"] })
    expect(scope.warnings.join("\n")).toContain("thay cho scope.txt trong snapshot")
    expect(JSON.stringify(scope)).not.toContain("SECRET")
  })

  it("must list paths and nothing else", () => {
    expect(() => resolveOverride("src/A.sol\nSECRET drains the vault\n")).toThrow(/^The scope file must list one \.sol path per line; line 2 is something else$/)
  })

  it("the command stops and prints none of the file", async () => {
    await write(temp, "ds/finding/scope.txt", "src/A.sol\nSECRET-ANSWER.sol\n")
    const { snapshotId } = await ingest()
    const out = join(temp, "cards.json")
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "../../../src/audit/cards/build-cards.ts"), "--store", storageDir, "--snapshot", snapshotId,
      "--repo", "x", "--run-id", "r", "--out", out, "--scope", join(temp, "ds/finding/scope.txt")], { stdout: "pipe", stderr: "pipe" })
    const text = await new Response(child.stdout).text() + await new Response(child.stderr).text()
    expect(await child.exited).not.toBe(0)
    expect(text).not.toContain("SECRET")
    expect(existsSync(out)).toBe(false)
  })

  it("keeps prose in the snapshot's own scope.txt out of the warnings", () => {
    const scope = resolveCardScope({ files, projects: [], scopeText: "src/A.sol\nThe vault can be drained\n" })
    expect(scope.missing).toEqual(["scope.txt dòng 2"])
  })
})

describe("snapshot store reuse (CARD-12)", () => {
  const coverage = async (store: string) => {
    const { snapshotId } = await ingest(store)
    const { files, read, skippedSol, gapsVerified } = await loadVerifiedSnapshot(store, snapshotId)
    const scope = resolveCardScope({ files, projects: findCardProjects(files, read), skipped: skippedSol })
    return { snapshotId, gapsVerified, covered: scope.files.length, expected: scope.files.length + scope.missing.length }
  }

  it("gives the same coverage with an old and a new store when an unreadable file appears", async () => {
    const before = await coverage(storageDir)
    expect(before).toMatchObject({ covered: 2, expected: 2, gapsVerified: true })
    const manifest = await fs.readFile(join(storageDir, before.snapshotId, "manifest.json"), "utf8")

    await fs.symlink(join(sourceDir, "src/A.sol"), join(sourceDir, "src/Link.sol"))
    const reused = await coverage(storageDir)
    const fresh = await coverage(join(temp, "store-2"))
    expect(reused).toMatchObject({ covered: 2, expected: 3 })
    expect(reused).toEqual(fresh)
    expect(reused.snapshotId).not.toBe(before.snapshotId)
    // The earlier snapshot is untouched, and going back to that repository finds it again.
    expect(await fs.readFile(join(storageDir, before.snapshotId, "manifest.json"), "utf8")).toBe(manifest)
    await fs.rm(join(sourceDir, "src/Link.sol"))
    expect(await coverage(storageDir)).toEqual(before)
  })

  it("stops when the list of skipped files was edited", async () => {
    await fs.symlink(join(sourceDir, "src/A.sol"), join(sourceDir, "src/Link.sol"))
    const { snapshotId } = await ingest()
    const path = join(storageDir, snapshotId, "manifest.json")
    await fs.writeFile(path, JSON.stringify({ ...JSON.parse(await fs.readFile(path, "utf8")), skipped: [] }))
    await expect(loadVerifiedSnapshot(storageDir, snapshotId)).rejects.toThrow("skipped files")
    await expect(ingest()).rejects.toThrow("already exists")
  })

  it("leaves the ids of other snapshots as they were", async () => {
    const { snapshotId, manifest } = await SnapshotManager.ingestRepository({ sourceDir, storageDir })
    expect(snapshotId).toBe(`snap_${manifest.treeDigest.slice(7, 19)}`)
    expect((await loadVerifiedSnapshot(storageDir, snapshotId)).gapsVerified).toBe(false)
  })
})

describe("links in place of the snapshot (CARD-13)", () => {
  it("stops when manifest.json is a link, even to identical content", async () => {
    const { snapshotId } = await ingest()
    const path = join(storageDir, snapshotId, "manifest.json")
    await fs.rename(path, join(temp, "elsewhere.json"))
    await fs.symlink(join(temp, "elsewhere.json"), path)
    await expect(loadVerifiedSnapshot(storageDir, snapshotId)).rejects.toThrow("manifest.json is missing or not a plain file")
  })

  it("stops when the snapshot folder is a link", async () => {
    const { snapshotId } = await ingest()
    await fs.rename(join(storageDir, snapshotId), join(temp, "moved"))
    await fs.symlink(join(temp, "moved"), join(storageDir, snapshotId))
    await expect(loadVerifiedSnapshot(storageDir, snapshotId)).rejects.toThrow("not a plain folder")
  })
})
