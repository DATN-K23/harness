/**
 * Offline survey of report PoCs, no model calls: for every valid report with one test PoC in a contest dataset,
 * detect the test harness, run the anti-cheat rules and, with --run, Forge. Prints one JSON line per PoC.
 *
 *   bun run --cwd packages/core poc:survey -- <contest-dataset> <snapshot-store> [--run] [--only <slug-part>]
 */
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { indexReportPoc } from "../ingestion/report-poc-artifact"
import { DiskSourceSnapshot, SnapshotManager } from "../source"
import { checkReportPoc, createContestPocVerification, pinnedSolcVersions, resolveContestToolchain } from "./contest-poc"
import { detectPocHarness, hintedPaths } from "./contest-detect"

const [dataset, store, ...flags] = process.argv.slice(2)
if (!dataset || !store) throw new Error("usage: poc-harness-survey <contest-dataset> <snapshot-store> [--run] [--only <slug-part>]")
const run = flags.includes("--run")
const only = flags.includes("--only") ? flags[flags.indexOf("--only") + 1] : undefined

for (const slug of readdirSync(dataset).filter((name) => /^20\d\d-/.test(name)).sort()) {
  if (only && !slug.includes(only)) continue
  const src = join(dataset, slug, "src")
  const reports = join(dataset, slug, "finding/valid/report")
  if (!existsSync(src) || !existsSync(reports)) continue
  const { manifest } = await SnapshotManager.ingestRepository({ sourceDir: src, storageDir: store, snapshotId: slug })
  const snapshot = new DiskSourceSnapshot({ storageDir: store, snapshotId: slug, manifest })
  for (const name of readdirSync(reports).filter((file) => file.endsWith(".md")).sort()) {
    const report = await Bun.file(join(reports, name)).text()
    const { pocCode } = indexReportPoc(report, { findingId: "survey", snapshotId: slug, targetContract: "survey", targetFunction: "survey" })
    if (!pocCode) continue
    const row: Record<string, unknown> = { slug, finding: name.replace(/\.md$/, "") }
    const hint = hintedPaths(report)[0]
    const detected = await detectPocHarness({
      snapshot, snapshotId: slug, treeDigest: manifest.treeDigest, poc: pocCode, report, pinnedSolc: pinnedSolcVersions(),
    })
    if (detected.kind === "none") {
      console.log(JSON.stringify({ ...row, detect: detected.reason }))
      continue
    }
    const entry = detected.entry
    Object.assign(row, { detect: "ok", root: entry.foundryRoot, file: entry.base!.file, contract: entry.base!.contract, solc: entry.solc })
    if (hint) row.hintMatch = hint.toLowerCase().endsWith(entry.base!.file.toLowerCase()) || entry.base!.file.toLowerCase().endsWith(hint.toLowerCase())
    row.antiCheat = checkReportPoc(pocCode).kind
    if (run && row.antiCheat === "ok") {
      const toolchain = resolveContestToolchain(entry.solc!)
      if (!toolchain) row.forge = "no_toolchain"
      else {
        const { sanitizer, verification } = createContestPocVerification({
          snapshot, snapshotId: slug, entry, toolchain, forbiddenRoots: [], harnessSource: "detected",
        })
        const sanitized = await sanitizer.sanitize({ runId: "survey", snapshotId: slug, pocCode })
        if (sanitized.kind !== "ok") row.forge = `sanitizer_${sanitized.kind}`
        else {
          const result = await verification.runSingleShot({ runId: "survey", snapshotId: slug, testFile: sanitized.stitchedTestFile })
          row.forge = result.outcome
          if (result.outcome === "setup_failed") row.why = result.trace.split(": setup_failed.")[1]?.trim().slice(0, 300)
        }
      }
    }
    console.log(JSON.stringify(row))
  }
}
