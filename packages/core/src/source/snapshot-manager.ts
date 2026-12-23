import { randomUUID } from "node:crypto"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import { digestOf } from "../util/digest"
import { findAnswerFiles, isAnswerPath } from "./answer-paths"
import { answersLeftOut, checkSnapshotId, loadCheckedManifest, systemSnapshotId, treeDigestOf, type SnapshotIdentity } from "./load-manifest"
import {
  serializeManifest,
  type SnapshotFileEntry,
  type SnapshotManifest,
  type SnapshotSkippedEntry,
  type SnapshotWarningEntry,
} from "./manifest"
import { checkSnapshotPath, isDeniedSourceFile, splitLines } from "./source-snapshot"
import { InvalidSnapshotIdError, SnapshotExistsError, SnapshotInUseError } from "./snapshot-errors"
import { resolveSnapshotDir } from "./snapshot-path"

export interface IngestRepositoryOptions {
  sourceDir: string
  storageDir: string
  snapshotId?: string
  extraDeniedPrefixes?: readonly string[]
  includeRoots?: readonly string[]
  /** With include roots: also keep public documents (Markdown at the repository root and under `docs/`). */
  includeDocs?: boolean
  maxFileBytes?: number
  maxFiles?: number
  maxTotalBytes?: number
  /**
   * What the generated snapshot id stands for, see `systemSnapshotId`. With `files` (default) a repository whose unreadable
   * files changed gets the old snapshot back, with its old `skipped` list. `files-and-skipped` covers those too.
   */
  identity?: SnapshotIdentity
}
export interface IngestResult {
  snapshotId: string
  snapshotDir: string
  manifest: SnapshotManifest
  /** What this very run left out. `manifest` may come from an earlier run over the same files. */
  seen: Required<Pick<SnapshotManifest, "skipped" | "warnings">>
}
export interface DeleteSnapshotOptions {
  isInUse: (snapshotId: string) => Promise<boolean>
}

const DefaultMaxFileBytes = 1024 * 1024
const DefaultMaxFiles = 20_000
const DefaultMaxTotalBytes = 200 * 1024 * 1024
const reportLikeFragments = ["finding", "report", "judg", "adjudic", "ground", "label", "score"]

interface IngestState {
  files: Record<string, SnapshotFileEntry>
  skipped: SnapshotSkippedEntry[]
  warnings: SnapshotWarningEntry[]
  fileCount: number
  totalBytes: number
  docs: string[]
}

