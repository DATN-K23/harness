import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { RuntimeEvidenceSchema, type LocalExecutionProfile, type SourceSnapshotPort, type StateMeasurement, type VerificationTelemetry } from "@harness/protocol"
import { createLocalExecution, isStagedPath, type PinnedExecutable } from "../execution"
import { isDeniedSourceFile } from "../source/source-snapshot"
import { digestOf, textDigest } from "../util/digest"
import { createTimeoutSignal } from "../util/timeout-signal"
import type { ReviewedProbeDefinition, VerificationPort, VerificationResult } from "./contracts"
import { classifyFoundryResult } from "./foundry-result"
import { unavailableVerification } from "./unavailable-verification"
import { checkReviewedFixture, reviewedAssertionReason, ReviewedFixturePolicyVersion } from "./reviewed-fixture-policy"

const TestPath = "test/HarnessFixture.t.sol"
const TimeoutMs = 65_000
const MaxOutputBytes = 16_384
const BuildConfig = `[profile.default]
src = "src"
test = "test"
libs = ["lib"]
out = "out"
cache = false
ffi = false
offline = true
auto_detect_solc = false
auto_detect_remappings = false
fs_permissions = []
`

const forgeArgs = (root: string, compiler: string, contract: string, test: string, measureState: boolean) =>
  ["test", "--root", root, "--offline", "--use", compiler, "--json",
    ...(measureState ? ["-vv"] : []),
    "--match-path", TestPath, "--match-contract", `^${contract}$`, "--match-test", `^${test}\\(\\)$`]

interface VersionedExecutable extends PinnedExecutable { readonly version: string }

export interface ReviewedFoundryFixture {
  readonly snapshotId: string
  readonly review: {
    readonly fixtureId: string
    readonly claimId: string
    readonly policyVersion: number
    readonly templateVersion: string
    readonly workerProfile?: string
    readonly templateFiles: readonly string[]
    /** Exact assertion the maintainer reviewed inside the selected test. */
    readonly assertion: string
    readonly probe?: ReviewedProbeDefinition
  }
  /** Path to digest of the canonical projection (snapshot lines joined by LF). */
  readonly files: Readonly<Record<string, string>>
  readonly testDigest: string
  readonly contract: string
  readonly test: string
  readonly toolchain: {
    readonly platform: string
    readonly architecture: string
    readonly forge: VersionedExecutable
    readonly solc: VersionedExecutable
  }
}

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/
const isDigest = (value: string) => /^sha256:[0-9a-f]{64}$/.test(value)
const isSnapshotPath = (path: string) =>
  /^(src|lib)\/.+\.sol$/.test(path) && isStagedPath(path) && !isDeniedSourceFile(path)

