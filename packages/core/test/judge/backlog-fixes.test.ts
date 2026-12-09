import { describe, expect, test } from "bun:test"
import { verificationChecksOf } from "../../src/judge/bidirectional-verifier"
import { readCitedSpans, spansAreDocs, spansNameTarget } from "../../src/judge/evidence-references"
import { hasProhibitedJudgeMetadata } from "../../src/ingestion/judge-report"
import { directionRepairHint } from "../../src/runner/judge-step"
import { InMemorySnapshot } from "../../src/source/in-memory-snapshot"
import { ProductionSecurityFilter } from "../../src/security-filter"

// Shapes of the two live cases of 2026-12-10, paraphrased: sukukfi-M02 cited a general principle of KNOWN_ISSUES.md,
// titles-M04 cited README lines on FeeManager's ADMIN_ROLE.
const knownIssues = [
  "# Known issues",
  "## What \"impacted\" does not mean",
  "- Fulfillments can be delayed: this is the async design.",
  "- Owner can upgrade: this is the admin model.",
  "Key principle: a protocol working exactly as designed and documented is not impacted.",
].join("\n")
const readme = ["# Titles", "ADMIN_ROLE", "On FeeManager, this role can:", "3) Grant or revoke any role (`grantRole`, `revokeRole`)."].join("\n")
const deps = () => ({
  snapshot: new InMemorySnapshot({ snapshotId: "s", files: { "KNOWN_ISSUES.md": knownIssues, "README.md": readme } }),
  security: new ProductionSecurityFilter(),
})
const m02 = { targetContracts: ["ERC7575VaultUpgradeable"], targetFunctions: ["fulfillRedeem"] }
const m04 = { targetContracts: ["FeeManager"], targetFunctions: ["grantRoles"] }

describe("intentSourceNamesTarget", () => {
  test("a general principle names no claim target: not evidence of intent (M02 shape)", async () => {
    const spans = await readCitedSpans(deps(), { text: "KNOWN_ISSUES.md:2-5", snapshotId: "s" })
    expect(spans).toHaveLength(1)
    expect(spansNameTarget(spans, m02)).toBe(false)
  })

  test("lines naming a target contract or function still count (M04 shape: a semantic misread stays out of reach)", async () => {
    const spans = await readCitedSpans(deps(), { text: "README.md:2-4", snapshotId: "s" })
    expect(spansNameTarget(spans, m04)).toBe(true)
    expect(spansNameTarget([{ snippet: "fulfillRedeem keeps the price" }], { targetContracts: [], targetFunctions: ["Vault.fulfillRedeem"] })).toBe(true)
    expect(spansNameTarget([{ snippet: "a fulfillRedeemer" }], { targetContracts: [], targetFunctions: ["fulfillRedeem"] })).toBe(false)
  })

  test("no cited lines name nothing; a claim without targets cannot be checked and keeps the answer", () => {
    expect(spansNameTarget([], m02)).toBe(false)
    expect(spansNameTarget([], undefined)).toBe(true)
    expect(spansNameTarget([{ snippet: "x" }], { targetContracts: [], targetFunctions: [] })).toBe(true)
  })

  test("both new checks default off", () => {
    expect(verificationChecksOf({})).toMatchObject({ intentSourceNamesTarget: "off", directionRepairHint: "off" })
  })
})

describe("intentDocsOnly", () => {
  const files = { "README.md": readme, "src/ERC7575VaultUpgradeable.sol": Array.from({ length: 820 }, (_, i) => `// line ${i + 1} fulfillRedeem`).join("\n") }
  const docsDeps = () => ({ snapshot: new InMemorySnapshot({ snapshotId: "s", files }), security: new ProductionSecurityFilter() })

  test("the reported code itself never documents intent (M02 shape: ERC7575VaultUpgradeable.sol:790-812)", async () => {
    const spans = await readCitedSpans(docsDeps(), { text: "src/ERC7575VaultUpgradeable.sol:790-812", snapshotId: "s" })
    expect(spans).toHaveLength(1)
    expect(spansAreDocs(spans)).toBe(false)
  })

  test("a README span keeps; README mixed with code, or nothing read, does not", async () => {
    expect(spansAreDocs(await readCitedSpans(docsDeps(), { text: "README.md:2-4", snapshotId: "s" }))).toBe(true)
    expect(spansAreDocs(await readCitedSpans(docsDeps(), { text: "README.md:2-4 and src/ERC7575VaultUpgradeable.sol:790-812", snapshotId: "s" }))).toBe(false)
    expect(spansAreDocs([])).toBe(false)
    expect(spansAreDocs([{ filePath: "docs/notes.TXT" }, { filePath: "KNOWN_ISSUES.markdown" }])).toBe(true)
  })

  test("defaults off", () => {
    expect(verificationChecksOf({})).toMatchObject({ intentDocsOnly: "off" })
  })
})

describe("directionRepairHint", () => {
  test("a verdict given for a direction is named as such and the direction shape is shown", () => {
    const hint = directionRepairHint("forward", 'Reasoning.\n```json\n{"validity": "invalid", "verificationStatus": "FAIL"}\n```', 1)
    expect(hint).toStartWith("Your reply was a verdict. ")
    expect(hint).toContain('{"reachability": "reachable" | "blocked" | "incomplete", "explanation": "..."}')
    expect(hint).toContain("Validation attempt 1.")
  })

  test("other unparsable replies get the backward shape without the verdict sentence", () => {
    const hint = directionRepairHint("backward", "I think it is reconstructed.", 2)
    expect(hint).not.toContain("Your reply was a verdict")
    expect(hint).toContain('"reconstruction": "reconstructed" | "blocked" | "incomplete"')
  })
})

describe("report metadata check", () => {
  test("Solidity scope resolution is not a metadata key (titles-M02: TitlesCore::createEdition)", () => {
    expect(hasProhibitedJudgeMetadata("`TitlesCore::createEdition` function uses LibClone.")).toBe(false)
    expect(hasProhibitedJudgeMetadata("Score: 10")).toBe(true)
    expect(hasProhibitedJudgeMetadata("`TitlesCore: x`")).toBe(true)
  })
})
