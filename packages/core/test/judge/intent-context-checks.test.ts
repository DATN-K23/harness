import { describe, expect, test } from "bun:test"
import { JudgeVerdictSchema } from "@harness/protocol"
import {
  decideConsensus,
  directionPrompt,
  parseBackwardResult,
  parseForwardResult,
  readVerificationState,
  resultNote,
  verificationChecksOf,
  verificationPromptDigest,
  type BackwardResult,
  type ForwardResult,
} from "../../src/judge/bidirectional-verifier"
import { readCitedSpans } from "../../src/judge/evidence-references"
import { submitVerificationTool } from "../../src/judge/structured-output"
import { composeIntentVerdict } from "../../src/judge/verdict-policy"
import { resolveMissingFunction } from "../../src/ingestion/target-resolver"
import { loadPrompt } from "../../src/prompts/index"
import { InMemorySnapshot } from "../../src/source/in-memory-snapshot"
import { ProductionSecurityFilter } from "../../src/security-filter"

const off = verificationChecksOf({})
const trust = verificationChecksOf({ trustCheck: "on" })
const unclear = verificationChecksOf({ trustCheck: "on", trustUnclearBlocksValid: "on" })
const intent = verificationChecksOf({ intentCheck: "on" })

const fwd = (extra: Partial<ForwardResult> = {}): ForwardResult => ({ reachability: "reachable", ...extra })
const bwd = (extra: Partial<BackwardResult> = {}): BackwardResult => ({ reconstruction: "reconstructed", ...extra })

describe("new checks off: exactly as before", () => {
  test("prompts, digest and submission tool unchanged; trust alone stays v3", () => {
    for (const direction of ["forward", "backward"] as const) {
      expect(directionPrompt(direction, off)).toBe(directionPrompt(direction))
      expect(submitVerificationTool(direction, off)).toEqual(submitVerificationTool(direction))
      expect(directionPrompt(direction, trust)).toContain(loadPrompt(`${direction}-verification.v3`).text)
      expect(submitVerificationTool(direction, trust).parameters).not.toHaveProperty("properties.intendedBehavior")
    }
    expect(verificationPromptDigest(off)).toBe(verificationPromptDigest())
  })

  test("parsing ignores intent fields and an unclear trust answer keeps agreed-valid", () => {
    const text = '{"reachability":"reachable","trustedMisuse":"no","intendedBehavior":"yes","intendedBehaviorSource":"README.md:1-2","explanation":"x"}'
    expect(parseForwardResult(text, trust)).toEqual({ kind: "ok", result: { reachability: "reachable", trustedMisuse: "no", explanation: "x" } })
    expect(decideConsensus(fwd({ trustedMisuse: "unclear" }), bwd({ trustedMisuse: "no" }), trust)).toBe("agreed-valid")
  })
})

describe("v4 prompts", () => {
  test("trustUnclearBlocksValid or intentCheck selects v4 with its own digest", () => {
    for (const checks of [unclear, intent]) {
      expect(directionPrompt("forward", checks)).toContain(loadPrompt("forward-verification.v4").text)
      expect(verificationPromptDigest(checks)).not.toBe(verificationPromptDigest(trust))
    }
    for (const direction of ["forward", "backward"] as const) {
      const text = loadPrompt(`${direction}-verification.v4`).text
      expect(text).toContain("intendedBehavior")
      expect(text).toContain("admin mistake")
      expect(text).not.toMatch(/attack|exploit/i)
    }
    expect(loadPrompt("forward-verification.v4").text).toContain("is not enough")
    const tool = submitVerificationTool("forward", intent).parameters as { properties: Record<string, unknown>; required: string[] }
    expect(Object.keys(tool.properties)).toEqual(["reachability", "trustedMisuse", "intendedBehavior", "intendedBehaviorSource", "explanation"])
    expect(tool.required).toEqual(["reachability", "explanation"])
  })

  test("intent fields: missing is unclear, an empty source is omitted, a recorded note reads back", () => {
    expect(parseForwardResult('{"reachability":"reachable","intendedBehaviorSource":" ","explanation":"x"}', intent)).toEqual({
      kind: "ok", result: { reachability: "reachable", trustedMisuse: "unclear", intendedBehavior: "unclear", explanation: "x" },
    })
    const parsed = parseBackwardResult('{"reconstruction":"blocked","intendedBehavior":"yes","intendedBehaviorSource":"README.md:3-4","explanation":"x"}', intent)
    expect(parsed).toMatchObject({ kind: "ok", result: { intendedBehavior: "yes", intendedBehaviorSource: "README.md:3-4" } })
    const result = { reconstruction: "blocked" as const, trustedMisuse: "unclear" as const, actualImpact: "unclear" as const, intendedBehavior: "yes" as const, intendedBehaviorSource: "README.md:3-4", explanation: "x" }
    expect(readVerificationState([{ id: "i", turn: 1, type: "system_prompt", isPinned: true, content: resultNote("backward", result) }]).backward).toEqual(result)
  })
})