export class SnapshotManager {
  static async ingestRepository(options: IngestRepositoryOptions): Promise<IngestResult> {
    const { sourceDir, storageDir, extraDeniedPrefixes = [] } = options
    const resolvedSource = path.resolve(sourceDir)
    const storageRoot = path.resolve(storageDir)

    if (options.snapshotId !== undefined) resolveSnapshotDir(storageRoot, options.snapshotId)

    const includeRoots = normalizeIncludeRoots(options.includeRoots)
    const maxFileBytes = validateLimit("maxFileBytes", options.maxFileBytes ?? DefaultMaxFileBytes)
    const maxFiles = validateLimit("maxFiles", options.maxFiles ?? DefaultMaxFiles)
    const maxTotalBytes = validateLimit("maxTotalBytes", options.maxTotalBytes ?? DefaultMaxTotalBytes)

    const sourceStat = await fs.lstat(resolvedSource).catch(() => null)
    if (!sourceStat || !sourceStat.isDirectory() || sourceStat.isSymbolicLink()) {
      throw new Error("Source repository directory does not exist or is not a directory")
    }

    await fs.mkdir(storageRoot, { recursive: true })
    const stagingDir = path.join(storageRoot, ".tmp-" + randomUUID())
    await fs.mkdir(stagingDir)
    const state: IngestState = { files: {}, skipped: [], warnings: [], fileCount: 0, totalBytes: 0, docs: [] }

    try {
      await SnapshotManager.copyFilesRecursive({
        currentDir: resolvedSource,
        relativeDir: "",
        stagingDir,
        state,
        extraDeniedPrefixes,
        includeRoots,
        includeDocs: options.includeDocs === true,
        maxFileBytes,
        maxFiles,
        maxTotalBytes,
      })

      const treeDigest = treeDigestOf(state.files)
      const seen = { skipped: state.skipped, warnings: state.warnings }
      const snapshotId = options.snapshotId ?? systemSnapshotId({ treeDigest, ...seen }, options.identity ?? "files")
      if (checkSnapshotId({ snapshotId, treeDigest, ...seen }) === "mismatch") {
        throw new InvalidSnapshotIdError(snapshotId, "This snapshot ID has the form of a generated one but does not match the repository; choose another ID")
      }
      const targetDir = resolveSnapshotDir(storageRoot, snapshotId)
      const manifest: SnapshotManifest = {
        snapshotId,
        createdAt: new Date().toISOString(),
        treeDigest,
        ingestionPolicyVersion: "ingest-policy-v2",
        files: state.files,
        ...(state.skipped.length > 0 ? { skipped: state.skipped } : {}),
        ...(state.warnings.length > 0 ? { warnings: state.warnings } : {}),
        ...(state.docs.length > 0 ? { docs: state.docs.sort() } : {}),
      }

      await fs.writeFile(path.join(stagingDir, "manifest.json"), serializeManifest(manifest), "utf8")
      const existing = await SnapshotManager.findExistingSnapshot(targetDir, snapshotId)
      if (existing) {
        await fs.rm(stagingDir, { recursive: true, force: true })
        if (!sameContent(existing, { treeDigest, ...seen })) throw new SnapshotExistsError(snapshotId)
        return { snapshotId, snapshotDir: targetDir, manifest: existing, seen }
      }

      try {
        await fs.rename(stagingDir, targetDir)
      } catch (error) {
        const raced = await SnapshotManager.findExistingSnapshot(targetDir, snapshotId)
        if (!raced) throw error
        await fs.rm(stagingDir, { recursive: true, force: true })
        if (!sameContent(raced, { treeDigest, ...seen })) throw new SnapshotExistsError(snapshotId)
        return { snapshotId, snapshotDir: targetDir, manifest: raced, seen }
      }
      return { snapshotId, snapshotDir: targetDir, manifest, seen }
    } catch (error) {
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  }

  static async loadSnapshotManifest(storageDir: string, snapshotId: string): Promise<SnapshotManifest> {
    return loadCheckedManifest(storageDir, snapshotId)
  }

  static async deleteSnapshot(storageDir: string, snapshotId: string, options: DeleteSnapshotOptions): Promise<void> {
    const snapshotDir = resolveSnapshotDir(storageDir, snapshotId)
    if (await options.isInUse(snapshotId)) throw new SnapshotInUseError(snapshotId)
    await fs.rm(snapshotDir, { recursive: true, force: true }).catch(() => {})
  }

  static async cleanupStaging(storageDir: string): Promise<void> {
    const storageRoot = path.resolve(storageDir)
    const entries = await fs.readdir(storageRoot, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return []
      throw error
    })
    for (const entry of entries) {
      if (!entry.name.startsWith(".tmp-")) continue
      const stagingPath = path.join(storageRoot, entry.name)
      const stat = await fs.lstat(stagingPath).catch(() => null)
      if (stat?.isDirectory() && !stat.isSymbolicLink()) {
        await fs.rm(stagingPath, { recursive: true, force: true })
      }
    }
  }

  private static async findExistingSnapshot(snapshotDir: string, snapshotId: string): Promise<SnapshotManifest | null> {
    const stat = await fs.lstat(snapshotDir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null
      throw error
    })
    if (!stat) return null
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new SnapshotExistsError(snapshotId)

