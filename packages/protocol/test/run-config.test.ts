import { describe, expect, test } from "bun:test"
import {
  canonicalize,
  DefaultMaxProbeRuns,
  DefaultRetryConfig,
  ResolvedFlagNames,
  RunConfigSnapshotSchema,
  Sha256DigestSchema,
  type RunConfigSnapshot,
} from "../src/run-config"
import { digest, snapshot } from "./fixtures"

const oracle = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([left], [right]) => (left < right ? -1 : 1)))
      : inner,
  )

const reversed = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(reversed)
  if (value === null || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, inner]) => [key, reversed(inner)]),
  )
}

const withObsMasking = (base: RunConfigSnapshot, enabled: boolean): RunConfigSnapshot => ({
  ...base,
  flags: { ...base.flags, enableObsMasking: enabled },
  contextPolicy: { ...base.contextPolicy, flags: { ...base.contextPolicy.flags, enableObsMasking: enabled } },
})

describe("canonicalize", () => {
  test("sorts object keys at every depth and keeps array order", () => {
    expect(canonicalize({ b: 1, a: { d: [3, 2, 1], c: "x" } })).toBe('{"a":{"c":"x","d":[3,2,1]},"b":1}')
  })

  test("omits undefined properties like JSON and escapes strings", () => {
    expect(canonicalize({ a: undefined, b: 'q"\n', c: null })).toBe('{"b":"q\\"\\n","c":null}')
  })

  test("agrees with an independent sorted-key JSON oracle", () => {
    const value = snapshot()
    expect(canonicalize(value)).toBe(oracle(value))
  })

  test("refuses values that have no stable JSON form", () => {
    expect(() => canonicalize(Number.NaN)).toThrow(TypeError)
    expect(() => canonicalize({ a: Infinity })).toThrow(TypeError)
    expect(() => canonicalize({ a: () => 1 })).toThrow(TypeError)
    expect(() => canonicalize(undefined)).toThrow(TypeError)
    expect(() => canonicalize({ a: 10n })).toThrow(TypeError)
  })
})

describe("run configuration snapshot", () => {
  test("binds the enabled reviewed fixture to the profile test digest", () => {
    const reviewedFixture = { fixtureId: "reviewed-value", claimId: "value-is-seven", snapshotId: "snap-1", inputDigest: digest("1") }
    const value = {
      ...snapshot(), reviewedFixture, enablePocExecution: true,
      localExecution: { version: 1, backend: "host", platform: "linux", architecture: "arm64",
        testDigest: reviewedFixture.inputDigest, toolchainDigest: digest("2"), policyDigest: digest("3"),
        snapshotDigest: digest("4"), timeoutMs: 1000, maxOutputBytes: 1024 },
    }
    expect(RunConfigSnapshotSchema.safeParse(value).success).toBe(true)
    expect(RunConfigSnapshotSchema.safeParse({ ...value, reviewedFixture: { ...reviewedFixture, inputDigest: digest("5") } }).success)
      .toBe(false)
  })

  test("equal configuration in a different key order canonicalizes identically", () => {
    const base = snapshot()
    expect(canonicalize(reversed(base))).toBe(canonicalize(base))
    expect(Object.keys(reversed(base) as object)).not.toEqual(Object.keys(base))
  })

  test("a changed flag changes the canonical form", () => {
    const base = snapshot()
    expect(canonicalize(withObsMasking(base, false))).not.toBe(canonicalize(base))
  })

  test("a changed TV1-only flag changes the canonical form", () => {
    const base = snapshot()
    const changed = { ...base, flags: { ...base.flags, enableInfraRetry: false } }
    expect(canonicalize(changed)).not.toBe(canonicalize(base))
  })

  test("parses a complete snapshot", () => {
    expect(RunConfigSnapshotSchema.safeParse(snapshot()).success).toBe(true)
  })

  test("rejects a snapshot missing a required part", () => {
    const { retry: _omitted, ...rest } = snapshot()
    expect(RunConfigSnapshotSchema.safeParse(rest).success).toBe(false)
  })

  test("rejects flags that disagree with the context policy flags", () => {
    const base = snapshot()
    const result = RunConfigSnapshotSchema.safeParse({ ...base, flags: { ...base.flags, enableObsMasking: false } })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0].path).toEqual(["flags", "enableObsMasking"])
  })

  test("rejects malformed digests", () => {
    expect(RunConfigSnapshotSchema.safeParse({ ...snapshot(), systemPromptDigest: "abc" }).success).toBe(false)
    expect(Sha256DigestSchema.safeParse(digest("f")).success).toBe(true)
    expect(Sha256DigestSchema.safeParse(digest("F")).success).toBe(false)
  })
  test("snapshot without maxToolCalls produces identical canonical form to explicit undefined", () => {
    const base = snapshot()
    expect(base.budget.maxToolCalls).toBeUndefined()
    const canonicalBefore = canonicalize(base)
    const withExplicitUndefined = {
      ...base,
      budget: { ...base.budget, maxToolCalls: undefined },
    }
    expect(canonicalize(withExplicitUndefined)).toBe(canonicalBefore)

    // With explicit maxToolCalls, canonical form changes predictably
    const withCap = {
      ...base,
      budget: { ...base.budget, maxToolCalls: 20 },
    }
    expect(canonicalize(withCap)).not.toBe(canonicalBefore)
    expect(RunConfigSnapshotSchema.safeParse(withCap).success).toBe(true)
  })
})