describe("trustUnclearBlocksValid", () => {
  test("any unclear trust answer makes an agreement disputed; only with trustCheck on", () => {
    expect(decideConsensus(fwd({ trustedMisuse: "unclear" }), bwd({ trustedMisuse: "no" }), unclear)).toBe("disputed")
    expect(decideConsensus(fwd({ trustedMisuse: "no" }), bwd({ trustedMisuse: "unclear" }), unclear)).toBe("disputed")
    expect(decideConsensus(fwd({ trustedMisuse: "no" }), bwd({ trustedMisuse: "no" }), unclear)).toBe("agreed-valid")
    expect(decideConsensus(fwd({ trustedMisuse: "unclear" }), bwd({ trustedMisuse: "no" }), verificationChecksOf({ trustUnclearBlocksValid: "on" }))).toBe("agreed-valid")
    expect(decideConsensus({ reachability: "blocked", trustedMisuse: "unclear" }, { reconstruction: "blocked" }, unclear)).toBe("agreed-invalid")
  })
})

describe("intendedBehavior citations", () => {
  const deps = () => ({
    snapshot: new InMemorySnapshot({ snapshotId: "s", files: { "README.md": "# Vault\nFees are kept by the owner by design.\n", "src/Vault.sol": "contract Vault {\n}\n" } }),
    security: new ProductionSecurityFilter(),
  })

  test("resolvable .md and .sol spans are read by the harness", async () => {
    const spans = await readCitedSpans(deps(), { text: "README.md:2 and src/Vault.sol:1-2", snapshotId: "s" })
    expect(spans).toMatchObject([{ filePath: "README.md", startLine: 2, endLine: 2 }, { filePath: "src/Vault.sol", startLine: 1, endLine: 2 }])
    expect(spans[0]?.snippet).toContain("by design")
    expect(spans[0]?.contentDigest).toStartWith("sha256:")
  })

  test("tests and mocks are never documentation of intent", async () => {
    const files = { "test/Vault.t.sol": "a\nb\n", "src/mocks/M.sol": "a\n", "src/MockToken.sol": "a\n", "src/Vault.test.ts": "a\n", "src/Lottery.sol": "a\n" }
    const source = { snapshot: new InMemorySnapshot({ snapshotId: "s", files }), security: new ProductionSecurityFilter() }
    const text = "test/Vault.t.sol:1-2 src/mocks/M.sol:1 src/MockToken.sol:1 src/Lottery.sol:1"
    expect((await readCitedSpans(source, { text, snapshotId: "s" })).map((span) => span.filePath)).toEqual(["src/Lottery.sol"])
  })

  test("an exact path wins over nested files of the same name", async () => {
    const files = { "README.md": "root\n", "pkg/README.md": "nested\n" }
    const source = { snapshot: new InMemorySnapshot({ snapshotId: "s", files }), security: new ProductionSecurityFilter() }
    expect((await readCitedSpans(source, { text: "README.md:1", snapshotId: "s" })).map((span) => span.snippet)).toEqual(["root"])
    expect((await readCitedSpans(source, { text: "pkg/README.md:1", snapshotId: "s" })).map((span) => span.snippet)).toEqual(["nested"])
  })

  test("unknown files, traversal and lines outside the file resolve to nothing", async () => {
    for (const text of ["MISSING.md:1-2", "../README.md:1", "README.md:40-50", "the README says so", ""])
      expect(await readCitedSpans(deps(), { text, snapshotId: "s" })).toEqual([])
  })

  test("the composed verdict is a valid invalid/INTENDED_BEHAVIOR verdict", () => {
    const verdict = composeIntentVerdict({
      identity: { runId: "r", findingId: "f" }, forwardExplanation: "README says so", backwardExplanation: "README says so",
      evidence: [{ filePath: "README.md", startLine: 2, endLine: 2, explanation: "cited", snippet: "Fees are kept by the owner by design." }],
    })
    expect(JudgeVerdictSchema.parse(verdict)).toMatchObject({ validity: "invalid", verificationStatus: "FAIL", reasonCode: "INTENDED_BEHAVIOR" })
  })
})

describe("missing-function claims (titles-M04 shape, offline)", () => {
  const files: Record<string, string> = {
    "src/FeeManager.sol": 'import {OwnableRoles} from "solady/auth/OwnableRoles.sol";\ncontract FeeManager is OwnableRoles {\n    function setFee(uint256 f) external onlyOwner {}\n}\n',
    "lib/solady/src/auth/OwnableRoles.sol": "abstract contract OwnableRoles {\n    function grantRoles(address user, uint256 roles) public payable virtual onlyOwner {}\n}\n",
    "src/IFee.sol": "interface IFee {\n    function grantRoles(address user, uint256 roles) external;\n}\n",
  }
  const paths = Object.keys(files)
  const read = async (path: string) => files[path]

  test("an inherited function the contract does not declare resolves to that contract", async () => {
    expect(await resolveMissingFunction([{ contract: "FeeManager", functionName: "grantRoles" }], paths, read)).toEqual({
      contract: "FeeManager", functionName: "grantRoles", explicit: false, source: "missing_function",
    })
  })

  test("a declared function, an interface or a library-only contract does not", async () => {
    expect(await resolveMissingFunction([{ contract: "FeeManager", functionName: "setFee" }], paths, read)).toBeUndefined()
    expect(await resolveMissingFunction([{ contract: "IFee", functionName: "transfer" }], paths, read)).toBeUndefined()
    expect(await resolveMissingFunction([{ contract: "OwnableRoles", functionName: "x" }], paths, read)).toBeUndefined()
    expect(await resolveMissingFunction([{ functionName: "grantRoles" }], paths, read)).toBeUndefined()
  })
})