/** For explicit internal composition with a maintainer-owned manifest and no scorer dependency. */
export const createReviewedFoundryVerification = (options: {
  enabled: boolean
  snapshot: SourceSnapshotPort
  approvedFixture?: ReviewedFoundryFixture
  /** Test bytes supplied by the trusted catalog for the selected probe. */
  approvedProbeTestFile?: string
  worker?: { id: string; preflight: (signal: AbortSignal) => Promise<void> }
}): VerificationPort => {
  if (!options.enabled || !options.approvedFixture) return unavailableVerification

  const snapshot = options.snapshot
  const approved = structuredClone(options.approvedFixture)
  const entries = Object.entries(approved.files)
  const inventory = new Set([TestPath, ...entries.map(([path]) => path)])
  const { review } = approved
  const probe = review?.probe
  const probeTestFile = options.approvedProbeTestFile
  const { forge, solc, platform, architecture } = approved.toolchain
  const validManifest = isDigest(approved.testDigest) &&
    Boolean(review?.fixtureId && review.claimId && review.templateVersion && review.assertion) &&
    review.policyVersion === ReviewedFixturePolicyVersion &&
    (!probe || (Boolean(review.workerProfile) && typeof probeTestFile === "string" &&
      /^[A-Za-z0-9_-]{1,128}$/.test(probe.id) &&
      /^[A-Za-z0-9_-]{1,128}$/.test(probe.beforeLog) && /^[A-Za-z0-9_-]{1,128}$/.test(probe.afterLog) &&
      probe.beforeLog !== probe.afterLog)) &&
    review.templateFiles.length > 0 && review.templateFiles.every((path) => Object.hasOwn(approved.files, path)) &&
    identifier.test(approved.contract) && /^test[A-Za-z0-9_]+$/.test(approved.test) &&
    isDigest(forge.digest) && isDigest(solc.digest) && Boolean(forge.version && solc.version) &&
    entries.every(([path, digest]) => isSnapshotPath(path) && isDigest(digest)) &&
    new Set(entries.map(([path]) => path.toLowerCase())).size === entries.length

  const executionProfile: Extract<LocalExecutionProfile, { backend: "host" }> = Object.freeze({
    version: 1, backend: "host", platform, architecture,
    policyDigest: digestOf({
      version: ReviewedFixturePolicyVersion, review: review ?? null, snapshotId: approved.snapshotId,
      template: review?.templateFiles.map((path) => [path, approved.files[path] ?? null]) ?? [],
      config: BuildConfig, args: forgeArgs("<workspace>", "<compiler>", approved.contract, approved.test, probe !== undefined),
    }),
    toolchainDigest: digestOf({ platform, architecture, forge: [forge.version, forge.digest], solc: [solc.version, solc.digest] }),
    snapshotDigest: digestOf(approved.files), testDigest: approved.testDigest,
    timeoutMs: TimeoutMs, maxOutputBytes: MaxOutputBytes,
  })

  const profileDigest = digestOf(executionProfile)
  const evidenceIdentity = {
    version: 1 as const, source: "reviewed_foundry" as const, profileDigest,
    fixtureId: review?.fixtureId, claimId: review?.claimId, snapshotId: approved.snapshotId,
    suite: approved.contract, test: approved.test,
  }
  const canBindEvidence = RuntimeEvidenceSchema.safeParse({ ...evidenceIdentity, outcome: "passed" }).success

  const execute: VerificationPort["runSingleShot"] = async (input, signal) => {
    const start = performance.now()
    let preparationMs = 0
    let processMs = 0
    let cleanupMs = 0
    let outputBytes = 0
    let maxRssBytes: number | undefined
    let permissionDecision: VerificationTelemetry["permissionDecision"] = "not_evaluated"
    let policyFinding: { ruleId: string; line?: number } | undefined
    let evidenceReason: VerificationTelemetry["evidenceReason"]
    let stateMeasurement: StateMeasurement | undefined
    const result = (outcome: VerificationResult["outcome"], exitCode = -1): VerificationResult => {
      const durationMs = performance.now() - start
      const evidence = outcome === "passed" || outcome === "assertion_failed"
        ? RuntimeEvidenceSchema.parse({ ...evidenceIdentity, outcome,
          ...(outcome === "passed" && stateMeasurement ? { stateMeasurement } : {}),
        })
        : undefined
      return {
        outcome, exitCode, durationMs,
        ...(evidence === undefined ? {} : { evidence }),
        trace: outcome === "passed" || outcome === "assertion_failed"
          ? `Foundry fixture ${approved.contract}.${approved.test}: ${outcome}. Evidence profile ${profileDigest}.`
          : "",
        telemetry: {
          outcome, permissionDecision, outputBytes,
          preparationMs: preparationMs || (processMs === 0 && cleanupMs === 0 ? durationMs : 0),
          processMs, cleanupMs, totalMs: durationMs,
          ...(evidenceReason === undefined ? {} : { evidenceReason }),
          ...(maxRssBytes === undefined ? {} : { maxRssBytes }),
          ...(policyFinding === undefined ? {} : { policyRuleId: policyFinding.ruleId, policyLine: policyFinding.line }),
        },
      }
    }
    if (signal?.aborted) return result("cancelled")
    const { snapshotId, testFile } = input
    if (!validManifest || !canBindEvidence || snapshotId !== approved.snapshotId || input.claimId !== review.claimId ||
        textDigest(testFile) !== approved.testDigest) {
      permissionDecision = "denied"
      return result("denied")
    }
    if (platform !== process.platform || architecture !== process.arch) {
      permissionDecision = "unavailable"
      return result("unavailable")
    }
    policyFinding = checkReviewedFixture({
      code: testFile, path: TestPath, files: inventory,
      test: { contract: approved.contract, name: approved.test, assertion: review.assertion },
    })
    if (policyFinding !== undefined) {
      permissionDecision = "denied"
      return result("denied")
    }

    const deadline = createTimeoutSignal(TimeoutMs)
    const abort = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal
    if (review.workerProfile !== undefined) {
      try {
        if (options.worker?.id !== review.workerProfile) throw new Error("Fixture worker profile mismatch")
        await options.worker.preflight(abort)
        abort.throwIfAborted()
      } catch {
        deadline.dispose()
        permissionDecision = "unavailable"
        policyFinding = { ruleId: "fixture_worker_profile" }
        return result(signal?.aborted ? "cancelled" : deadline.signal.aborted ? "timed_out" : "unavailable")
      }
    }
    let cwd: string | undefined
    let cleanupConfirmed = true
    let outcome: VerificationResult["outcome"] = "setup_failed"
    let exitCode = -1
    try {
      cwd = await mkdtemp(join(await realpath(tmpdir()), "harness-fixture-"))
      const root = cwd
      const stage = async (path: string, contents: string) => {
        abort.throwIfAborted()
        const target = join(root, path)
        await mkdir(dirname(target), { recursive: true })
        await writeFile(target, contents, { flag: "wx", signal: abort })
      }
      for (const dir of ["home", "tmp", "src"]) await mkdir(join(root, dir))
      for (const [path, digest] of entries) {
        const read = (endLine: number) => snapshot.readLines({ snapshotId, path, startLine: 1, endLine }, abort)
        const first = await read(Number.MAX_SAFE_INTEGER)
        const content = first.kind === "out_of_range" && first.lineCount > 0 ? await read(first.lineCount) : first
        if (content.kind !== "ok") {
          policyFinding = { ruleId: "fixture_dependency" }
          throw new Error("fixture input unavailable")
        }
        const projected = content.lines.join("\n")
        if (textDigest(projected) !== digest) {
          permissionDecision = "denied"
          throw new Error("fixture input changed")
        }
        policyFinding = checkReviewedFixture({ code: projected, path, files: inventory })
        if (policyFinding !== undefined) {
          permissionDecision = "denied"
          throw new Error("fixture dependency is outside the reviewed policy")
        }
        await stage(path, projected)
      }
      await stage(TestPath, testFile)
      await stage("foundry.toml", BuildConfig)
      const args = forgeArgs(root, solc.path, approved.contract, approved.test, probe !== undefined)
      const execution = createLocalExecution({
        executable: forge, tools: [solc], workspace: root, args,
        files: [...entries.map(([path]) => path), TestPath, "foundry.toml", "home", "tmp", "src"],
      })
      const remaining = Math.floor(TimeoutMs - (performance.now() - start))
      if (remaining < 1) throw new DOMException("Fixture deadline exhausted", "TimeoutError")
      preparationMs = performance.now() - start
      const ran = await execution.run({ executable: forge.path, cwd: root, args, timeoutMs: remaining, maxOutputBytes: MaxOutputBytes }, abort)
      preparationMs += Math.max(0, ran.durationMs - ran.processMs)
      processMs = ran.processMs
      cleanupConfirmed = ran.cleanupConfirmed
      outputBytes = ran.outputBytes
      maxRssBytes = ran.maxRssBytes
      exitCode = ran.exitCode ?? -1
      permissionDecision = ran.outcome === "denied" || ran.outcome === "unavailable" ? ran.outcome
        : ran.processMs > 0 ? "allowed" : "not_evaluated"
      if (ran.outcome === "exited") {
        const result = classifyFoundryResult(
          ran.stdout, exitCode, `${TestPath}:${approved.contract}`, `${approved.test}()`,
          reviewedAssertionReason(review.assertion), probe,
        )
        outcome = result.outcome
        if (result.outcome === "setup_failed") evidenceReason = result.evidenceReason
        else stateMeasurement = result.stateMeasurement
      } else {
        outcome = ran.outcome === "cancelled" && deadline.signal.aborted && !signal?.aborted ? "timed_out" : ran.outcome
      }
    } catch (error) {
      outcome = signal?.aborted ? "cancelled" : deadline.signal.aborted || (error instanceof DOMException && error.name === "TimeoutError")
        ? "timed_out" : permissionDecision === "denied" ? "denied" : "setup_failed"
    } finally {
      deadline.dispose()
      if (preparationMs === 0) preparationMs = performance.now() - start
      if (cwd !== undefined && cleanupConfirmed) {
        const cleanupStart = performance.now()
        try { await rm(cwd, { recursive: true, force: true }) } catch { outcome = "infrastructure_failed" }
        cleanupMs = performance.now() - cleanupStart
      }
    }
    return result(outcome, exitCode)
  }
  return {
    executionProfile,
    runSingleShot: probe ? unavailableVerification.runSingleShot : execute,
    runStateProbe: unavailableVerification.runStateProbe,
    ...(probe && typeof probeTestFile === "string" ? {
      async runReviewedStateProbe(input, signal) {
        if (input.probeId !== probe.id) return { outcome: "denied", exitCode: -1, trace: "", durationMs: 0 }
        return execute({ ...input, testFile: probeTestFile }, signal)
      },
    } : {}),
  }
}
