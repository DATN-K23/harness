import { expect, test } from "bun:test"
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createReviewedFoundryVerification, resolveReviewedRegression, type ReviewedFoundryFixture } from "@harness/core/verification"
import { InMemorySnapshot } from "@harness/core/testing"
import { textDigest } from "../../src/util/digest"
import { assertion, files, reviewedCases, reviewedFiles, snapshotId, testFile } from "../../src/verification/reviewed-value-fixture"
import { IsolatedProfileId, requireIsolatedProfile } from "../../src/verification/isolated-profile"

const source = new InMemorySnapshot({ snapshotId, files })
const isolatedProfile = Bun.env.HARNESS_TEST_ISOLATED_PROFILE === IsolatedProfileId
const unavailable = { version: "unavailable", path: "missing-executable", digest: `sha256:${"0".repeat(64)}` }
const nativeToolchain = {
  platform: process.platform, architecture: process.arch, forge: unavailable, solc: unavailable,
}
const manifest = (
  code = testFile(), toolchain: ReviewedFoundryFixture["toolchain"] = nativeToolchain, expected = 7,
): ReviewedFoundryFixture => ({
  snapshotId, files: Object.fromEntries(Object.entries(files).map(([path, content]) => [path, textDigest(content)])),
  testDigest: textDigest(code), contract: "ReviewedTest", test: "testValue", toolchain,
  review: { fixtureId: "reviewed-value", claimId: "target-returns-expected-value", policyVersion: 1, templateVersion: "v1",
    templateFiles: ["lib/ValueSetup.sol"], assertion: assertion(expected) },
})
const input = { runId: "fixture", snapshotId, claimId: "target-returns-expected-value", testFile: testFile() }

test("verification denies unreviewed source, PoC and path overrides", async () => {
  const verifier = createReviewedFoundryVerification({ enabled: true, snapshot: source, approvedFixture: manifest() })
  expect(await verifier.runSingleShot({ ...input, testFile: testFile(9) })).toMatchObject({ outcome: "denied", telemetry: { processMs: 0 } })
  expect(await verifier.runSingleShot({ ...input, snapshotId: "unreviewed" })).toMatchObject({ outcome: "denied" })
  expect(await verifier.runSingleShot({ ...input, claimId: "different-claim" }))
    .toMatchObject({ outcome: "denied", telemetry: { processMs: 0 } })
  const stale = { ...manifest(), files: { "src/Target.sol": textDigest("modified") } }
  expect(await createReviewedFoundryVerification({ enabled: true, snapshot: source, approvedFixture: stale }).runSingleShot(input))
    .toMatchObject({ outcome: "denied", telemetry: { processMs: 0 } })
  const escape = { ...manifest(), files: { "src/../Target.sol": textDigest(files["src/Target.sol"]) } }
  expect(await createReviewedFoundryVerification({ enabled: true, snapshot: source, approvedFixture: escape }).runSingleShot(input))
    .toMatchObject({ outcome: "denied", telemetry: { processMs: 0 } })
})

test("missing toolchains and disabled verification never produce execution evidence", async () => {
  const approvedFixture = manifest()
  const verifier = createReviewedFoundryVerification({ enabled: true, snapshot: source, approvedFixture })
  expect(await verifier.runSingleShot(input)).toMatchObject({ outcome: "unavailable", trace: "", telemetry: { processMs: 0 } })
  expect(await verifier.runStateProbe({ runId: input.runId, snapshotId, probedTestFile: "" })).toMatchObject({ outcome: "unavailable", stateDeltas: [] })
  const disabled = createReviewedFoundryVerification({ enabled: false, snapshot: source, approvedFixture })
  expect(await disabled.runSingleShot(input)).toMatchObject({ outcome: "unavailable", trace: "" })
  const unapproved = createReviewedFoundryVerification({ enabled: true, snapshot: source })
  expect(await unapproved.runSingleShot(input)).toMatchObject({ outcome: "unavailable", trace: "" })
})

