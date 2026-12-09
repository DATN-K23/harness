import { describe, expect, test } from "bun:test"
import {
  createContestPocVerification, detectPocHarness, readFoundryProfile, resolveContestToolchain, solcForPragma,
} from "@harness/core/verification"
import { InMemorySnapshot } from "@harness/core/testing"

const digest = `sha256:${"b".repeat(64)}`
const toml = `[profile.default]
src = "src"
test = "test"
libs = ["lib"]
solc_version = "0.8.21"
optimizer = true
optimizer_runs = 3000
remappings = ["a/=lib/a/",
    "b/=lib/b/"]

[rpc_endpoints]
mainnet = "\${RPC}"
`
const base = `pragma solidity 0.8.21;
abstract contract StakingBase {
  uint256 public epoch;
  function stakeFor(address user) internal {}
}
contract StakeTest is StakingBase {
  function testStake() public { stakeFor(address(1)); }
}
contract AuctionTest {
  uint256 auctionEnd;
  function bid() internal {}
  function testBid() public { bid(); }
}
`
const files = (extra: Record<string, string> = {}) => ({ "foundry.toml": toml, "test/Base.t.sol": base, "src/Staking.sol": "contract Staking {}", ...extra })
const detect = (poc: string, report = "", extra: Record<string, string> = {}) =>
  detectPocHarness({ snapshot: new InMemorySnapshot({ snapshotId: "snap", files: files(extra) }), snapshotId: "snap", treeDigest: digest, poc, report })

describe("foundry profile and solc", () => {
  test("reads only the default profile keys the harness uses", () => {
    expect(readFoundryProfile(toml)).toEqual({
      src: "src", test: "test", libs: ["lib"], solc: "0.8.21", optimizer: true, optimizerRuns: 3000, remappings: ["a/=lib/a/", "b/=lib/b/"],
    })
  })

  test("picks the pinned solc that meets the most pragmas of the project", async () => {
    const { satisfiesPragma, solcForProject } = await import("@harness/core/verification")
    expect(satisfiesPragma("0.8.20", "^0.8.17")).toBe(true)
    expect(satisfiesPragma("0.9.0", "^0.8.17")).toBe(false)
    expect(satisfiesPragma("0.8.19", ">=0.8.0 <0.8.20")).toBe(true)
    expect(satisfiesPragma("0.8.20", "=0.8.21")).toBe(false)
    expect(solcForProject(["^0.8.20", "^0.8.17", ">=0.7.6"], ["0.8.19", "0.8.20", "0.8.28"])).toBe("0.8.28")
    expect(solcForProject(["^0.8.20", "0.8.20"], ["0.8.20", "0.8.28"])).toBe("0.8.20")
    expect(solcForProject(["0.8.25", "0.8.25", "0.8.24"], ["0.8.24", "0.8.25"])).toBe("0.8.25")
    expect(solcForProject(["0.7.6"], ["0.8.20"])).toBeUndefined()
  })

  test("takes an exact pragma as written and a range from the newest pinned release in its line", () => {
    expect(solcForPragma("pragma solidity =0.8.21;", ["0.8.24"])).toBe("0.8.21")
    expect(solcForPragma("pragma solidity ^0.8.19;", ["0.8.19", "0.8.24", "0.7.6"])).toBe("0.8.24")
    expect(solcForPragma("pragma solidity >=0.8.0 <0.8.20;", ["0.8.19", "0.8.24"])).toBe("0.8.19")
    expect(solcForPragma("contract X {}", ["0.8.24"])).toBeUndefined()
  })
})