    try {
      return await loadCheckedManifest(path.dirname(snapshotDir), snapshotId)
    } catch {
      throw new SnapshotExistsError(snapshotId)
    }
  }

  private static async copyFilesRecursive(params: {
    currentDir: string
    relativeDir: string
    stagingDir: string
    state: IngestState
    extraDeniedPrefixes: readonly string[]
    includeRoots: readonly string[] | undefined
    includeDocs: boolean
    maxFileBytes: number
    maxFiles: number
    maxTotalBytes: number
  }): Promise<void> {
    const entries = await fs.readdir(params.currentDir, { withFileTypes: true })
    for (const entry of entries) {
      const sourcePath = path.join(params.currentDir, entry.name)
      const relativePath = params.relativeDir ? params.relativeDir + "/" + entry.name : entry.name
      const checked = checkSnapshotPath(relativePath)
      if (checked.kind === "denied") continue
      if (isDeniedSourceFile(checked.path, params.extraDeniedPrefixes)) {
        params.state.skipped.push({ path: checked.path, reason: "denied" })
        continue
      }

      const stat = await fs.lstat(sourcePath)
      if (stat.isSymbolicLink()) {
        leaveOutUnreadable(params.state, checked.path, "symlink")
        continue
      }
      const included = isIncludedPath(checked.path, params.includeRoots, stat.isDirectory())
      const document = !included && params.includeDocs && isPublicDocument(checked.path, stat.isDirectory())
      if (!included && !document) {
        params.state.skipped.push({ path: checked.path, reason: "denied" })
        continue
      }

      if (stat.isDirectory()) {
        await SnapshotManager.copyFilesRecursive({
          ...params,
          currentDir: sourcePath,
          relativeDir: checked.path,
        })
        continue
      }
      if (!stat.isFile()) continue

      params.state.fileCount += 1
      if (params.state.fileCount > params.maxFiles) {
        throw new Error("Snapshot ingestion exceeded the maximum file count of " + params.maxFiles)
      }
      if (stat.size > params.maxFileBytes) {
        leaveOutUnreadable(params.state, checked.path, "too_large")
        continue
      }

      const bytes = await fs.readFile(sourcePath)
      if (bytes.byteLength > params.maxFileBytes) {
        leaveOutUnreadable(params.state, checked.path, "too_large")
        continue
      }
      const prefix = bytes.subarray(0, Math.min(bytes.byteLength, 8 * 1024))
      if (prefix.includes(0)) {
        leaveOutUnreadable(params.state, checked.path, "binary")
        continue
      }
      if (params.state.totalBytes + bytes.byteLength > params.maxTotalBytes) {
        throw new Error("Snapshot ingestion exceeded the maximum total size of " + params.maxTotalBytes + " bytes")
      }

      // R2. Only files that would have been copied get the warning, not everything outside the include roots.
      if ((await findAnswerFiles([checked.path], "answer", () => bytes)).length > 0) {
        params.state.skipped.push({ path: checked.path, reason: "denied" })
        params.state.warnings.push({ path: checked.path, reason: "answer_left_out" })
        continue
      }

      const content = bytes.toString("utf8")
      const digest = digestOf(content)
      const destination = path.join(params.stagingDir, checked.path)
      await fs.mkdir(path.dirname(destination), { recursive: true })
      await fs.writeFile(destination, content, "utf8")
      params.state.files[checked.path] = {
        digest,
        lineCount: splitLines(content).length,
        byteSize: Buffer.byteLength(content, "utf8"),
      }
      params.state.totalBytes += bytes.byteLength
      if (document) params.state.docs.push(checked.path)

      const filename = path.posix.basename(checked.path).toLowerCase()
      if (reportLikeFragments.some((fragment) => filename.includes(fragment))) {
        params.state.warnings.push({ path: checked.path, reason: "report_like_name" })
      }
    }
  }
}

/**
 * Nothing of these files is copied, but the names of Solidity files show up in coverage warnings, so the card stage
 * refuses the ones that look like answers. That has to be recorded with them, or it would depend on what the store held.
 */
function leaveOutUnreadable(state: IngestState, file: string, reason: "symlink" | "too_large" | "binary"): void {
  state.skipped.push({ path: file, reason })
  if (file.endsWith(".sol") && isAnswerPath(file)) state.warnings.push({ path: file, reason: "answer_left_out" })
}

/** A caller's own ID may name one snapshot only, so a repository that gained or lost answers since is a different one. */
function sameContent(existing: SnapshotManifest, current: Pick<SnapshotManifest, "treeDigest" | "warnings">): boolean {
  return existing.treeDigest === current.treeDigest && answersLeftOut(existing).join("\n") === answersLeftOut(current).join("\n")
}

function normalizeIncludeRoots(includeRoots: readonly string[] | undefined): readonly string[] | undefined {
  if (includeRoots === undefined) return undefined
  return includeRoots.map((includeRoot) => {
    const checked = checkSnapshotPath(includeRoot)
    if (checked.kind === "denied") throw new Error("Include roots must be relative paths inside the repository")
    return checked.path
  })
}

function isIncludedPath(
  relativePath: string,
  includeRoots: readonly string[] | undefined,
  isDirectory: boolean,
): boolean {
  if (includeRoots === undefined) return true
  return includeRoots.some((root) => {
    if (root === "" || relativePath === root || relativePath.startsWith(root + "/")) return true
    return isDirectory && root.startsWith(relativePath + "/")
  })
}

/**
 * A public document `includeDocs` keeps beside the include roots: Markdown at the repository root or under `docs/`.
 * Anything named like a finding, report, judging, label or score is never a document (R2), whatever its folder.
 */
function isPublicDocument(relativePath: string, isDirectory: boolean): boolean {
  const segments = relativePath.toLowerCase().split("/")
  if (segments.some((segment) => reportLikeFragments.some((fragment) => segment.includes(fragment)) || segment === "cases.json")) return false
  if (isDirectory) return segments[0] === "docs"
  return relativePath.toLowerCase().endsWith(".md") && (segments.length === 1 || segments[0] === "docs")
}

function validateLimit(name: string, value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(name + " must be a non-negative safe integer")
  return value
}

export const cleanupStaging = (storageDir: string): Promise<void> => SnapshotManager.cleanupStaging(storageDir)
