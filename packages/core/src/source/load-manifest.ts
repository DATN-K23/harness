import { constants } from "node:fs"
import * as fs from "node:fs/promises"
import { join } from "node:path"
import { digestOf } from "../util/digest"
import { describeAnswerFiles, findAnswerFiles } from "./answer-paths"
import { parseManifest, type SnapshotManifest } from "./manifest"
import { SnapshotRejectedError } from "./snapshot-errors"
import { resolveSnapshotDir } from "./snapshot-path"

/** Reads a file without following a link at its name, so the check and the read cannot see different files. */
export const readPlainFile = async (path: string): Promise<string> => {
  const handle = await fs.open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    if (!(await handle.stat()).isFile()) throw new Error("Not a regular file")
    return await handle.readFile("utf8")
  } finally {
    await handle.close()
  }
}

export const treeDigestOf = (files: SnapshotManifest["files"]) =>
  digestOf(Object.keys(files).sort().map((file) => `${file}:${files[file]!.digest}`).join("\n"))

type IdentityFields = Pick<SnapshotManifest, "treeDigest" | "skipped" | "warnings">
export type SnapshotIdentity = "files" | "files-and-skipped"

/** Files that were not copied because they may be dataset answers (R2). */
export const answersLeftOut = ({ warnings }: Pick<SnapshotManifest, "warnings">) =>
  (warnings ?? []).filter(({ reason }) => reason === "answer_left_out").map(({ path }) => path).sort()

const systemIdForm = /^(?:snap_[0-9a-f]{12}|snap[rs]_[0-9a-f]{16})$/
/**
 * The id the system gives a snapshot. Whatever a reader may base a decision on is part of it, so one repository gets the
 * same id and the same decision in every store:
 * - `snap_`: the copied files. This is the usual id.
 * - `snapr_`: the copied files, plus the answers that were left out (R2).
 * - `snaps_`: all of that, plus the files that could not be read. Files outside the include roots are no gap.
 */
export const systemSnapshotId = (manifest: IdentityFields, identity: SnapshotIdentity): string => {
  const { treeDigest } = manifest
  const answers = answersLeftOut(manifest)
  const short = (value: unknown) => digestOf(value).slice("sha256:".length, "sha256:".length + 16)
  if (identity === "files-and-skipped") {
    const gaps = (manifest.skipped ?? []).filter(({ reason }) => reason !== "denied").map(({ path, reason }) => `${path}:${reason}`).sort()
    return `snaps_${short({ treeDigest, gaps, ...(answers.length > 0 ? { answers } : {}) })}`
  }
  return answers.length > 0 ? `snapr_${short({ treeDigest, answers })}` : `snap_${treeDigest.slice("sha256:".length, "sha256:".length + 12)}`
}

/**
 * Tells ids made by the system from ids chosen by the caller, by their exact form. One in the system's form has to be the
 * one the system would make; every other id is `custom` and proves nothing about the content.
 */
export const checkSnapshotId = (manifest: IdentityFields & Pick<SnapshotManifest, "snapshotId">): "system" | "custom" | "mismatch" =>
  !systemIdForm.test(manifest.snapshotId) ? "custom"
    : manifest.snapshotId === systemSnapshotId(manifest, manifest.snapshotId.startsWith("snaps_") ? "files-and-skipped" : "files") ? "system" : "mismatch"

/** Whether the id proves the list of files that could not be read. */
export const snapshotGapsProven = (manifest: SnapshotManifest) => manifest.snapshotId.startsWith("snaps_") && checkSnapshotId(manifest) === "system"

/**
 * Loads a manifest and refuses one that was tampered with or that lists answers (R2). File contents are checked against
 * the manifest when they are read; this proves the manifest itself, so a file and its digest cannot be edited together.
 */
export const loadCheckedManifest = async (storageDir: string, snapshotId: string): Promise<SnapshotManifest> => {
  const changed = (why: string) => new SnapshotRejectedError(`Snapshot changed since ingestion: ${why}`)
  const root = resolveSnapshotDir(storageDir, snapshotId)
  const absent = () => new Error("Snapshot not found: \"" + snapshotId + "\"")
  const folder = await fs.lstat(root).catch(() => { throw absent() })
  if (!folder.isDirectory()) throw changed("the snapshot folder is not a plain folder")
  const path = join(root, "manifest.json")
  const file = await fs.lstat(path).catch(() => { throw absent() })
  if (!file.isFile()) throw changed("manifest.json is missing or not a plain file")
  const content = await readPlainFile(path).catch(() => { throw changed("manifest.json is missing or not a plain file") })
  let manifest: SnapshotManifest
  try {
    manifest = parseManifest(content)
  } catch (error) {
    throw new Error("Corrupted snapshot manifest for \"" + snapshotId + "\": " + (error as Error).message)
  }
  if (manifest.snapshotId !== snapshotId) throw changed("the manifest belongs to another snapshot")
  if (treeDigestOf(manifest.files) !== manifest.treeDigest) throw changed("manifest does not match its tree digest")
  const answers = await findAnswerFiles(Object.keys(manifest.files), "answer",
    async (name) => Buffer.from(await readPlainFile(join(root, name)).catch(() => "")))
  if (answers.length > 0) throw new SnapshotRejectedError(`Snapshot may hold dataset answers, refusing to read it (R2): ${describeAnswerFiles(answers)}`)
  if (checkSnapshotId(manifest) === "mismatch") throw changed("the files or the list of skipped files does not match the snapshot id")
  return manifest
}
