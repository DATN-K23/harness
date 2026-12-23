import * as fs from "node:fs/promises"
import { join, relative, resolve, sep } from "node:path"
import {
  answersLeftOut, describeAnswerFiles, findAnswerFiles, isDeniedSourceFile, loadCheckedManifest, readPlainFile, resolveSnapshotDir, snapshotGapsProven, SnapshotManager,
  type IngestResult,
} from "../../source"
import { digestOf } from "../../util/digest"
import { CardBuildError } from "./errors"

export { isAnswerPath } from "../../source"

/** The card stage refuses generic names too (`report.md`), where the shared ingestion only warns. */
const refuseAnswers = async (paths: readonly string[], what: string, bytesOf: (path: string) => Promise<Uint8Array>) => {
  const found = await findAnswerFiles(paths, "answer-like", bytesOf)
  if (found.length > 0) throw new CardBuildError(`${what} may hold dataset answers, refusing to read it (R2): ${describeAnswerFiles(found)}`)
}

const buildFile = /^(?:foundry\.toml|remappings\.txt|scope\.txt|hardhat\.config\.\w+)$/
const notCode = /^(?:\..*|node_modules|discord-export|audits?|docs?|documentation|tests?|scripts?|deploy(?:ments)?|forge-tests)$/i

/** Code folders, libraries and build files, as the phase 1 plan asks: contest repositories also carry chats, bot output and tests. */
const codeRoots = async (root: string, dir = "", depth = 0): Promise<string[]> => {
  const entries = await fs.readdir(join(root, dir), { withFileTypes: true })
  const isProject = entries.some((entry) => /^(?:foundry\.toml|hardhat\.config\.\w+)$/.test(entry.name))
  const found: string[] = []
  for (const entry of entries) {
    const path = dir ? `${dir}/${entry.name}` : entry.name
    if (!entry.isDirectory()) {
      // `src = "."` keeps contracts right beside the build file.
      if (buildFile.test(entry.name) || (isProject && entry.name.endsWith(".sol"))) found.push(path)
    } else if (!notCode.test(entry.name)) {
      // Above the project folder only the way down matters; inside it every remaining folder may hold code.
      if (isProject || depth >= 3) found.push(path)
      found.push(...isProject && !/^(?:projects|packages|pkg)$|-periphery$/.test(entry.name) ? [] : await codeRoots(root, path, depth + 1))
    }
  }
  return found
}

const filesUnder = async (root: string): Promise<{ path: string; symlink: boolean }[]> =>
  (await fs.readdir(root, { withFileTypes: true, recursive: true })).filter((entry) => !entry.isDirectory())
    .map((entry) => ({ path: relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"), symlink: entry.isSymbolicLink() }))

/** Snapshot of a contest repository for cards. Answers are refused before a single file is copied. */
export const ingestCardSnapshot = async (options: { sourceDir: string; storageDir: string }): Promise<IngestResult> => {
  const sourceDir = resolve(options.sourceDir)
  const includeRoots = await codeRoots(sourceDir)
  for (const path of includeRoots) {
    const nested = (await fs.stat(join(sourceDir, path))).isDirectory() ? (await filesUnder(join(sourceDir, path))).map((file) => `${path}/${file.path}`) : [path]
    await refuseAnswers(nested.filter((file) => !isDeniedSourceFile(file)), "Repository", (file) => fs.readFile(join(sourceDir, file)))
  }
  // The id covers the content and the unreadable files, so the same repository gives the same coverage in any store,
  // and a changed one gets a new snapshot while the old one stays as it was.
  return SnapshotManager.ingestRepository({ sourceDir, storageDir: resolve(options.storageDir), includeRoots, identity: "files-and-skipped" })
}

export interface VerifiedSnapshot {
  treeDigest: string
  files: string[]
  /** Solidity files the snapshot left out (symlink, too large, binary). */
  skippedSol: string[]
  /** Whether the snapshot id proves that list. False for snapshots made without `ingestCardSnapshot`. */
  gapsVerified: boolean
  /** Content checked against the manifest. Everything downstream reads from here, never from disk again. */
  read(file: string): string
}

/** Loads a whole snapshot into memory and checks every byte, since build files and libraries change the cards as much as the code does. */
export const loadVerifiedSnapshot = async (storageDir: string, snapshotId: string): Promise<VerifiedSnapshot> => {
  const changed = (why: string) => new CardBuildError(`Snapshot changed since ingestion: ${why}`)
  const root = resolveSnapshotDir(storageDir, snapshotId)
  const manifest = await loadCheckedManifest(storageDir, snapshotId)
  const files = Object.keys(manifest.files).sort()
  // Skipped files have no content here, but the names of skipped Solidity files can end up in a coverage warning.
  const skippedSol = (manifest.skipped ?? []).filter(({ path, reason }) => path.endsWith(".sol") && reason !== "denied").map(({ path }) => path)
  // The shared ingestion leaves answers out and says so. For cards that means the wrong folder was ingested, so it is
  // refused just as `ingestCardSnapshot` refuses the repository.
  await refuseAnswers([...new Set([...files, ...skippedSol, ...answersLeftOut(manifest)])], "Snapshot or the repository behind it",
    async (file) => Buffer.from(manifest.files[file] === undefined ? "" : await readPlainFile(join(root, file)).catch(() => "")))
  const present = (await filesUnder(root)).filter(({ path }) => path !== "manifest.json")
  const link = present.find(({ symlink }) => symlink)
  if (link) throw changed(`${link.path} is a symbolic link`)
  const added = present.find(({ path }) => manifest.files[path] === undefined)
  if (added) throw changed(`${added.path} was added`)
  if (present.length !== files.length) throw changed(`${files.find((file) => !present.some(({ path }) => path === file))} is missing`)
  const contents = new Map<string, string>()
  for (let i = 0; i < files.length; i += 64) await Promise.all(files.slice(i, i + 64).map(async (file) => {
    const text = await readPlainFile(join(root, file))
    if (digestOf(text) !== manifest.files[file].digest) throw changed(`${file} was edited`)
    contents.set(file, text)
  }))
  return {
    treeDigest: manifest.treeDigest, files,
    skippedSol, gapsVerified: snapshotGapsProven(manifest),
    read: (file) => {
      const text = contents.get(file)
      if (text === undefined) throw new CardBuildError(`Not in the snapshot: ${file}`)
      return text
    },
  }
}
