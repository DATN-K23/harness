import { IsolatedProfileId, requireIsolatedProfile } from "./isolated-profile"
import { assertion, files, reviewedCases, reviewedFiles, snapshotId } from "./reviewed-value-fixture"
import type { ReviewedFoundryFixture } from "./foundry-fixture"

/** The only regression fixture exposed to the internal CLI. Paths and digests are part of its reviewed release. */
export const resolveReviewedRegression = (id: string) => {
  const [fixture] = reviewedCases
  if (id !== fixture.id) return undefined
  const approvedFixture: ReviewedFoundryFixture = {
    snapshotId,
    files: reviewedFiles,
    testDigest: fixture.digest,
    contract: "ReviewedTest",
    test: "testValue",
    review: {
      fixtureId: fixture.id, claimId: "target-returns-expected-value",
      policyVersion: 1, templateVersion: "v1", templateFiles: ["lib/ValueSetup.sol"],
      assertion: assertion(fixture.expected), workerProfile: IsolatedProfileId,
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
    files: { ...files }, approvedFixture, testFile: fixture.code,
    worker: { id: IsolatedProfileId, preflight: requireIsolatedProfile },
  }
}