describe("detectPocHarness", () => {
  test("puts a bare test function into the concrete test contract whose inherited names it uses", async () => {
    const result = await detect("function testLoss() public { epoch = 2; stakeFor(address(2)); }")
    expect(result).toEqual({ kind: "detected", entry: expect.objectContaining({
      foundryRoot: "", solc: "0.8.21", base: { file: "test/Base.t.sol", contract: "StakeTest" },
      profile: { src: "src", test: "test", libs: ["lib"], optimizer: true, optimizerRuns: 3000, remappings: ["a/=lib/a/", "b/=lib/b/"] },
    }) })
  })

  test("prefers the file the report names when the PoC uses something from it", async () => {
    const other = "pragma solidity 0.8.21;\ncontract OtherTest { uint256 public epoch; uint256 extra; function testOther() public {} }\n"
    const poc = "function testLoss() public { epoch = 2; extra = 1; }"
    const plain = await detect(poc, "", { "test/Other.t.sol": other })
    const hinted = await detect(poc, "Place the following test in test/Base.t.sol", { "test/Other.t.sol": other })
    expect(plain.kind === "detected" && plain.entry.base).toEqual({ file: "test/Other.t.sol", contract: "OtherTest" })
    expect(hinted.kind === "detected" && hinted.entry.base).toEqual({ file: "test/Base.t.sol", contract: "StakeTest" })
  })

  test("writes a whole-contract PoC to a new file, at the path the report names when its folder exists", async () => {
    const poc = "pragma solidity ^0.8.20;\ncontract Exploit { function testExploit() public {} }"
    const plain = await detect(poc)
    const hinted = await detect(poc, "Create test/unit/Exploit.t.sol", { "test/unit/Helper.sol": "contract Helper {}" })
    expect(plain.kind === "detected" && plain.entry.base).toEqual({ file: "test/HarnessPoc.t.sol", contract: "Exploit" })
    expect(hinted.kind === "detected" && hinted.entry.base).toEqual({ file: "test/unit/Exploit.t.sol", contract: "Exploit" })
  })

  test.each([
    ["no_match", "function testNothing() public { unrelated(); }", {}],
    ["ambiguous_poc", "function testA() public {}\nfunction testB() public {}", {}],
  ] as const)("reports %s", async (reason, poc) => {
    expect(await detect(poc)).toEqual({ kind: "none", reason })
  })

  test("reports no_foundry and ignores foundry.toml files inside lib", async () => {
    const snapshot = new InMemorySnapshot({ snapshotId: "snap", files: { "lib/forge-std/foundry.toml": toml, "test/Base.t.sol": base } })
    expect(await detectPocHarness({ snapshot, snapshotId: "snap", treeDigest: digest, poc: "function testStake() public {}" }))
      .toEqual({ kind: "none", reason: "no_foundry" })
  })

  test("finds a project in a subfolder", async () => {
    const snapshot = new InMemorySnapshot({ snapshotId: "snap", files: { "pkg/vault/foundry.toml": toml, "pkg/vault/test/Base.t.sol": base } })
    const result = await detectPocHarness({ snapshot, snapshotId: "snap", treeDigest: digest, poc: "function testX() public { bid(); }" })
    expect(result.kind === "detected" && [result.entry.foundryRoot, result.entry.base]).toEqual(["pkg/vault", { file: "test/Base.t.sol", contract: "AuctionTest" }])
  })
})

describe("recorded harness", () => {
  test("the run profile records the source of the harness line and separates config from detected", async () => {
    const detected = await detect("function testLoss() public { epoch = 2; }")
    if (detected.kind !== "detected") throw new Error("not detected")
    const toolchain = resolveContestToolchain("0.8.21") ?? {
      platform: process.platform, architecture: process.arch,
      forge: { version: "1.5.1", path: "/missing/forge", digest }, solc: { version: "0.8.21", path: "/missing/solc", digest },
    }
    const snapshot = new InMemorySnapshot({ snapshotId: "snap", files: files() })
    const profile = (harnessSource: "config" | "detected") => createContestPocVerification({
      snapshot, snapshotId: "snap", entry: detected.entry, toolchain, forbiddenRoots: [], harnessSource,
    }).verification.executionProfile as Extract<NonNullable<ReturnType<typeof createContestPocVerification>["verification"]["executionProfile"]>, { backend: "host" }>
    const fromDetector = profile("detected")
    expect(fromDetector).toMatchObject({ harness: {
      source: "detected", detectorVersion: 1, foundryRoot: "", solc: "0.8.21", file: "test/Base.t.sol", contract: "StakeTest",
    } })
    expect(profile("config").policyDigest).not.toBe(fromDetector.policyDigest)
  })
})