describe("resolved flags and defaults", () => {
  test("lists the six TV2 flags and the five TV1 flags", () => {
    expect<string[]>([...ResolvedFlagNames].sort()).toEqual(
      [
        "enableToolTruncation",
        "enableObsMasking",
        "enableSupersedeReads",
        "enableDropEmpty",
        "enableLlmCompaction",
        "enableSessionNote",
        "enableSchemaRepair",
        "enableMaxStepsForcing",
        "enableNoProgressDetection",
        "enableInfraRetry",
        "enableParallelToolDispatch",
      ].sort(),
    )
    expect(Object.keys(snapshot().flags).sort()).toEqual([...ResolvedFlagNames].sort())
  })

  test("retry defaults follow the design document", () => {
    expect(DefaultRetryConfig).toEqual({
      maxRetries: 5,
      maxTimeoutRetries: 3,
      baseDelayMs: 2000,
      maxDelayMs: 10000,
      jitterMs: 1000,
      retryableStatuses: [429, 500, 503],
    })
    expect(DefaultMaxProbeRuns).toBe(2)
  })
})

describe("host execution harness record", () => {
  const host = {
    version: 1, backend: "host", platform: "linux", architecture: "x64", policyDigest: digest("a"), toolchainDigest: digest("b"),
    snapshotDigest: digest("c"), testDigest: digest("d"), timeoutMs: 1, maxOutputBytes: 1,
  }
  test("keeps the detected harness and rejects an unknown source or field", async () => {
    const { LocalExecutionProfileSchema } = await import("../src/run-config")
    const harness = { source: "detected", detectorVersion: 1, foundryRoot: "", solc: "0.8.19", file: "test/A.t.sol", contract: "ATest" }
    expect(LocalExecutionProfileSchema.parse({ ...host, harness })).toMatchObject({ harness })
    expect(LocalExecutionProfileSchema.safeParse({ ...host, harness: { ...harness, source: "model" } }).success).toBe(false)
    expect(LocalExecutionProfileSchema.safeParse({ ...host, harness: { ...harness, extra: 1 } }).success).toBe(false)
  })
})

describe("continueAfterPocFailure", () => {
  test("old snapshots without the flag read as stopping on a failed PoC", () => {
    const { continueAfterPocFailure: _omitted, ...legacy } = RunConfigSnapshotSchema.parse(snapshot()) as RunConfigSnapshot
    expect(RunConfigSnapshotSchema.parse(legacy).continueAfterPocFailure).toBe(false)
    expect(RunConfigSnapshotSchema.parse({ ...legacy, continueAfterPocFailure: true }).continueAfterPocFailure).toBe(true)
  })
})

describe("bareNameTargets", () => {
  test("old snapshots read as off and each mode changes the config", () => {
    const { bareNameTargets: _omitted, ...legacy } = RunConfigSnapshotSchema.parse(snapshot()) as RunConfigSnapshot
    expect(RunConfigSnapshotSchema.parse(legacy).bareNameTargets).toBe("off")
    const digests = (["off", "fallback", "first"] as const).map((mode) => JSON.stringify(canonicalize(RunConfigSnapshotSchema.parse({ ...legacy, bareNameTargets: mode }))))
    expect(new Set(digests).size).toBe(3)
    expect(RunConfigSnapshotSchema.safeParse({ ...legacy, bareNameTargets: "always" }).success).toBe(false)
  })
})

describe("trustCheck, impactCheck, trustUnclearBlocksValid, intentCheck and missingFunctionClaims", () => {
  test("old snapshots read as off, each value changes the config and only off/on parse", () => {
    const { trustCheck: _t, impactCheck: _i, trustUnclearBlocksValid: _u, intentCheck: _n, missingFunctionClaims: _m, readEndLineWindow: _r, noProgressForcesAnswer: _p, ...legacy } =
      RunConfigSnapshotSchema.parse(snapshot()) as RunConfigSnapshot
    const parsed = RunConfigSnapshotSchema.parse(legacy)
    expect([parsed.trustCheck, parsed.impactCheck, parsed.trustUnclearBlocksValid, parsed.intentCheck, parsed.missingFunctionClaims, parsed.readEndLineWindow, parsed.noProgressForcesAnswer]).toEqual(["off", "off", "off", "off", "off", "off", "off"])
    for (const field of ["trustCheck", "impactCheck", "trustUnclearBlocksValid", "intentCheck", "missingFunctionClaims", "readEndLineWindow", "noProgressForcesAnswer"] as const) {
      const digests = (["off", "on"] as const).map((mode) => JSON.stringify(canonicalize(RunConfigSnapshotSchema.parse({ ...legacy, [field]: mode }))))
      expect(new Set(digests).size).toBe(2)
      expect(RunConfigSnapshotSchema.safeParse({ ...legacy, [field]: true }).success).toBe(false)
    }
  })
})
