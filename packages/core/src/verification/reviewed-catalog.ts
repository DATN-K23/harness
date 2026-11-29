import { IsolatedProfileId, requireIsolatedProfile } from "./isolated-profile"
import { assertion, files, reviewedCases, reviewedFiles, reviewedValueProbe, snapshotId } from "./reviewed-value-fixture"
import type { ReviewedFoundryFixture } from "./foundry-fixture"

/** The only regression fixture exposed to the internal CLI. Paths and digests are part of its reviewed release. */
export const resolveReviewedRegression = (id: string, probeId?: string) => {
  const [fixture] = reviewedCases
  if (id !== fixture.id || (probeId !== undefined && probeId !== reviewedValueProbe.definition.id)) return undefined
  const probe = probeId === undefined ? undefined : reviewedValueProbe
  const selected = probe ?? fixture
  const approvedFixture: ReviewedFoundryFixture = {
    snapshotId,
    files: reviewedFiles,
    testDigest: selected.digest,
    contract: probe?.suite ?? "ReviewedTest",
    test: probe?.test ?? "testValue",
    review: {
      fixtureId: fixture.id, claimId: "target-returns-expected-value",
      policyVersion: 1, templateVersion: probe ? "state-v1" : "v1", templateFiles: ["lib/ValueSetup.sol"],
      assertion: probe?.assertion ?? assertion(fixture.expected), workerProfile: IsolatedProfileId,
      ...(probe ? { probe: probe.definition } : {}),
    },
    toolchain: {
      platform: "linux", architecture: "arm64",
      forge: { version: "1.5.1", path: "/usr/local/lib/harness-fixture/forge",
        digest: "sha256:c191fb1a821ae080f999cd75d981b3c884356b3d16835ff1ec9f69c9d5b83918" },
      solc: { version: "0.8.31", path: "/usr/local/lib/harness-fixture/solc",
        digest: "sha256:acf358d82da7db033debb2f4db11e1c9cfcb02b0cb5b5ddbb9635ad817b41bdd" },
    },
  }
  return {
    files: { ...files }, approvedFixture, testFile: selected.code,
    finding: {
      findingId: approvedFixture.review.claimId,
      reportMarkdown: "Target: Target.value\nRoot cause: suspected regression in the returned constant\nImpact: the reviewed fixture could record an unexpected value",
    },
    profileId: "reviewed-fixture",
    worker: { id: IsolatedProfileId, preflight: requireIsolatedProfile },
  }
}