test.each(["forge", "solc"] as const)("a changed %s binary is refused before spawn", async (tool) => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), "harness-tool-pin-"))
  try {
    const path = join(directory, "synthetic-tool.exe")
    const executable = "#!/bin/sh\nexit 0\n"
    await writeFile(path, executable, { mode: 0o700 })
    const pinned = { path, digest: textDigest(executable), version: "synthetic-test-pin" }
    const verifier = createReviewedFoundryVerification({
      enabled: true, snapshot: source,
      approvedFixture: manifest(testFile(), {
        ...nativeToolchain, forge: pinned, solc: pinned, [tool]: { ...pinned, digest: unavailable.digest },
      }),
    })
    expect(await verifier.runSingleShot(input)).toMatchObject({ outcome: "unavailable", telemetry: { processMs: 0 } })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("a fixture pinned to a different platform remains unavailable", async () => {
  const platform = process.platform === "linux" ? "darwin" : "linux"
  const verifier = createReviewedFoundryVerification({
    enabled: true, snapshot: source, approvedFixture: manifest(testFile(), { ...nativeToolchain, platform }),
  })
  expect(await verifier.runSingleShot(input)).toMatchObject({ outcome: "unavailable", telemetry: { processMs: 0 } })
})

test("reviewed provenance covers setup dependencies, policy and assertion identity", () => {
  const fixture = manifest()
  const profile = (approvedFixture: ReviewedFoundryFixture) =>
    createReviewedFoundryVerification({ enabled: true, snapshot: source, approvedFixture }).executionProfile
  expect(profile(fixture)).toEqual(profile(manifest()))
  expect(profile({ ...fixture, review: { ...fixture.review, templateVersion: "v2" } })).not.toEqual(profile(fixture))
  expect(profile({ ...fixture, files: { ...fixture.files, "lib/ValueSetup.sol": textDigest("changed dependency") } }))
    .not.toEqual(profile(fixture))
})

test.each([
  [testFile().replace("../lib/ValueSetup.sol", "../lib/Unknown.sol"), "fixture_import"],
  [testFile().replace(assertion(), "// " + assertion()), "fixture_assertion"],
  [testFile().replace("contract ReviewedTest", "contract OtherTest"), "fixture_test"],
  [testFile().replace(assertion(), "assembly {}\n    " + assertion()), "fixture_capability"],
  [testFile().replace(assertion(), "return;\n    " + assertion()), "fixture_assertion"],
])("a reviewed digest alone does not admit an out-of-policy fixture", async (code, policyRuleId) => {
  const verifier = createReviewedFoundryVerification({ enabled: true, snapshot: source, approvedFixture: manifest(code) })
  expect(await verifier.runSingleShot({ ...input, testFile: code })).toMatchObject({
    outcome: "denied", telemetry: { processMs: 0, policyRuleId },
  })
})

test("missing recorded setup dependency is reported before process execution", async () => {
  const snapshot = new InMemorySnapshot({ snapshotId, files: { "src/Target.sol": files["src/Target.sol"] } })
  const verifier = createReviewedFoundryVerification({ enabled: true, snapshot, approvedFixture: manifest() })
  expect(await verifier.runSingleShot(input)).toMatchObject({
    outcome: "setup_failed", telemetry: { processMs: 0, policyRuleId: "fixture_dependency" },
  })
})

test("a worker profile in the reviewed manifest needs matching preflight", async () => {
  const fixture = manifest()
  const approvedFixture = { ...fixture, review: { ...fixture.review, workerProfile: IsolatedProfileId } }
  for (const worker of [undefined, { id: IsolatedProfileId, preflight: async () => { throw new Error("profile unavailable") } }]) {
    const verifier = createReviewedFoundryVerification({ enabled: true, snapshot: source, approvedFixture, worker })
    expect(await verifier.runSingleShot(input)).toMatchObject({
      outcome: "unavailable", telemetry: { processMs: 0, policyRuleId: "fixture_worker_profile" },
    })
  }
})

test("reviewed probe admission rejects a different ID, unavailable worker and the legacy code route", async () => {
  const job = resolveReviewedRegression("reviewed-value", "recorded-value")!
  const verifier = createReviewedFoundryVerification({
    enabled: true, snapshot: source, approvedFixture: job.approvedFixture, approvedProbeTestFile: job.testFile,
  })
  const { runId, snapshotId, claimId } = input
  expect(await verifier.runReviewedStateProbe!({ runId, snapshotId, claimId, probeId: "unknown" }))
    .toMatchObject({ outcome: "denied" })
  const unavailable = await verifier.runReviewedStateProbe!({ runId, snapshotId, claimId, probeId: "recorded-value" })
  expect(unavailable).toMatchObject({ outcome: "unavailable", telemetry: { processMs: 0 } })
  expect(unavailable.evidence).toBeUndefined()
  expect(await verifier.runSingleShot({ ...input, testFile: job.testFile })).toMatchObject({ outcome: "unavailable" })
  expect(await verifier.runStateProbe({ runId, snapshotId, probedTestFile: job.testFile }))
    .toMatchObject({ outcome: "unavailable", stateDeltas: [] })
})

const forgePath = Bun.env.HARNESS_TEST_FORGE
const forgeDigest = Bun.env.HARNESS_TEST_FORGE_SHA256
const solcPath = Bun.env.HARNESS_TEST_SOLC
const solcDigest = Bun.env.HARNESS_TEST_SOLC_SHA256
const toolchain = async () => {
  if (Bun.env.HARNESS_TEST_ISOLATED_PROFILE) expect(isolatedProfile).toBe(true)
  return {
    platform: process.platform, architecture: process.arch,
    forge: { version: "1.5.1", path: await realpath(forgePath!), digest: forgeDigest! },
    solc: { version: Bun.env.HARNESS_TEST_SOLC_VERSION ?? "0.8.30", path: await realpath(solcPath!), digest: solcDigest! },
  }
}

const createNativeVerifier = (fixture: ReviewedFoundryFixture) =>
  createReviewedFoundryVerification({
    enabled: true, snapshot: source,
    approvedFixture: isolatedProfile ? { ...fixture, review: { ...fixture.review, workerProfile: IsolatedProfileId } } : fixture,
    ...(isolatedProfile ? { worker: { id: IsolatedProfileId, preflight: requireIsolatedProfile } } : {}),
  })

const approvedManifest = (fixture: typeof reviewedCases[number], pinned: ReviewedFoundryFixture["toolchain"]) => {
  const base = manifest(fixture.code, pinned, fixture.expected)
  return { ...base, files: reviewedFiles, testDigest: fixture.digest, review: { ...base.review, fixtureId: fixture.id } }
}

test.skipIf(!forgePath || !forgeDigest || !solcPath || !solcDigest)("runs pinned native Forge success and assertion failure", async () => {
  const pinned = await toolchain()
  const [positive, negative] = reviewedCases
  const verification = createNativeVerifier(approvedManifest(positive, pinned))
  const pass = await verification.runSingleShot({ ...input, testFile: positive.code })
  expect(pass).toMatchObject({ outcome: "passed", exitCode: 0, telemetry: { permissionDecision: "allowed" } })
  expect(pass.evidence).toMatchObject({
    version: 1, source: "reviewed_foundry", fixtureId: positive.id, claimId: input.claimId,
    snapshotId, suite: "ReviewedTest", test: "testValue", outcome: "passed",
  })
  expect(pass.trace).not.toContain(forgePath!)
  const failure = await createNativeVerifier(approvedManifest(negative, pinned)).runSingleShot({ ...input, testFile: negative.code })
  expect(failure).toMatchObject({ outcome: "assertion_failed", telemetry: { permissionDecision: "allowed" } })
  expect(failure.evidence).toMatchObject({ fixtureId: negative.id, outcome: "assertion_failed", claimId: input.claimId })
  expect(failure.trace).not.toContain("fixture value mismatch")
  expect(await verification.runSingleShot({ ...input, testFile: positive.code + "\n" }))
    .toMatchObject({ outcome: "denied", trace: "", telemetry: { processMs: 0 } })
  if (isolatedProfile) console.log(JSON.stringify({
    profile: verification.executionProfile, success: pass.outcome, failure: failure.outcome,
  }))
}, 60_000)

test.skipIf(Bun.env.HARNESS_TEST_NATIVE_BENCHMARK !== "1")("measures first invocation and ten subsequent reviewed fixtures", async () => {
  const [fixture] = reviewedCases
  const approvedFixture = approvedManifest(fixture, await toolchain())
  const verification = createNativeVerifier(approvedFixture)
  const samples = []
  for (let i = 0; i < 11; i++) {
    const result = await verification.runSingleShot({ ...input, testFile: fixture.code })
    expect(result.outcome).toBe("passed")
    samples.push(result.telemetry)
  }
  console.log(JSON.stringify({ benchmark: "reviewed-foundry", profile: verification.executionProfile, samples }))
}, 60_000)
