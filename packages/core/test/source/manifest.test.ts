import { describe, expect, it } from "bun:test"
import { parseManifest, serializeManifest, type SnapshotManifest } from "../../src/source/manifest"

describe("manifest serialization & schema parsing", () => {
  const validManifest: SnapshotManifest = {
    snapshotId: "snap_12345",
    createdAt: "2026-10-17T06:00:00.000Z",
    treeDigest: "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    files: {
      "src/Contract.sol": {
        digest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
        lineCount: 42,
        byteSize: 1024,
      },
      "README.md": {
        digest: "sha256:2222222222222222222222222222222222222222222222222222222222222222",
        lineCount: 10,
        byteSize: 250,
      },
    },
  }

  it("serializes deterministically and parses successfully", () => {
    const serialized = serializeManifest(validManifest)
    const parsed = parseManifest(serialized)
    expect(parsed).toEqual(validManifest)
  })

  it("serializes skipped paths and warnings while retaining the old manifest shape", () => {
    const withPolicyMetadata: SnapshotManifest = {
      ...validManifest,
      skipped: [{ path: "contracts/.ENV", reason: "denied" }],
      warnings: [{ path: "src/docs/report.md", reason: "report_like_name" }],
    }
    expect(parseManifest(serializeManifest(withPolicyMetadata))).toEqual(withPolicyMetadata)
    expect(parseManifest(serializeManifest(validManifest))).toEqual(validManifest)
  })

  it("round-trips the docs list and rejects docs that are not snapshot files", () => {
    const withDocs: SnapshotManifest = { ...validManifest, docs: ["README.md"] }
    expect(parseManifest(serializeManifest(withDocs))).toEqual(withDocs)
    expect(() => parseManifest(JSON.stringify({ ...validManifest, docs: ["docs/missing.md"] }))).toThrow("Invalid docs")
    expect(() => parseManifest(JSON.stringify({ ...validManifest, docs: "README.md" }))).toThrow("Invalid docs")
  })

  it("rejects invalid digest formats", () => {
    const invalid = {
      ...validManifest,
      treeDigest: "invalid_hash",
    }
    expect(() => parseManifest(JSON.stringify(invalid))).toThrow()
  })
})
